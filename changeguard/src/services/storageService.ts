import { kvs, WhereConditions } from '@forge/kvs';
import { DEFAULT_POLICY, FRAMEWORKS, isFramework, MIN_SCORE_OPTIONS } from '../core/frameworks';
import { createEntry, GENESIS_HASH, verifyLedgerChain, type LedgerPayload } from '../core/hashChain';
import type { Framework, LedgerEntry, LedgerVerification, PolicyConfig, ReadinessSnapshot } from '../types';
import { UserFacingError } from './errors';
import { isJiraAdmin } from './jira';

const POLICY_KEY = 'config:policy';
const SNAPSHOT_PREFIX = 'snapshot:';
const LEDGER_INDEX_KEY = 'ledger:index';
const LEDGER_ENTRY_PREFIX = 'ledger:entry:';
const QUERY_PAGE_SIZE = 100;
const MAX_APPEND_ATTEMPTS = 5;

/** Issue key used by ledger entries that are not about one issue. */
export const POLICY_ISSUE_KEY = '-';

/** A cache of the end of the ledger. The entries are the source of truth. */
interface LedgerIndex {
  headSeq: number;
  headHash: string;
  latestByIssue: Record<string, number>;
}

const entryKey = (seq: number) => `${LEDGER_ENTRY_PREFIX}${String(seq).padStart(8, '0')}`;

async function readAll<T>(prefix: string): Promise<T[]> {
  const values: T[] = [];
  let cursor: string | undefined;
  do {
    const query = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(QUERY_PAGE_SIZE);
    const page = await (cursor ? query.cursor(cursor) : query).getMany<T>();
    values.push(...page.results.map((result) => result.value));
    cursor = page.nextCursor;
  } while (cursor);
  return values;
}

export async function readPolicy(): Promise<{ policy: PolicyConfig; isDefault: boolean }> {
  const stored = await kvs.get<PolicyConfig>(POLICY_KEY);
  return stored ? { policy: stored, isDefault: false } : { policy: DEFAULT_POLICY, isDefault: true };
}

/** Changes the policy and records the change in the ledger. Only Jira administrators may do this. */
export async function savePolicy(
  input: { framework: Framework; minScore: number },
  actorAccountId: string,
): Promise<PolicyConfig> {
  if (!(await isJiraAdmin())) {
    throw new UserFacingError('Only a Jira administrator can change the compliance policy.');
  }
  if (!isFramework(input.framework) || !MIN_SCORE_OPTIONS.includes(input.minScore)) {
    throw new UserFacingError('Choose a listed framework and minimum score.');
  }

  const { policy: previous, isDefault } = await readPolicy();
  const policy: PolicyConfig = {
    framework: input.framework,
    requiredGates: FRAMEWORKS[input.framework].requiredGates,
    minScore: input.minScore,
    updatedAt: new Date().toISOString(),
    updatedBy: actorAccountId,
  };
  await kvs.set(POLICY_KEY, policy);
  try {
    await appendLedgerEntry({
      issueKey: POLICY_ISSUE_KEY,
      actorAccountId,
      actionType: 'POLICY_CHANGE',
      framework: policy.framework,
      scoreAtApproval: 0,
      note: `${FRAMEWORKS[previous.framework].label}, minimum ${previous.minScore} changed to ${FRAMEWORKS[policy.framework].label}, minimum ${policy.minScore}`,
    });
  } catch (error) {
    // A policy change without a ledger entry would be invisible to an auditor, so undo it.
    await (isDefault ? kvs.delete(POLICY_KEY) : kvs.set(POLICY_KEY, previous));
    throw error;
  }
  return policy;
}

export async function saveSnapshot(snapshot: ReadinessSnapshot): Promise<void> {
  await kvs.set(`${SNAPSHOT_PREFIX}${snapshot.issueKey}`, snapshot);
}

/** Snapshots can contain evidence from other users' permissions. Filter by issue access before returning any. */
export async function readAllSnapshots(): Promise<ReadinessSnapshot[]> {
  return readAll<ReadinessSnapshot>(SNAPSHOT_PREFIX);
}

/** Reads the index and catches up with entries that were written after it. */
async function readLedgerHead(): Promise<LedgerIndex> {
  const stored = await kvs.get<LedgerIndex>(LEDGER_INDEX_KEY);
  const index: LedgerIndex = stored
    ? { ...stored, latestByIssue: { ...stored.latestByIssue } }
    : { headSeq: 0, headHash: GENESIS_HASH, latestByIssue: {} };

  let next = await kvs.get<LedgerEntry>(entryKey(index.headSeq + 1));
  while (next) {
    index.headSeq = next.seq;
    index.headHash = next.entryHash;
    index.latestByIssue[next.issueKey] = next.seq;
    next = await kvs.get<LedgerEntry>(entryKey(index.headSeq + 1));
  }
  return index;
}

export async function readLatestEntry(issueKey: string): Promise<LedgerEntry | undefined> {
  const { latestByIssue } = await readLedgerHead();
  const seq = latestByIssue[issueKey];
  return seq ? kvs.get<LedgerEntry>(entryKey(seq)) : undefined;
}

/**
 * Adds an entry to the end of the chain. FAIL_IF_EXISTS makes sure that two people signing at the same moment
 * cannot take the same position: the second write fails and is retried after the first.
 */
export async function appendLedgerEntry(
  input: Omit<LedgerPayload, 'seq' | 'prevHash' | 'timestamp'>,
): Promise<LedgerEntry> {
  for (let attempt = 1; attempt <= MAX_APPEND_ATTEMPTS; attempt += 1) {
    const head = await readLedgerHead();
    const entry = createEntry(
      { ...input, timestamp: new Date().toISOString() },
      { seq: head.headSeq, entryHash: head.headHash },
    );
    try {
      await kvs.set(entryKey(entry.seq), entry, { keyPolicy: 'FAIL_IF_EXISTS' });
    } catch (error) {
      const isTaken = (await kvs.get(entryKey(entry.seq))) !== undefined;
      if (!isTaken) throw error;
      continue;
    }
    const index: LedgerIndex = {
      headSeq: entry.seq,
      headHash: entry.entryHash,
      latestByIssue: { ...head.latestByIssue, [entry.issueKey]: entry.seq },
    };
    await kvs.set(LEDGER_INDEX_KEY, index).catch((error: unknown) => {
      // The next read catches up from the entries.
      console.warn('Ledger index not updated:', error);
    });
    return entry;
  }
  throw new UserFacingError('The ledger is busy. Try again in a moment.');
}

export async function readLedger(): Promise<{ entries: LedgerEntry[]; verification: LedgerVerification }> {
  // The index is read first, so an entry added in between cannot look like a missing one.
  const index = await kvs.get<LedgerIndex>(LEDGER_INDEX_KEY);
  const entries = (await readAll<LedgerEntry>(LEDGER_ENTRY_PREFIX)).sort((a, b) => a.seq - b.seq);

  // A query can lag behind a recent write. Reading by key does not, so check the end of the chain directly.
  const lastListed = entries.at(-1)?.seq ?? 0;
  for (let seq = lastListed + 1; seq <= (index?.headSeq ?? 0); seq += 1) {
    const entry = await kvs.get<LedgerEntry>(entryKey(seq));
    if (!entry) break;
    entries.push(entry);
  }
  return { entries, verification: verifyLedgerChain(entries, index && { seq: index.headSeq, hash: index.headHash }) };
}
