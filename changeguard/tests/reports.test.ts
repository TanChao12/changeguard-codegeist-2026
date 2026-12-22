import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { evaluateCompliance, summarizePortfolio, type ChangeEvidence } from '../src/core/complianceEngine';
import { createEntry, verifyLedgerChain } from '../src/core/hashChain';
import { buildAuditPacket, buildChecklistComment } from '../src/core/reports';
import type { LedgerEntry, ReadinessSnapshot } from '../src/types';
import { approvedPage, completeEvidence, policyFor } from './fixtures';

const policy = policyFor('ISO_13485');

const snapshotOf = (evidence: Partial<ChangeEvidence> = {}): ReadinessSnapshot => ({
  issueId: '10',
  issueKey: 'QMS-1',
  evaluatedBy: 'qa-1',
  framework: policy.framework,
  minScore: policy.minScore,
  evaluatedAt: '2026-12-22T02:17:44.308Z',
  provenance: { source: 'HYBRID', twgEdgesFound: 2, restLinksFound: 1, note: 'Two links from Teamwork Graph.' },
  ...evaluateCompliance(completeEvidence(evidence), policy),
});

const entry = (note: string, previous?: LedgerEntry) =>
  createEntry(
    {
      timestamp: '2026-12-22T02:00:00.000Z',
      issueKey: 'QMS-1',
      actorAccountId: 'qa-1',
      actionType: 'ATTEST',
      framework: 'ISO_13485',
      scoreAtApproval: 85,
      note,
    },
    previous,
  );

describe('buildChecklistComment', () => {
  it('lists the open gaps only, each as its own unchecked task', () => {
    const { content = [] } = buildChecklistComment(snapshotOf({ descriptionHasRiskAssessment: false }));
    const tasks = content.find((node) => node.type === 'taskList')?.content ?? [];
    expect(tasks.map((task) => task.content?.[0]?.text)).toEqual(['Risk assessment', 'Recorded attestation']);
    expect(new Set(tasks.map((task) => task.attrs?.localId)).size).toBe(2);
  });

  it('adds pages as smart links, so a title is not disclosed to readers without access', () => {
    const comment = JSON.stringify(buildChecklistComment(snapshotOf({ pages: [approvedPage({ labels: [] })] })));
    expect(comment).toContain('"type":"inlineCard"');
    expect(comment).not.toContain('Alarm design specification');
  });

  it('shows the time in a readable form', () => {
    expect(JSON.stringify(buildChecklistComment(snapshotOf()))).toContain('2026-12-22 02:17 UTC');
  });
});

describe('buildAuditPacket', () => {
  const first = entry('Reviewed | spec\nand ``` fences');
  const entries = [first, entry('Second review', first)];
  const snapshot = snapshotOf();
  const packet = buildAuditPacket({
    generatedAt: '2026-12-22T03:00:00.000Z',
    policy,
    metrics: summarizePortfolio([snapshot]),
    changes: [{ snapshot, summary: 'Raise the alarm threshold' }],
    entries,
    hiddenEntryCount: 0,
    verification: verifyLedgerChain(entries),
  });

  it('lets an auditor recompute every hash from the packet alone', () => {
    const lines = [...packet.matchAll(/^Entry \d+: `([0-9a-f]{64})`\n\n```json\n(.*)\n```$/gm)];
    expect(lines).toHaveLength(2);
    for (const [, hash, json] of lines) {
      expect(createHash('sha256').update(json!).digest('hex')).toBe(hash);
    }
    expect(JSON.parse(lines[1]![2]!).prevHash).toBe(lines[0]![1]);
  });

  it('keeps a note with table characters inside its cell', () => {
    expect(packet).toContain('| Reviewed \\| spec and ``` fences |');
  });

  it('says when the chain is broken', () => {
    const broken = buildAuditPacket({
      generatedAt: '2026-12-22T03:00:00.000Z',
      policy,
      metrics: summarizePortfolio([]),
      changes: [],
      entries,
      hiddenEntryCount: 3,
      verification: verifyLedgerChain([{ ...first, note: 'Changed' }, entries[1]!]),
    });
    expect(broken).toContain('The chain is broken at entry 1.');
    expect(broken).toContain('3 entries are left out');
    expect(broken).toContain('No changes have been evaluated.');
  });
});
