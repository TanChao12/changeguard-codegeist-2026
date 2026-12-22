import type { ChangeEvidence, PageEvidence } from '../src/core/complianceEngine';
import { DEFAULT_POLICY, FRAMEWORKS } from '../src/core/frameworks';
import type { Framework, LedgerEntry, PolicyConfig, RelatedWorkItem } from '../src/types';

export const ASSIGNEE = { accountId: 'dev-1', displayName: 'Dana Developer' };
export const REVIEWER = { accountId: 'qa-1', displayName: 'Quinn Quality' };

export const policyFor = (framework: Framework, minScore = 85): PolicyConfig => ({
  ...DEFAULT_POLICY,
  framework,
  minScore,
  requiredGates: FRAMEWORKS[framework].requiredGates,
});

export const approvedPage = (overrides: Partial<PageEvidence> = {}): PageEvidence => ({
  id: '100',
  title: 'Alarm design specification',
  url: 'https://example.atlassian.net/wiki/spaces/QMS/pages/100',
  isCurrent: true,
  labels: ['design-approved'],
  hasRiskAssessment: false,
  ownerIds: [],
  ...overrides,
});

export const workItem = (overrides: Partial<RelatedWorkItem> = {}): RelatedWorkItem => ({
  issueId: '20',
  key: 'QMS-20',
  summary: 'Validate the library',
  kind: 'BLOCKED_BY',
  statusName: 'In Progress',
  statusCategory: 'indeterminate',
  sources: ['JIRA_REST'],
  ...overrides,
});

export const attestation = (overrides: Partial<LedgerEntry> = {}): LedgerEntry => ({
  seq: 1,
  timestamp: '2026-12-22T02:00:00.000Z',
  issueKey: 'QMS-1',
  actorAccountId: REVIEWER.accountId,
  actionType: 'ATTEST',
  framework: 'ISO_13485',
  scoreAtApproval: 85,
  note: '',
  prevHash: '0'.repeat(64),
  entryHash: 'a'.repeat(64),
  ...overrides,
});

/** A change that passes gates 1 to 4 and still needs an attestation. */
export const completeEvidence = (overrides: Partial<ChangeEvidence> = {}): ChangeEvidence => ({
  issueUrl: '/browse/QMS-1',
  assignee: ASSIGNEE,
  reviewers: [REVIEWER],
  descriptionHasRiskAssessment: true,
  pages: [approvedPage()],
  relationships: [],
  sharedTeams: [],
  ...overrides,
});
