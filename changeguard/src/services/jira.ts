import api, { route, type APIResponse } from '@forge/api';
import { findNamedReviewers, type AdfNode } from '../core/adf';
import type { Person, RelatedWorkItem, RelationshipKind, StatusCategory } from '../types';
import { UserFacingError } from './errors';

const REVIEWER_FIELD = /^((qa|independent|technical)\s+)?(reviewer|approver)s?$/i;
const MAX_BULK_ISSUES = 100;

interface JiraUser {
  accountId: string;
  displayName: string;
}

interface JiraIssueRef {
  id: string;
  key: string;
  fields?: {
    summary?: string;
    status?: { name?: string; statusCategory?: { key?: string } };
  };
}

interface JiraIssueLink {
  type: { inward: string; outward: string };
  inwardIssue?: JiraIssueRef;
  outwardIssue?: JiraIssueRef;
}

interface JiraIssue extends JiraIssueRef {
  names?: Record<string, string>;
  fields: JiraIssueRef['fields'] & {
    description?: AdfNode | null;
    assignee?: JiraUser | null;
    parent?: JiraIssueRef;
    issuelinks?: JiraIssueLink[];
    [field: string]: unknown;
  };
}

interface RemoteLink {
  globalId?: string;
  object: { url: string };
}

export interface ChangeIssue {
  id: string;
  key: string;
  summary: string;
  description?: AdfNode;
  assignee?: Person;
  reviewers: Person[];
  /** Links and parent, as Jira reports them on the issue. */
  relationships: RelatedWorkItem[];
}

export interface PageLink {
  pageId: string;
  /** Site that the link points to. Undefined when the link has no usable address. */
  host?: string;
}

async function readJson<T>(response: APIResponse, action: string): Promise<T> {
  if (!response.ok) throw new Error(`${action} failed with HTTP ${response.status}`);
  return (await response.json()) as T;
}

function toStatusCategory(key: string | undefined): StatusCategory {
  return key === 'new' || key === 'indeterminate' || key === 'done' ? key : 'unknown';
}

function toRelated(issue: JiraIssueRef, kind: RelationshipKind): RelatedWorkItem {
  return {
    issueId: issue.id,
    key: issue.key,
    summary: issue.fields?.summary ?? '',
    kind,
    statusName: issue.fields?.status?.name ?? 'Unknown status',
    statusCategory: toStatusCategory(issue.fields?.status?.statusCategory?.key),
    sources: ['JIRA_REST'],
  };
}

function fromIssueLink({ type, inwardIssue, outwardIssue }: JiraIssueLink): RelatedWorkItem[] {
  const isBlocking = /\bblock/i.test(`${type.inward} ${type.outward}`);
  return [
    ...(inwardIssue ? [toRelated(inwardIssue, isBlocking ? 'BLOCKED_BY' : 'LINKED')] : []),
    ...(outwardIssue ? [toRelated(outwardIssue, isBlocking ? 'BLOCKS' : 'LINKED')] : []),
  ];
}

function isJiraUser(value: unknown): value is JiraUser {
  return typeof value === 'object' && value !== null && 'accountId' in value && 'displayName' in value;
}

function readReviewers(issue: JiraIssue): Person[] {
  const fromFields = Object.entries(issue.names ?? {})
    .filter(([, name]) => REVIEWER_FIELD.test(name))
    .flatMap(([fieldId]) => [issue.fields[fieldId]].flat())
    .filter(isJiraUser)
    .map(({ accountId, displayName }) => ({ accountId, displayName }));
  const people = [...fromFields, ...findNamedReviewers(issue.fields.description ?? undefined)];
  return [...new Map(people.map((person) => [person.accountId, person])).values()];
}

/** Reads the issue as the current user, which also proves that this user may see it. */
export async function getChangeIssue(issueKey: string): Promise<ChangeIssue> {
  const response = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${issueKey}?fields=${'*all,-comment,-worklog,-attachment'}&expand=names`);
  if ([401, 403, 404].includes(response.status)) {
    throw new UserFacingError(`${issueKey} does not exist, or you do not have access to it.`);
  }
  const issue = await readJson<JiraIssue>(response, `Reading ${issueKey}`);
  const { fields } = issue;
  return {
    id: issue.id,
    key: issue.key,
    summary: fields.summary ?? '',
    description: fields.description ?? undefined,
    assignee: fields.assignee
      ? { accountId: fields.assignee.accountId, displayName: fields.assignee.displayName }
      : undefined,
    reviewers: readReviewers(issue),
    relationships: [
      ...(fields.issuelinks ?? []).flatMap(fromIssueLink),
      ...(fields.parent ? [toRelated(fields.parent, 'PARENT')] : []),
    ],
  };
}

async function search(jql: string, maxResults: number, fields: string[]): Promise<APIResponse> {
  return api.asUser().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ jql, maxResults, fields }),
  });
}

export async function getChildWorkItems(issueKey: string): Promise<RelatedWorkItem[]> {
  const response = await search(`parent = "${issueKey}"`, 50, ['summary', 'status']);
  const { issues = [] } = await readJson<{ issues?: JiraIssueRef[] }>(response, 'Reading child work items');
  return issues.map((issue) => toRelated(issue, 'CHILD'));
}

export async function findIssueKeys(jql: string, limit: number): Promise<string[]> {
  const response = await search(jql, limit, ['summary']);
  if (response.status === 400) {
    throw new UserFacingError('Jira could not run this search. Check the JQL and try again.');
  }
  const { issues = [] } = await readJson<{ issues?: JiraIssueRef[] }>(response, 'Searching issues');
  return issues.map((issue) => issue.key);
}

/** Returns only the issues that the current user can see. */
export async function getVisibleIssues(idsOrKeys: string[]): Promise<Map<string, RelatedWorkItem>> {
  const chunks: string[][] = [];
  for (let start = 0; start < idsOrKeys.length; start += MAX_BULK_ISSUES) {
    chunks.push(idsOrKeys.slice(start, start + MAX_BULK_ISSUES));
  }
  const responses = await Promise.all(
    chunks.map(async (chunk) => {
      const response = await api.asUser().requestJira(route`/rest/api/3/issue/bulkfetch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ issueIdsOrKeys: chunk, fields: ['summary', 'status'] }),
      });
      return readJson<{ issues?: JiraIssueRef[] }>(response, 'Reading issues');
    }),
  );
  return new Map(
    responses
      .flatMap((response) => response.issues ?? [])
      .map((issue) => [issue.key, toRelated(issue, 'LINKED')]),
  );
}

export async function getLinkedPages(issueKey: string): Promise<PageLink[]> {
  const response = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`);
  const links = await readJson<RemoteLink[]>(response, 'Reading linked pages');
  return links.flatMap(({ globalId, object }) => {
    const pageId =
      globalId?.match(/\bpageId=(\d+)/)?.[1] ?? object.url.match(/\/wiki\/.*(?:pageId=|\/pages\/)(\d+)/)?.[1];
    return pageId ? [{ pageId, host: URL.canParse(object.url) ? new URL(object.url).host : undefined }] : [];
  });
}

async function hasPermission(response: APIResponse, name: string): Promise<boolean> {
  const { permissions } = await readJson<{ permissions: Record<string, { havePermission: boolean } | undefined> }>(
    response,
    'Checking permissions',
  );
  return permissions[name]?.havePermission === true;
}

export async function isJiraAdmin(): Promise<boolean> {
  const response = await api.asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`);
  return hasPermission(response, 'ADMINISTER');
}

export async function canEditIssue(issueKey: string): Promise<boolean> {
  const response = await api
    .asUser()
    .requestJira(route`/rest/api/3/mypermissions?issueKey=${issueKey}&permissions=EDIT_ISSUES`);
  return hasPermission(response, 'EDIT_ISSUES');
}

export async function addComment(issueKey: string, body: AdfNode & { version: number }): Promise<string> {
  const response = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ body }),
  });
  if ([401, 403, 404].includes(response.status)) {
    throw new UserFacingError(`You do not have permission to comment on ${issueKey}.`);
  }
  const { id } = await readJson<{ id: string }>(response, 'Adding the comment');
  return id;
}
