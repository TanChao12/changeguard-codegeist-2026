import { hasRiskAssessment } from '../core/adf';
import { evaluateCompliance, summarizePortfolio, type ChangeEvidence } from '../core/complianceEngine';
import { buildAuditPacket, buildChecklistComment } from '../core/reports';
import type {
  AuditPacket,
  ChangeEvaluation,
  ContextProvenance,
  LedgerEntry,
  PolicyConfig,
  Portfolio,
  ReadinessSnapshot,
  RelatedWorkItem,
} from '../types';
import { readLinkedPages } from './confluence';
import { UserFacingError } from './errors';
import {
  addComment,
  canEditIssue,
  findIssueKeys,
  getChangeIssue,
  getLinkedPages,
  getVisibleIssues,
  isJiraAdmin,
  type ChangeIssue,
} from './jira';
import {
  appendLedgerEntry,
  POLICY_ISSUE_KEY,
  readAllSnapshots,
  readLatestEntry,
  readLedger,
  readPolicy,
  saveSnapshot,
} from './storageService';
import { describeProvenance, getPeopleContext, getRelationshipContext } from './teamworkGraph';

const ISSUE_KEY = /^[A-Z][A-Z0-9_]+-\d+$/;
const MAX_NOTE_LENGTH = 500;
const MAX_CHANGES_PER_SEARCH = 15;
const RECENT_LEDGER_ENTRIES = 50;
const REPEAT_WINDOW_MS = 2 * 60 * 1000;

export interface Caller {
  accountId: string;
  cloudId: string;
}

interface CollectedChange {
  issue: ChangeIssue;
  evidence: ChangeEvidence;
  provenance: ContextProvenance;
  canEdit: boolean;
}

export function parseIssueKey(value: unknown): string | undefined {
  const key = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return ISSUE_KEY.test(key) ? key : undefined;
}

function requireIssueKey(value: unknown): string {
  const key = parseIssueKey(value);
  if (!key) throw new UserFacingError('Give a Jira issue key, for example QMS-42.');
  return key;
}

async function readPagesOf(issueKey: string) {
  try {
    return await readLinkedPages(await getLinkedPages(issueKey));
  } catch (error) {
    console.warn('Linked pages not read:', error);
    return { pages: [], unreadableReason: 'The linked pages could not be read.' };
  }
}

async function collectChange(issueKey: string, cloudId: string): Promise<CollectedChange> {
  const issue = await getChangeIssue(issueKey);
  const [context, { pages, unreadableReason }, attestation, canEdit] = await Promise.all([
    getRelationshipContext(cloudId, issue),
    readPagesOf(issue.key),
    readLatestEntry(issue.key),
    canEditIssue(issue.key),
  ]);
  const people = await getPeopleContext(cloudId, issue, pages);

  return {
    issue,
    evidence: {
      issueUrl: `/browse/${issue.key}`,
      assignee: issue.assignee,
      reviewers: issue.reviewers,
      descriptionHasRiskAssessment: hasRiskAssessment(issue.description),
      pages: pages.map((page) => ({ ...page, ownerIds: people.pageOwners.get(page.id) ?? page.ownerIds })),
      pagesUnreadableReason: unreadableReason,
      relationships: context.relationships,
      sharedTeams: people.sharedTeams,
      attestation,
    },
    provenance: describeProvenance(context, people, pages.length),
    canEdit,
  };
}

/** An attestation is a permanent record, so it needs write access and must come from someone other than the assignee. */
function whyCannotAttest({ issue, canEdit }: CollectedChange, caller: Caller): string | undefined {
  if (issue.assignee?.accountId === caller.accountId) {
    return 'You are the assignee. Someone else has to attest to this change.';
  }
  return canEdit ? undefined : 'You need permission to edit this issue before you can attest to it.';
}

async function toEvaluation(
  change: CollectedChange,
  policy: PolicyConfig,
  caller: Caller,
): Promise<ChangeEvaluation> {
  const { issue, evidence, provenance } = change;
  const { score, status, gates } = evaluateCompliance(evidence, policy);
  const snapshot: ReadinessSnapshot = {
    issueKey: issue.key,
    issueId: issue.id,
    framework: policy.framework,
    minScore: policy.minScore,
    score,
    status,
    gates,
    provenance,
    evaluatedAt: new Date().toISOString(),
    evaluatedBy: caller.accountId,
  };
  await saveSnapshot(snapshot);
  return {
    snapshot,
    summary: issue.summary,
    relationships: evidence.relationships,
    attestation: evidence.attestation,
    attestationBlockedReason: whyCannotAttest(change, caller),
  };
}

export async function evaluateChange(issueKeyInput: unknown, caller: Caller): Promise<ChangeEvaluation> {
  const issueKey = requireIssueKey(issueKeyInput);
  const [{ policy }, change] = await Promise.all([readPolicy(), collectChange(issueKey, caller.cloudId)]);
  return toEvaluation(change, policy, caller);
}

/** True when the same person just recorded the same thing, for example because a chat client sent the call twice. */
function isRepeat(previous: LedgerEntry | undefined, next: Pick<LedgerEntry, 'actorAccountId' | 'framework' | 'scoreAtApproval'>) {
  return (
    previous !== undefined &&
    previous.actorAccountId === next.actorAccountId &&
    previous.framework === next.framework &&
    previous.scoreAtApproval === next.scoreAtApproval &&
    Date.now() - Date.parse(previous.timestamp) < REPEAT_WINDOW_MS
  );
}

export async function attestChange(
  issueKeyInput: unknown,
  noteInput: unknown,
  caller: Caller,
): Promise<{ entry: LedgerEntry; evaluation: ChangeEvaluation }> {
  const issueKey = requireIssueKey(issueKeyInput);
  const note = typeof noteInput === 'string' ? noteInput.trim().slice(0, MAX_NOTE_LENGTH) : '';
  const [{ policy }, change] = await Promise.all([readPolicy(), collectChange(issueKey, caller.cloudId)]);

  const blockedReason = whyCannotAttest(change, caller);
  if (blockedReason) throw new UserFacingError(blockedReason);

  const approval = {
    issueKey: change.issue.key,
    actorAccountId: caller.accountId,
    actionType: 'ATTEST' as const,
    framework: policy.framework,
    scoreAtApproval: evaluateCompliance(change.evidence, policy).evidenceScore,
    note,
  };
  const previous = change.evidence.attestation;
  const entry = previous && isRepeat(previous, approval) ? previous : await appendLedgerEntry(approval);
  const evaluation = await toEvaluation(
    { ...change, evidence: { ...change.evidence, attestation: entry } },
    policy,
    caller,
  );
  return { entry, evaluation };
}

export async function postRemediationChecklist(issueKeyInput: unknown, caller: Caller) {
  const evaluation = await evaluateChange(issueKeyInput, caller);
  const commentId = await addComment(evaluation.snapshot.issueKey, buildChecklistComment(evaluation.snapshot));
  return { evaluation, commentId };
}

export async function findChanges(jql: unknown): Promise<string[]> {
  if (typeof jql !== 'string' || jql.trim() === '') throw new UserFacingError('Enter a JQL search.');
  return findIssueKeys(jql.trim(), MAX_CHANGES_PER_SEARCH);
}

/** Snapshots and ledger entries, limited to issues that the current user can see right now. */
async function readVisibleRecords() {
  const [snapshots, ledger] = await Promise.all([readAllSnapshots(), readLedger()]);
  const keys = new Set([
    ...snapshots.map((snapshot) => snapshot.issueKey),
    ...ledger.entries.map((entry) => entry.issueKey).filter((key) => key !== POLICY_ISSUE_KEY),
  ]);
  const visible = keys.size > 0 ? await getVisibleIssues([...keys]) : new Map<string, RelatedWorkItem>();
  return {
    changes: snapshots.flatMap((snapshot) => {
      const issue = visible.get(snapshot.issueKey);
      return issue ? [{ snapshot, summary: issue.summary }] : [];
    }),
    entries: ledger.entries,
    verification: ledger.verification,
    canSeeEntry: (entry: LedgerEntry) => entry.issueKey === POLICY_ISSUE_KEY || visible.has(entry.issueKey),
  };
}

export async function getPortfolio(): Promise<Portfolio> {
  const [{ policy, isDefault }, records, canEditPolicy] = await Promise.all([
    readPolicy(),
    readVisibleRecords(),
    isJiraAdmin(),
  ]);
  return {
    policy,
    isDefaultPolicy: isDefault,
    canEditPolicy,
    rows: records.changes
      .map(({ snapshot, summary }) => ({
        issueKey: snapshot.issueKey,
        summary,
        framework: snapshot.framework,
        isOutdated: snapshot.framework !== policy.framework || snapshot.minScore !== policy.minScore,
        score: snapshot.score,
        status: snapshot.status,
        missingGates: snapshot.gates.filter((gate) => gate.status !== 'PASS').map((gate) => gate.title),
        provenance: snapshot.provenance,
        evaluatedAt: snapshot.evaluatedAt,
      }))
      .sort((a, b) => a.score - b.score),
    metrics: summarizePortfolio(records.changes.map(({ snapshot }) => snapshot)),
    ledger: records.entries
      .slice(-RECENT_LEDGER_ENTRIES)
      .reverse()
      .map((entry) => ({
        seq: entry.seq,
        timestamp: entry.timestamp,
        issueKey: records.canSeeEntry(entry) ? entry.issueKey : undefined,
        actionType: entry.actionType,
        actorAccountId: entry.actorAccountId,
        note: records.canSeeEntry(entry) ? entry.note : undefined,
        entryHash: entry.entryHash,
      })),
    verification: records.verification,
  };
}

export async function exportAuditPacket(): Promise<AuditPacket> {
  const [{ policy }, records] = await Promise.all([readPolicy(), readVisibleRecords()]);
  const generatedAt = new Date().toISOString();
  const entries = records.entries.filter(records.canSeeEntry);
  return {
    fileName: `changeguard-audit-packet-${generatedAt.slice(0, 10)}.md`,
    markdown: buildAuditPacket({
      generatedAt,
      policy,
      metrics: summarizePortfolio(records.changes.map(({ snapshot }) => snapshot)),
      changes: records.changes,
      entries,
      hiddenEntryCount: records.entries.length - entries.length,
      verification: records.verification,
    }),
  };
}
