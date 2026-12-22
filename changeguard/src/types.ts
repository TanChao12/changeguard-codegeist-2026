export type Framework = 'ISO_13485' | 'FDA_21CFR11' | 'SOX_ITGC';

export type GateId =
  | 'APPROVED_SPEC'
  | 'RISK_ASSESSMENT'
  | 'NO_BLOCKERS'
  | 'INDEPENDENT_REVIEWER'
  | 'LEDGER_ATTESTATION';

export type GateStatus = 'PASS' | 'FAIL' | 'UNKNOWN';
export type ReadinessStatus = 'AUDIT_READY' | 'AT_RISK' | 'BLOCKED';
export type EvidenceSource = 'TEAMWORK_GRAPH' | 'JIRA_REST' | 'CONFLUENCE_REST' | 'LEDGER';
export type ContextSource = 'TEAMWORK_GRAPH' | 'HYBRID' | 'REST_FALLBACK';

export interface PolicyConfig {
  framework: Framework;
  requiredGates: GateId[];
  minScore: number;
  updatedAt: string;
  updatedBy: string;
}

export interface EvidenceItem {
  label: string;
  url?: string;
}

export interface GateResult {
  id: GateId;
  title: string;
  requirement: string;
  controlReference: string;
  status: GateStatus;
  isRequired: boolean;
  points: number;
  maxPoints: number;
  /** Never contains page or issue titles, so it is safe to show to anyone who can see the issue. */
  summary: string;
  evidence: EvidenceItem[];
  warning?: string;
  remediation?: string;
  provenance: EvidenceSource[];
}

export type RelationshipKind = 'BLOCKED_BY' | 'BLOCKS' | 'PARENT' | 'CHILD' | 'LINKED';
export type StatusCategory = 'new' | 'indeterminate' | 'done' | 'unknown';

export interface RelatedWorkItem {
  issueId: string;
  key: string;
  summary: string;
  kind: RelationshipKind;
  statusName: string;
  statusCategory: StatusCategory;
  sources: ('TEAMWORK_GRAPH' | 'JIRA_REST')[];
}

export interface ContextProvenance {
  source: ContextSource;
  twgEdgesFound: number;
  restLinksFound: number;
  note: string;
}

export interface Person {
  accountId: string;
  displayName: string;
}

export interface LedgerEntry {
  seq: number;
  timestamp: string;
  issueKey: string;
  actorAccountId: string;
  actionType: 'ATTEST' | 'POLICY_CHANGE';
  framework: Framework;
  /** Points of gates 1 to 4 when the entry was signed. */
  scoreAtApproval: number;
  note: string;
  prevHash: string;
  entryHash: string;
}

export interface LedgerVerification {
  valid: boolean;
  checkedCount: number;
  brokenAtSeq?: number;
  latestHash: string;
}

export interface ReadinessSnapshot {
  issueKey: string;
  issueId: string;
  framework: Framework;
  minScore: number;
  score: number;
  status: ReadinessStatus;
  gates: GateResult[];
  provenance: ContextProvenance;
  evaluatedAt: string;
  /** The evidence was read with this user's permissions. */
  evaluatedBy: string;
}

export interface ChangeEvaluation {
  snapshot: ReadinessSnapshot;
  summary: string;
  relationships: RelatedWorkItem[];
  attestation?: LedgerEntry;
  /** Reason the current user cannot attest, if any. */
  attestationBlockedReason?: string;
}

export interface PortfolioRow {
  issueKey: string;
  summary: string;
  framework: Framework;
  isOutdated: boolean;
  score: number;
  status: ReadinessStatus;
  missingGates: string[];
  provenance: ContextProvenance;
  evaluatedAt: string;
}

export interface PortfolioMetrics {
  averageScore: number;
  total: number;
  blocked: number;
  atRisk: number;
  auditReady: number;
}

export interface LedgerRow {
  seq: number;
  timestamp: string;
  /** Undefined when the current user cannot see the issue. */
  issueKey?: string;
  actionType: LedgerEntry['actionType'];
  actorAccountId: string;
  note?: string;
  entryHash: string;
}

export interface Portfolio {
  policy: PolicyConfig;
  isDefaultPolicy: boolean;
  canEditPolicy: boolean;
  rows: PortfolioRow[];
  metrics: PortfolioMetrics;
  ledger: LedgerRow[];
  verification: LedgerVerification;
}

export interface AuditPacket {
  fileName: string;
  markdown: string;
}

export type Result<T> = { ok: true; value: T } | { ok: false; reason: string };

/** Calls the UI can make to the backend. */
export type ResolverDefinitions = {
  evaluateChange: (payload: { issueKey: string }) => Result<ChangeEvaluation>;
  attestChange: (payload: { issueKey: string; note: string }) => Result<{ entry: LedgerEntry; evaluation: ChangeEvaluation }>;
  getPortfolio: () => Result<Portfolio>;
  findChanges: (payload: { jql: string }) => Result<string[]>;
  verifyLedger: () => Result<LedgerVerification>;
  savePolicy: (payload: { framework: Framework; minScore: number }) => Result<PolicyConfig>;
  exportAuditPacket: () => Result<AuditPacket>;
};
