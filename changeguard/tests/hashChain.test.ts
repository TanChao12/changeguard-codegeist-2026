import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { canonicalize, createEntry, GENESIS_HASH, hashPayload, verifyLedgerChain } from '../src/core/hashChain';
import type { LedgerEntry } from '../src/types';

function buildChain(length: number): LedgerEntry[] {
  const chain: LedgerEntry[] = [];
  for (let index = 0; index < length; index += 1) {
    chain.push(
      createEntry(
        {
          timestamp: `2026-12-22T02:0${index}:00.000Z`,
          issueKey: `QMS-${index + 1}`,
          actorAccountId: 'qa-1',
          actionType: 'ATTEST',
          framework: 'ISO_13485',
          scoreAtApproval: 85,
          note: `Review ${index + 1}`,
        },
        chain.at(-1),
      ),
    );
  }
  return chain;
}

const headOf = (chain: LedgerEntry[]) => ({ seq: chain.at(-1)!.seq, hash: chain.at(-1)!.entryHash });
const withChange = (chain: LedgerEntry[], seq: number, change: Partial<LedgerEntry>) =>
  chain.map((entry) => (entry.seq === seq ? { ...entry, ...change } : entry));

describe('createEntry', () => {
  it('links each entry to the one before it', () => {
    const [first, second] = buildChain(2) as [LedgerEntry, LedgerEntry];
    expect(first).toMatchObject({ seq: 1, prevHash: GENESIS_HASH });
    expect(second).toMatchObject({ seq: 2, prevHash: first.entryHash });
  });

  it('is a plain SHA-256 of the canonical payload, so anyone can check it', () => {
    const entry = buildChain(1)[0]!;
    expect(entry.entryHash).toBe(createHash('sha256').update(canonicalize(entry)).digest('hex'));
    expect(canonicalize(entry)).not.toContain('entryHash');
  });

  it('does not depend on the order of the fields', () => {
    const { entryHash, ...payload } = buildChain(1)[0]!;
    const reversed = Object.fromEntries(Object.entries(payload).reverse()) as typeof payload;
    expect(hashPayload(reversed)).toBe(entryHash);
  });
});

describe('verifyLedgerChain', () => {
  it('accepts an empty ledger', () => {
    expect(verifyLedgerChain([])).toEqual({ valid: true, checkedCount: 0, latestHash: GENESIS_HASH });
  });

  it('accepts an intact chain in any order', () => {
    const chain = buildChain(5);
    const expected = { valid: true, checkedCount: 5, latestHash: chain[4]!.entryHash };
    expect(verifyLedgerChain(chain, headOf(chain))).toEqual(expected);
    expect(verifyLedgerChain([...chain].reverse())).toEqual(expected);
  });

  it.each<[string, Partial<LedgerEntry>]>([
    ['score', { scoreAtApproval: 100 }],
    ['actor', { actorAccountId: 'dev-1' }],
    ['time', { timestamp: '2025-01-01T00:00:00.000Z' }],
    ['note', { note: 'Changed later' }],
    ['issue', { issueKey: 'QMS-99' }],
  ])('finds a historical entry with a changed %s', (_field, change) => {
    const result = verifyLedgerChain(withChange(buildChain(5), 3, change));
    expect(result).toMatchObject({ valid: false, checkedCount: 2, brokenAtSeq: 3 });
  });

  it('finds a changed entry whose own hash was recomputed', () => {
    const chain = buildChain(5);
    const forged = { ...chain[1]!, scoreAtApproval: 100 };
    forged.entryHash = hashPayload(forged);
    expect(verifyLedgerChain(withChange(chain, 2, forged))).toMatchObject({ valid: false, brokenAtSeq: 3 });
  });

  it('finds a deleted entry in the middle', () => {
    const chain = buildChain(4).filter((entry) => entry.seq !== 2);
    expect(verifyLedgerChain(chain)).toMatchObject({ valid: false, brokenAtSeq: 2 });
  });

  it('finds entries deleted from the end by comparing with the recorded head', () => {
    const chain = buildChain(4);
    expect(verifyLedgerChain(chain.slice(0, 3), headOf(chain))).toMatchObject({ valid: false, brokenAtSeq: 4 });
  });

  it('finds a rewritten chain by comparing with the recorded head', () => {
    const original = buildChain(3);
    const { entryHash: _entryHash, ...payload } = original[2]!;
    const rewritten = [...original.slice(0, 2), createEntry({ ...payload, note: 'Rewritten' }, original[1])];
    expect(verifyLedgerChain(rewritten).valid).toBe(true);
    expect(verifyLedgerChain(rewritten, headOf(original))).toMatchObject({ valid: false, brokenAtSeq: 3 });
  });

  it('accepts a recorded head that is behind the chain', () => {
    const chain = buildChain(3);
    expect(verifyLedgerChain(chain, headOf(chain.slice(0, 2))).valid).toBe(true);
  });
});
