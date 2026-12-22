import { createHash } from 'node:crypto';
import type { LedgerEntry, LedgerVerification } from '../types';

export const GENESIS_HASH = '0'.repeat(64);

export type LedgerPayload = Omit<LedgerEntry, 'entryHash'>;

/** JSON with keys in a fixed order, so the same entry always gives the same hash. */
export function canonicalize({ entryHash: _entryHash, ...payload }: LedgerPayload & { entryHash?: string }): string {
  return JSON.stringify(payload, Object.keys(payload).sort());
}

export function hashPayload(payload: LedgerPayload): string {
  return createHash('sha256').update(canonicalize(payload), 'utf8').digest('hex');
}

export function createEntry(
  input: Omit<LedgerPayload, 'seq' | 'prevHash'>,
  previous?: Pick<LedgerEntry, 'seq' | 'entryHash'>,
): LedgerEntry {
  const payload: LedgerPayload = {
    ...input,
    seq: (previous?.seq ?? 0) + 1,
    prevHash: previous?.entryHash ?? GENESIS_HASH,
  };
  return { ...payload, entryHash: hashPayload(payload) };
}

/**
 * Recomputes every hash from the first entry onward and stops at the first problem.
 * `expectedHead` is the head recorded separately; it reveals entries deleted from the end,
 * which the remaining chain cannot show by itself.
 */
export function verifyLedgerChain(
  entries: LedgerEntry[],
  expectedHead?: { seq: number; hash: string },
): LedgerVerification {
  const ordered = [...entries].sort((a, b) => a.seq - b.seq);
  let latestHash = GENESIS_HASH;
  let checkedCount = 0;

  for (const entry of ordered) {
    const expectedSeq = checkedCount + 1;
    const isIntact =
      entry.seq === expectedSeq &&
      entry.prevHash === latestHash &&
      entry.entryHash === hashPayload(entry) &&
      (expectedHead?.seq !== expectedSeq || expectedHead.hash === entry.entryHash);
    if (!isIntact) {
      return { valid: false, checkedCount, brokenAtSeq: expectedSeq, latestHash };
    }
    latestHash = entry.entryHash;
    checkedCount += 1;
  }

  if (expectedHead && expectedHead.seq > checkedCount) {
    return { valid: false, checkedCount, brokenAtSeq: checkedCount + 1, latestHash };
  }
  return { valid: true, checkedCount, latestHash };
}
