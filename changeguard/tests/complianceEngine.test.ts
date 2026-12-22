import { describe, expect, it } from 'vitest';
import { evaluateCompliance, summarizePortfolio, type ChangeEvidence } from '../src/core/complianceEngine';
import { FRAMEWORKS, GATE_ORDER } from '../src/core/frameworks';
import type { Framework, GateId } from '../src/types';
import { approvedPage, ASSIGNEE, attestation, completeEvidence, policyFor, REVIEWER, workItem } from './fixtures';

const frameworks = Object.keys(FRAMEWORKS) as Framework[];
const ISO = policyFor('ISO_13485');

const gateOf = (evidence: ChangeEvidence, id: GateId, policy = ISO) =>
  evaluateCompliance(evidence, policy).gates.find((gate) => gate.id === id)!;

describe('frameworks', () => {
  it.each(frameworks)('%s has weights that add up to 100', (framework) => {
    const total = GATE_ORDER.reduce((sum, id) => sum + FRAMEWORKS[framework].gates[id].weight, 0);
    expect(total).toBe(100);
  });

  it('weights and names the gates differently', () => {
    const summaries = frameworks.map((framework) => JSON.stringify(FRAMEWORKS[framework].gates));
    expect(new Set(summaries).size).toBe(3);
  });
});

describe('score and status', () => {
  it.each(frameworks)('%s gives 100 and audit ready to a complete, attested change', (framework) => {
    const scoreAtApproval = 100 - FRAMEWORKS[framework].gates.LEDGER_ATTESTATION.weight;
    const evidence = completeEvidence({ attestation: attestation({ framework, scoreAtApproval }) });
    const result = evaluateCompliance(evidence, policyFor(framework));
    expect(result).toMatchObject({ score: 100, status: 'AUDIT_READY' });
    expect(result.gates.map((gate) => gate.id)).toEqual(GATE_ORDER);
    expect(result.gates.every((gate) => gate.remediation === undefined)).toBe(true);
  });

  it('is not audit ready at 85 points without an attestation', () => {
    expect(evaluateCompliance(completeEvidence(), ISO)).toMatchObject({
      score: 85,
      evidenceScore: 85,
      status: 'AT_RISK',
    });
  });

  it('is blocked by an open upstream blocker even with a score above 60', () => {
    const result = evaluateCompliance(completeEvidence({ relationships: [workItem()] }), ISO);
    expect(result).toMatchObject({ score: 65, status: 'BLOCKED' });
  });

  it('is blocked below 60 points', () => {
    const result = evaluateCompliance(completeEvidence({ pages: [], reviewers: [] }), ISO);
    expect(result).toMatchObject({ score: 45, status: 'BLOCKED' });
  });

  it('lets SOX pass without an optional gate, but not ISO 13485', () => {
    const evidence = (framework: Framework) =>
      completeEvidence({ pages: [], attestation: attestation({ framework, scoreAtApproval: 60 }) });
    expect(evaluateCompliance(evidence('SOX_ITGC'), policyFor('SOX_ITGC'))).toMatchObject({
      score: 85,
      status: 'AUDIT_READY',
    });
    expect(evaluateCompliance(evidence('ISO_13485'), ISO).status).toBe('AT_RISK');
  });

  it('applies the minimum score of the policy', () => {
    const evidence = completeEvidence({
      pages: [],
      attestation: attestation({ framework: 'SOX_ITGC', scoreAtApproval: 60 }),
    });
    expect(evaluateCompliance(evidence, policyFor('SOX_ITGC', 90))).toMatchObject({ score: 85, status: 'AT_RISK' });
  });

  it('gives a remediation for every gate that does not pass', () => {
    const evidence = completeEvidence({
      pages: [],
      reviewers: [],
      descriptionHasRiskAssessment: false,
      relationships: [workItem()],
    });
    const { gates, score } = evaluateCompliance(evidence, ISO);
    expect(score).toBe(0);
    expect(gates.every((gate) => gate.status === 'FAIL' && gate.remediation)).toBe(true);
  });
});

describe('approved specification', () => {
  it.each(['approved', 'sop-approved', 'design-approved'])('accepts the label %s', (label) => {
    const evidence = completeEvidence({ pages: [approvedPage({ labels: [label] })] });
    expect(gateOf(evidence, 'APPROVED_SPEC').status).toBe('PASS');
  });

  it.each([
    ['an unlabelled page', { labels: ['draft'] }],
    ['a page that is not published', { isCurrent: false }],
  ])('rejects %s', (_name, page) => {
    expect(gateOf(completeEvidence({ pages: [approvedPage(page)] }), 'APPROVED_SPEC').status).toBe('FAIL');
  });

  it('reports unknown, not fail, when pages cannot be read', () => {
    const evidence = completeEvidence({ pages: [], pagesUnreadableReason: '1 page could not be read.' });
    expect(gateOf(evidence, 'APPROVED_SPEC')).toMatchObject({ status: 'UNKNOWN', points: 0 });
  });
});

describe('risk assessment', () => {
  it('accepts an assessment on a linked page', () => {
    const evidence = completeEvidence({
      descriptionHasRiskAssessment: false,
      pages: [approvedPage({ hasRiskAssessment: true })],
    });
    expect(gateOf(evidence, 'RISK_ASSESSMENT').status).toBe('PASS');
  });
});

describe('blockers', () => {
  it.each([
    ['every blocker is done', workItem({ statusCategory: 'done' })],
    ['this change blocks something else', workItem({ kind: 'BLOCKS' })],
  ])('passes when %s', (_name, item) => {
    expect(gateOf(completeEvidence({ relationships: [item] }), 'NO_BLOCKERS').status).toBe('PASS');
  });

  it('names the open blocker in the remediation', () => {
    expect(gateOf(completeEvidence({ relationships: [workItem()] }), 'NO_BLOCKERS').remediation).toContain('QMS-20');
  });

  it('reports unknown when no blocker status can be read, and still blocks the change', () => {
    const evidence = completeEvidence({ relationships: [workItem({ statusCategory: 'unknown' })] });
    expect(gateOf(evidence, 'NO_BLOCKERS').status).toBe('UNKNOWN');
    expect(evaluateCompliance(evidence, ISO).status).toBe('BLOCKED');
  });
});

describe('independent reviewer', () => {
  it.each([
    ['the reviewer is the assignee', { reviewers: [ASSIGNEE] }],
    ['there is no assignee to compare with', { assignee: undefined }],
    ['no reviewer is named', { reviewers: [] }],
  ])('fails when %s', (_name, overrides) => {
    expect(gateOf(completeEvidence(overrides), 'INDEPENDENT_REVIEWER').status).toBe('FAIL');
  });

  it('warns without failing when the reviewer shares a team or owns the page', () => {
    const evidence = completeEvidence({
      sharedTeams: ['Firmware'],
      pages: [approvedPage({ ownerIds: [REVIEWER.accountId] })],
    });
    const gate = gateOf(evidence, 'INDEPENDENT_REVIEWER');
    expect(gate.status).toBe('PASS');
    expect(gate.warning).toContain('owns a linked page');
    expect(gate.warning).toContain('share 1 team');
  });
});

describe('attestation', () => {
  it('lapses when evidence is removed later', () => {
    const evidence = completeEvidence({ pages: [], attestation: attestation({ scoreAtApproval: 85 }) });
    expect(gateOf(evidence, 'LEDGER_ATTESTATION')).toMatchObject({ status: 'FAIL', points: 0 });
  });

  it('lapses when evidence is added later, because nobody has reviewed the new evidence', () => {
    const evidence = completeEvidence({ attestation: attestation({ scoreAtApproval: 60 }) });
    expect(gateOf(evidence, 'LEDGER_ATTESTATION')).toMatchObject({ status: 'FAIL', points: 0 });
  });

  it('lapses when the person who attested becomes the assignee', () => {
    const evidence = completeEvidence({ attestation: attestation({ actorAccountId: ASSIGNEE.accountId }) });
    expect(gateOf(evidence, 'LEDGER_ATTESTATION').summary).toContain('now the assignee');
  });

  it('lapses when the framework changes', () => {
    const evidence = completeEvidence({ attestation: attestation({ framework: 'SOX_ITGC', scoreAtApproval: 0 }) });
    expect(gateOf(evidence, 'LEDGER_ATTESTATION').summary).toContain('framework changed');
  });
});

describe('portfolio', () => {
  it('counts statuses and rounds the average', () => {
    expect(
      summarizePortfolio([
        { score: 100, status: 'AUDIT_READY' },
        { score: 65, status: 'BLOCKED' },
        { score: 70, status: 'AT_RISK' },
      ]),
    ).toEqual({ averageScore: 78, total: 3, blocked: 1, atRisk: 1, auditReady: 1 });
  });

  it('handles an empty portfolio', () => {
    expect(summarizePortfolio([]).averageScore).toBe(0);
  });
});
