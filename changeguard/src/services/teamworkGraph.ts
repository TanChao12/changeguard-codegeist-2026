import api from '@forge/api';
import type { PageEvidence } from '../core/complianceEngine';
import type { ContextProvenance, RelatedWorkItem, RelationshipKind, Result } from '../types';
import { getChildWorkItems, getVisibleIssues, type ChangeIssue } from './jira';

const RETRY_DELAYS_MS = [200, 600];
const REQUEST_TIMEOUT_MS = 5000;
const MAX_PAGES = 5;
const MAX_REVIEWERS = 3;
const KINDS: RelationshipKind[] = ['BLOCKED_BY', 'BLOCKS', 'PARENT', 'CHILD', 'LINKED'];

interface GraphError {
  message?: string;
  extensions?: { classification?: string; statusCode?: number };
}

interface GraphResponse<T> {
  data?: T | null;
  errors?: GraphError[];
}

interface Connection<T> {
  edges?: ({ node?: T | null } | null)[] | null;
}

interface GraphWorkItem {
  issueId?: string;
  key?: string;
  summary?: string;
}

type Attempt<T> = Result<T> & { isTransient?: boolean };

class GraphTimeout extends Error {}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const nodesOf = <T>(connection: Connection<T> | null | undefined): T[] =>
  (connection?.edges ?? []).flatMap((edge) => (edge?.node ? [edge.node] : []));

async function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new GraphTimeout('Teamwork Graph did not answer in time')), REQUEST_TIMEOUT_MS);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function attemptQuery<T>(query: string, variables: Record<string, unknown>): Promise<Attempt<T>> {
  try {
    const response = await withTimeout(api.asUser().requestTeamworkGraph(query, variables));
    if (!response.ok) {
      const isTransient = response.status === 429 || response.status >= 500;
      return { ok: false, reason: `Teamwork Graph returned HTTP ${response.status}`, isTransient };
    }
    const body = (await response.json()) as GraphResponse<T>;
    if (body.errors?.length) {
      // An unsupported operation also reports a follow-on 500, but asking again does not help.
      const isUnsupported = body.errors.some((error) => error.extensions?.classification === 'OperationNotSupported');
      const isServerError = body.errors.some((error) => (error.extensions?.statusCode ?? 0) >= 500);
      return {
        ok: false,
        reason: body.errors[0]?.message ?? 'Teamwork Graph returned an error',
        isTransient: isServerError && !isUnsupported,
      };
    }
    return body.data ? { ok: true, value: body.data } : { ok: false, reason: 'Teamwork Graph returned no data' };
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Teamwork Graph request failed';
    // Asking again after a timeout could use up the 25 seconds that the whole invocation has.
    return { ok: false, reason, isTransient: !(error instanceof GraphTimeout) };
  }
}

/**
 * Runs a query as the current user. Transient failures are retried with growing delays.
 * Failures come back as a reason instead of an exception, so callers can fall back to REST.
 */
export async function queryGraph<T>(query: string, variables: Record<string, unknown>): Promise<Result<T>> {
  for (const delay of RETRY_DELAYS_MS) {
    const attempt = await attemptQuery<T>(query, variables);
    if (attempt.ok || !attempt.isTransient) return attempt;
    await wait(delay);
  }
  return attemptQuery<T>(query, variables);
}

const hierarchyQuery = (operation: string, kinds: string) => `
  query changeguard_${operation}($id: ID!) {
    items: jiraWorkItemHierarchy(id: $id${kinds}, first: 25) {
      edges { node { ... on JiraWorkItem { issueId key summary } } }
    }
  }
`;

/**
 * Finds the work items around an issue.
 *
 * The unfiltered query is the source of truth. The schema does not say how a node is related, so the direction
 * comes from one query per kind. Those are optional: the service rejects some of them on some sites.
 */
async function getGraphNeighbours(
  issueAri: string,
): Promise<Result<{ item: GraphWorkItem; kind?: RelationshipKind }[]>> {
  const variables = { id: issueAri };
  const [all, ...byKind] = await Promise.all([
    queryGraph<{ items?: Connection<GraphWorkItem> }>(hierarchyQuery('relatedWork', ''), variables),
    ...KINDS.map((kind) =>
      queryGraph<{ items?: Connection<GraphWorkItem> }>(
        hierarchyQuery(`relatedWork_${kind}`, `, kinds: [${kind}]`),
        variables,
      ),
    ),
  ]);

  const kindByKey = new Map<string, RelationshipKind>();
  const itemByKey = new Map<string, GraphWorkItem>();
  byKind.forEach((result, index) => {
    const kind = KINDS[index];
    if (!result.ok || !kind) return;
    for (const item of nodesOf(result.value.items)) {
      if (!item.key || kindByKey.has(item.key)) continue;
      kindByKey.set(item.key, kind);
      itemByKey.set(item.key, item);
    }
  });
  if (all.ok) {
    for (const item of nodesOf(all.value.items)) {
      if (item.key) itemByKey.set(item.key, item);
    }
  } else if (itemByKey.size === 0) {
    return all;
  }
  return { ok: true, value: [...itemByKey].map(([key, item]) => ({ item, kind: kindByKey.get(key) })) };
}

export interface RelationshipContext {
  relationships: RelatedWorkItem[];
  graphLinkCount: number;
  restLinkCount: number;
  /** Relationships that only Jira REST reported. */
  restOnlyCount: number;
  fallbackReason?: string;
}

/**
 * Combines the Teamwork Graph with Jira REST. An empty graph result is ambiguous, because a missing scope or
 * unindexed data also returns nothing, so Jira always confirms the links and supplies the current status.
 */
export async function getRelationshipContext(cloudId: string, issue: ChangeIssue): Promise<RelationshipContext> {
  const [graph, children] = await Promise.all([
    getGraphNeighbours(`ari:cloud:jira:${cloudId}:issue/${issue.id}`),
    getChildWorkItems(issue.key).catch((error: unknown) => {
      console.warn('Child work items not read:', error);
      return [];
    }),
  ]);

  const fromRest = [
    ...new Map([...issue.relationships, ...children].map((item) => [`${item.key}:${item.kind}`, item])).values(),
  ];
  const neighbours = graph.ok ? graph.value : [];
  const graphKeys = new Set(neighbours.map(({ item }) => item.key));
  const restKeys = new Set(fromRest.map((item) => item.key));
  const graphOnly = neighbours.filter(({ item }) => item.key && !restKeys.has(item.key));

  const details =
    graphOnly.length > 0
      ? await getVisibleIssues(graphOnly.map(({ item }) => item.key!)).catch(() => new Map<string, RelatedWorkItem>())
      : new Map<string, RelatedWorkItem>();

  return {
    relationships: [
      ...fromRest.map((item) =>
        graphKeys.has(item.key) ? { ...item, sources: ['TEAMWORK_GRAPH' as const, ...item.sources] } : item,
      ),
      ...graphOnly.map(({ item, kind }): RelatedWorkItem => {
        const known = details.get(item.key!);
        return {
          issueId: item.issueId ?? known?.issueId ?? '',
          key: item.key!,
          summary: known?.summary ?? item.summary ?? '',
          kind: kind ?? 'LINKED',
          statusName: known?.statusName ?? 'Unknown status',
          statusCategory: known?.statusCategory ?? 'unknown',
          sources: ['TEAMWORK_GRAPH'],
        };
      }),
    ],
    graphLinkCount: graphKeys.size,
    restLinkCount: restKeys.size,
    restOnlyCount: [...restKeys].filter((key) => !graphKeys.has(key)).length,
    fallbackReason: graph.ok ? undefined : graph.reason,
  };
}

interface GraphTeam {
  id?: string;
  displayName?: string;
}

export interface PeopleContext {
  sharedTeams: string[];
  /** Owners by page ID. A page is missing when the graph has no owner for it. */
  pageOwners: Map<string, string[]>;
}

/** Looks up what could weaken the independence of the review: shared teams and ownership of the linked pages. */
export async function getPeopleContext(
  cloudId: string,
  issue: Pick<ChangeIssue, 'assignee' | 'reviewers'>,
  pages: PageEvidence[],
): Promise<PeopleContext> {
  const reviewers = issue.reviewers
    .filter((person) => person.accountId !== issue.assignee?.accountId)
    .slice(0, MAX_REVIEWERS);
  const people = issue.assignee && reviewers.length > 0 ? [issue.assignee, ...reviewers] : [];
  const checkedPages = pages.slice(0, MAX_PAGES);
  if (people.length === 0 && checkedPages.length === 0) return { sharedTeams: [], pageOwners: new Map() };

  const variables = Object.fromEntries([
    ...people.map((person, index) => [`user${index}`, `ari:cloud:identity::user/${person.accountId}`]),
    ...checkedPages.map((page, index) => [`page${index}`, `ari:cloud:confluence:${cloudId}:page/${page.id}`]),
  ]) as Record<string, string>;
  const query = `
    query changeguard_reviewContext(${Object.keys(variables).map((name) => `$${name}: ID!`).join(', ')}) {
      ${people
        .map(
          (_, index) =>
            `user${index}: atlassianUserInTeams(userId: $user${index}, first: 25) { edges { node { ... on AtlassianTeam { id displayName } } } }`,
        )
        .join('\n')}
      ${checkedPages
        .map(
          (_, index) =>
            `page${index}: confluencePageOwners(id: $page${index}, first: 25) { edges { node { ... on AtlassianUser { accountId } } } }`,
        )
        .join('\n')}
    }
  `;
  const result = await queryGraph<Record<string, Connection<GraphTeam & { accountId?: string }>>>(query, variables);
  if (!result.ok) {
    console.warn(`Teamwork Graph people lookup failed: ${result.reason}`);
    return { sharedTeams: [], pageOwners: new Map() };
  }

  const teamsOf = (index: number) => nodesOf(result.value[`user${index}`]);
  const assigneeTeamIds = new Set(people.length > 0 ? teamsOf(0).map((team) => team.id) : []);
  const sharedTeams = reviewers
    .flatMap((_, index) => teamsOf(index + 1))
    .filter((team) => team.id && assigneeTeamIds.has(team.id))
    .map((team) => team.displayName ?? 'Unnamed team');

  const pageOwners = new Map<string, string[]>();
  checkedPages.forEach((page, index) => {
    const owners = nodesOf(result.value[`page${index}`]).flatMap((user) => (user.accountId ? [user.accountId] : []));
    if (owners.length > 0) pageOwners.set(page.id, owners);
  });
  return { sharedTeams: [...new Set(sharedTeams)], pageOwners };
}

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

export function describeProvenance(
  context: Omit<RelationshipContext, 'relationships'>,
  people: PeopleContext,
  linkedPageCount: number,
): ContextProvenance {
  const pageOwnerCount = [...people.pageOwners.values()].flat().length;
  const twgEdgesFound = context.graphLinkCount + pageOwnerCount;
  const restLinksFound = context.restLinkCount + linkedPageCount;

  if (twgEdgesFound === 0) {
    const reason = context.fallbackReason
      ? `Teamwork Graph was not available (${context.fallbackReason}).`
      : 'Teamwork Graph returned no links for this change.';
    return {
      source: 'REST_FALLBACK',
      twgEdgesFound,
      restLinksFound,
      note: `${reason} Jira and Confluence REST supplied ${plural(restLinksFound, 'link')}.`,
    };
  }

  const graphPart = `Teamwork Graph supplied ${plural(context.graphLinkCount, 'work item link')} and ${plural(pageOwnerCount, 'page owner')}.`;
  const isHybrid = context.restOnlyCount > 0 || linkedPageCount > 0;
  return {
    source: isHybrid ? 'HYBRID' : 'TEAMWORK_GRAPH',
    twgEdgesFound,
    restLinksFound,
    note: isHybrid
      ? `${graphPart} Jira and Confluence REST added ${plural(context.restOnlyCount, 'work item link')} and ${plural(linkedPageCount, 'linked page')}, and confirmed statuses.`
      : `${graphPart} Jira REST confirmed statuses.`,
  };
}
