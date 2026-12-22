import type {
  EvidenceItem,
  EvidenceSource,
  GateId,
  GateResult,
  GateStatus,
  LedgerEntry,
  Person,
  PolicyConfig,
  PortfolioMetrics,
  ReadinessStatus,
  RelatedWorkItem,
} from '../types';
import { FRAMEWORKS, GATE_ORDER } from './frameworks';

export const APPROVAL_LABELS = ['approved', 'sop-approved', 'design-approved'];
const BLOCKED_BELOW = 60;

export interface PageEvidence {
  id: string;
  title: string;
  url: string;
  isCurrent: boolean;
  labels: string[];
  hasRiskAssessment: boolean;
  ownerIds: string[];
}

export interface ChangeEvidence {
  issueUrl: string;
  assignee?: Person;
  reviewers: Person[];
  descriptionHasRiskAssessment: boolean;
  pages: PageEvidence[];
  /** Set when some linked pages could not be read, so a missing item is not proof of absence. */
  pagesUnreadableReason?: string;
  relationships: RelatedWorkItem[];
  /** Teams the assignee and a reviewer have in common. */
  sharedTeams: string[];
  attestation?: LedgerEntry;
}

export interface ComplianceResult {
  score: number;
  /** Points of gates 1 to 4: what a person attests to. */
  evidenceScore: number;
  status: ReadinessStatus;
  gates: GateResult[];
}

interface Finding {
  status: GateStatus;
  summary: string;
  evidence?: EvidenceItem[];
  warning?: string;
  remediation?: string;
  provenance: EvidenceSource[];
}

type EvidenceGateId = Exclude<GateId, 'LEDGER_ATTESTATION'>;

const pageEvidence = (page: PageEvidence): EvidenceItem => ({ label: page.title, url: page.url });
const countOf = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

function checkApprovedSpec({ pages, pagesUnreadableReason }: ChangeEvidence): Finding {
  const approved = pages.filter((page) => page.isCurrent && page.labels.some((label) => APPROVAL_LABELS.includes(label)));
  const provenance: EvidenceSource[] = ['JIRA_REST', 'CONFLUENCE_REST'];
  if (approved.length > 0) {
    return {
      status: 'PASS',
      summary: `${countOf(approved.length, 'approved page')} linked.`,
      evidence: approved.map(pageEvidence),
      provenance,
    };
  }
  if (pagesUnreadableReason) {
    return {
      status: 'UNKNOWN',
      summary: pagesUnreadableReason,
      remediation: 'Ask for access to the linked pages, or ask someone who has it to evaluate this change.',
      provenance,
    };
  }
  if (pages.length === 0) {
    return {
      status: 'FAIL',
      summary: 'No Confluence page is linked to this change.',
      remediation: `Link the specification to this issue, then add the label "${APPROVAL_LABELS[0]}" to the page once it is approved.`,
      provenance,
    };
  }
  return {
    status: 'FAIL',
    summary: `${countOf(pages.length, 'page')} linked, but none has an approval label.`,
    evidence: pages.map(pageEvidence),
    remediation: `After approval, add one of these labels to the page: ${APPROVAL_LABELS.join(', ')}.`,
    provenance,
  };
}

function checkRiskAssessment(evidence: ChangeEvidence): Finding {
  const pages = evidence.pages.filter((page) => page.hasRiskAssessment);
  if (evidence.descriptionHasRiskAssessment || pages.length > 0) {
    return {
      status: 'PASS',
      summary: evidence.descriptionHasRiskAssessment
        ? 'Documented in the issue description.'
        : `Documented on ${countOf(pages.length, 'linked page')}.`,
      evidence: evidence.descriptionHasRiskAssessment
        ? [{ label: 'Issue description', url: evidence.issueUrl }]
        : pages.map(pageEvidence),
      provenance: evidence.descriptionHasRiskAssessment ? ['JIRA_REST'] : ['CONFLUENCE_REST'],
    };
  }
  const provenance: EvidenceSource[] = ['JIRA_REST', 'CONFLUENCE_REST'];
  const remediation =
    'Link a page that has a "Risk Assessment" or "Risk Analysis" section, or add that section to the issue description with the hazards, their severity and the mitigations.';
  return evidence.pagesUnreadableReason
    ? {
        status: 'UNKNOWN',
        summary: `Not in the issue description. ${evidence.pagesUnreadableReason}`,
        remediation,
        provenance,
      }
    : { status: 'FAIL', summary: 'No risk or impact assessment was found.', remediation, provenance };
}

function checkBlockers({ relationships }: ChangeEvidence): Finding {
  const blockers = relationships.filter((item) => item.kind === 'BLOCKED_BY');
  const open = blockers.filter((item) => item.statusCategory !== 'done');
  const unreadable = open.filter((item) => item.statusCategory === 'unknown');
  const provenance: EvidenceSource[] = relationships.some((item) => item.sources.includes('TEAMWORK_GRAPH'))
    ? ['TEAMWORK_GRAPH', 'JIRA_REST']
    : ['JIRA_REST'];

  if (open.length === 0) {
    return {
      status: 'PASS',
      summary: blockers.length === 0 ? 'Nothing blocks this change.' : `${countOf(blockers.length, 'blocker')}, all done.`,
      evidence: blockers.map((item) => ({ label: `${item.key}: ${item.statusName}`, url: `/browse/${item.key}` })),
      provenance,
    };
  }
  const evidence = open.map((item) => ({ label: `${item.key}: ${item.statusName}`, url: `/browse/${item.key}` }));
  if (unreadable.length === open.length) {
    return {
      status: 'UNKNOWN',
      summary: `The status of ${countOf(open.length, 'blocker')} could not be read.`,
      evidence,
      remediation: 'Ask someone with access to the blocking work items to evaluate this change.',
      provenance,
    };
  }
  return {
    status: 'FAIL',
    summary: `${countOf(open.length, 'upstream blocker')} not done.`,
    evidence,
    remediation: `Finish ${open.map((item) => item.key).join(', ')}, or remove the link if it no longer blocks this change.`,
    provenance,
  };
}

function checkReviewer({ assignee, reviewers, sharedTeams, pages }: ChangeEvidence): Finding {
  const provenance: EvidenceSource[] = ['JIRA_REST'];
  if (reviewers.length === 0) {
    return {
      status: 'FAIL',
      summary: 'No reviewer is named.',
      remediation: 'Fill in a Reviewer or Approver field, or add a line such as "Reviewer: @name" to the description.',
      provenance,
    };
  }
  if (!assignee) {
    return {
      status: 'FAIL',
      summary: 'The change has no assignee, so independence cannot be shown.',
      evidence: reviewers.map((person) => ({ label: person.displayName })),
      remediation: 'Assign the change to the person who is making it.',
      provenance,
    };
  }
  const independent = reviewers.filter((person) => person.accountId !== assignee.accountId);
  if (independent.length === 0) {
    return {
      status: 'FAIL',
      summary: 'The reviewer is also the assignee.',
      evidence: [{ label: assignee.displayName }],
      remediation: 'Name a reviewer who is not making the change.',
      provenance,
    };
  }

  const ownsSpec = pages.some((page) => independent.every((person) => page.ownerIds.includes(person.accountId)));
  const warnings = [
    ownsSpec && 'The reviewer owns a linked page.',
    sharedTeams.length > 0 && `The reviewer and assignee share ${countOf(sharedTeams.length, 'team')}.`,
  ].filter((warning): warning is string => Boolean(warning));
  return {
    status: 'PASS',
    summary: 'The reviewer is not the assignee.',
    evidence: independent.map((person) => ({ label: person.displayName })),
    warning: warnings.length > 0 ? `${warnings.join(' ')} Confirm that the review is independent.` : undefined,
    provenance: warnings.length > 0 ? ['JIRA_REST', 'TEAMWORK_GRAPH'] : provenance,
  };
}

function checkAttestation(
  { attestation, assignee }: ChangeEvidence,
  policy: PolicyConfig,
  evidenceScore: number,
): Finding {
  const provenance: EvidenceSource[] = ['LEDGER'];
  if (!attestation) {
    return {
      status: 'FAIL',
      summary: 'Nobody has attested to this change.',
      remediation: 'Ask a person other than the assignee to review the evidence and record an attestation.',
      provenance,
    };
  }
  const evidence = [{ label: `Ledger entry ${attestation.seq}` }];
  const lapsedBecause =
    attestation.framework !== policy.framework
      ? 'The framework changed after the attestation.'
      : attestation.actorAccountId === assignee?.accountId
        ? 'The person who attested is now the assignee.'
        : evidenceScore !== attestation.scoreAtApproval
          ? 'The evidence changed after the attestation.'
          : undefined;
  return lapsedBecause
    ? {
        status: 'FAIL',
        summary: `${lapsedBecause} It no longer applies.`,
        evidence,
        remediation: 'Review the current evidence and record a new attestation.',
        provenance,
      }
    : { status: 'PASS', summary: 'The attestation covers the current evidence.', evidence, provenance };
}

const EVIDENCE_CHECKS: Record<EvidenceGateId, (evidence: ChangeEvidence) => Finding> = {
  APPROVED_SPEC: checkApprovedSpec,
  RISK_ASSESSMENT: checkRiskAssessment,
  NO_BLOCKERS: checkBlockers,
  INDEPENDENT_REVIEWER: checkReviewer,
};

function toGateResult(id: GateId, finding: Finding, policy: PolicyConfig): GateResult {
  const { weight, ...definition } = FRAMEWORKS[policy.framework].gates[id];
  return {
    id,
    ...definition,
    evidence: [],
    ...finding,
    isRequired: policy.requiredGates.includes(id),
    points: finding.status === 'PASS' ? weight : 0,
    maxPoints: weight,
  };
}

function decideStatus(score: number, gates: GateResult[], evidence: ChangeEvidence, minScore: number): ReadinessStatus {
  const hasOpenBlocker = evidence.relationships.some(
    (item) => item.kind === 'BLOCKED_BY' && item.statusCategory !== 'done',
  );
  if (score < BLOCKED_BELOW || hasOpenBlocker) return 'BLOCKED';
  const requiredGatesPass = gates.every((gate) => !gate.isRequired || gate.status === 'PASS');
  return score >= minScore && requiredGatesPass ? 'AUDIT_READY' : 'AT_RISK';
}

/** Scores a change. Each gate gives all of its points or none, and the same evidence always gives the same result. */
export function evaluateCompliance(evidence: ChangeEvidence, policy: PolicyConfig): ComplianceResult {
  const evidenceGates = GATE_ORDER.filter((id): id is EvidenceGateId => id !== 'LEDGER_ATTESTATION').map((id) =>
    toGateResult(id, EVIDENCE_CHECKS[id](evidence), policy),
  );
  const evidenceScore = evidenceGates.reduce((total, gate) => total + gate.points, 0);
  const attestationGate = toGateResult(
    'LEDGER_ATTESTATION',
    checkAttestation(evidence, policy, evidenceScore),
    policy,
  );
  const gates = [...evidenceGates, attestationGate];
  const score = evidenceScore + attestationGate.points;
  return { score, evidenceScore, gates, status: decideStatus(score, gates, evidence, policy.minScore) };
}

export function summarizePortfolio(changes: { score: number; status: ReadinessStatus }[]): PortfolioMetrics {
  const countStatus = (status: ReadinessStatus) => changes.filter((change) => change.status === status).length;
  const totalScore = changes.reduce((sum, change) => sum + change.score, 0);
  return {
    averageScore: changes.length === 0 ? 0 : Math.round(totalScore / changes.length),
    total: changes.length,
    blocked: countStatus('BLOCKED'),
    atRisk: countStatus('AT_RISK'),
    auditReady: countStatus('AUDIT_READY'),
  };
}
