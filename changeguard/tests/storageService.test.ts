import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LedgerEntry } from '../src/types';

const { store, isJiraAdmin } = vi.hoisted(() => ({ store: new Map<string, unknown>(), isJiraAdmin: vi.fn() }));

vi.mock('../src/services/jira', () => ({ isJiraAdmin }));
vi.mock('@forge/kvs', () => ({
  WhereConditions: { beginsWith: (prefix: string) => prefix },
  kvs: {
    get: async (key: string) => structuredClone(store.get(key)),
    delete: async (key: string) => void store.delete(key),
    set: async (key: string, value: unknown, options?: { keyPolicy?: string }) => {
      if (options?.keyPolicy === 'FAIL_IF_EXISTS' && store.has(key)) throw new Error('Key exists');
      store.set(key, structuredClone(value));
    },
    query: () => {
      let prefix = '';
      const query = {
        where: (_property: string, value: string) => ((prefix = value), query),
        limit: () => query,
        cursor: () => query,
        getMany: async () => ({
          results: [...store].filter(([key]) => key.startsWith(prefix)).map(([key, value]) => ({ key, value })),
        }),
      };
      return query;
    },
  },
}));

const { appendLedgerEntry, readLatestEntry, readLedger, readPolicy, savePolicy } = await import(
  '../src/services/storageService'
);

const attest = (issueKey: string) =>
  appendLedgerEntry({
    issueKey,
    actorAccountId: 'qa-1',
    actionType: 'ATTEST',
    framework: 'ISO_13485',
    scoreAtApproval: 85,
    note: '',
  });

beforeEach(() => {
  store.clear();
  isJiraAdmin.mockResolvedValue(true);
});

describe('ledger', () => {
  it('appends a chain that verifies', async () => {
    await attest('QMS-1');
    const last = await attest('QMS-2');
    expect((await readLedger()).verification).toEqual({ valid: true, checkedCount: 2, latestHash: last.entryHash });
    expect((await readLatestEntry('QMS-1'))?.seq).toBe(1);
  });

  it('gives simultaneous attestations different positions', async () => {
    const entries = await Promise.all([attest('QMS-1'), attest('QMS-2'), attest('QMS-3')]);
    expect(entries.map((entry) => entry.seq).sort()).toEqual([1, 2, 3]);
    expect((await readLedger()).verification).toMatchObject({ valid: true, checkedCount: 3 });
  });

  it('recovers from a lost index', async () => {
    await attest('QMS-1');
    store.delete('ledger:index');
    expect((await attest('QMS-2')).seq).toBe(2);
    expect((await readLedger()).verification.valid).toBe(true);
  });

  it('detects a stored entry that was edited', async () => {
    await attest('QMS-1');
    await attest('QMS-2');
    const key = 'ledger:entry:00000001';
    store.set(key, { ...(store.get(key) as LedgerEntry), scoreAtApproval: 100 });
    expect((await readLedger()).verification).toMatchObject({ valid: false, brokenAtSeq: 1 });
  });

  it('detects a stored entry that was deleted from the end', async () => {
    await attest('QMS-1');
    await attest('QMS-2');
    store.delete('ledger:entry:00000002');
    expect((await readLedger()).verification).toMatchObject({ valid: false, brokenAtSeq: 2 });
  });
});

describe('policy', () => {
  it('uses ISO 13485 by default', async () => {
    expect(await readPolicy()).toMatchObject({ isDefault: true, policy: { framework: 'ISO_13485', minScore: 85 } });
  });

  it('saves a change and records it in the ledger', async () => {
    await savePolicy({ framework: 'SOX_ITGC', minScore: 90 }, 'admin-1');
    expect(await readPolicy()).toMatchObject({ isDefault: false, policy: { framework: 'SOX_ITGC', minScore: 90 } });
    expect((await readLedger()).entries).toMatchObject([{ actionType: 'POLICY_CHANGE', actorAccountId: 'admin-1' }]);
  });

  it('refuses people who are not administrators', async () => {
    isJiraAdmin.mockResolvedValue(false);
    await expect(savePolicy({ framework: 'SOX_ITGC', minScore: 90 }, 'user-1')).rejects.toThrow('administrator');
    expect(store.size).toBe(0);
  });

  it('refuses values that are not offered', async () => {
    await expect(savePolicy({ framework: 'ISO_13485', minScore: 10 }, 'admin-1')).rejects.toThrow('minimum score');
    await expect(savePolicy({ framework: 'toString' as never, minScore: 85 }, 'admin-1')).rejects.toThrow('framework');
    expect(store.size).toBe(0);
  });
});
