import { FRAMEWORKS } from '../core/frameworks';
import { STATUS_LABELS } from '../core/reports';
import { describeError, UserFacingError } from '../services/errors';
import { getChangeIssue } from '../services/jira';
import {
  attestChange,
  evaluateChange,
  parseIssueKey,
  postRemediationChecklist as postChecklist,
  type Caller,
} from '../services/readinessService';
import { readLedger } from '../services/storageService';
import type { ChangeEvaluation } from '../types';

interface ActionPayload {
  issueKey?: string;
  note?: string;
  context?: {
    cloudId?: string;
    jira?: { issueKey?: string };
  };
}

interface InvocationContext {
  accountId?: string;
  cloudId?: string;
  principal?: { accountId?: string };
  installContext?: string;
}

/** The parts of an evaluation that an agent needs to explain it. */
function describeEvaluation({ snapshot, summary, relationships, attestation }: ChangeEvaluation) {
  const related = (kinds: string[]) =>
    relationships
      .filter((item) => kinds.includes(item.kind))
      .map((item) => ({ issueKey: item.key, summary: item.summary, status: item.statusName }));
  return {
    issueKey: snapshot.issueKey,
    summary,
    framework: FRAMEWORKS[snapshot.framework].label,
    score: snapshot.score,
    status: STATUS_LABELS[snapshot.status],
    scoreNeededForAuditReady: snapshot.minScore,
    gates: snapshot.gates.map((gate) => ({
      title: gate.title,
      result: gate.status,
      isRequired: gate.isRequired,
      points: `${gate.points} of ${gate.maxPoints}`,
      controlReference: gate.controlReference,
      finding: gate.summary,
      evidence: gate.evidence.map((item) => item.label),
      warning: gate.warning,
      remediation: gate.remediation,
    })),
    failedGates: snapshot.gates.filter((gate) => gate.status !== 'PASS').map((gate) => gate.title),
    blastRadius: {
      upstreamBlockers: related(['BLOCKED_BY']),
      downstreamImpacted: related(['BLOCKS', 'CHILD']),
      related: related(['PARENT', 'LINKED']),
    },
    latestAttestation: attestation && {
      sequence: attestation.seq,
      recordedAt: attestation.timestamp,
      entryHash: attestation.entryHash,
    },
    contextProvenance: snapshot.provenance,
  };
}

async function readVerifiedLedger(issueKey: string | undefined) {
  const { entries, verification } = await readLedger();
  if (!issueKey) return { verification };
  // Reading the issue proves that the caller may see it before its entries are returned.
  const { key } = await getChangeIssue(issueKey);
  return {
    verification,
    issueKey: key,
    entries: entries
      .filter((entry) => entry.issueKey === key)
      .map(({ seq, timestamp, actionType, scoreAtApproval, note, entryHash }) => ({
        sequence: seq,
        recordedAt: timestamp,
        action: actionType,
        evidenceScore: scoreAtApproval,
        note,
        entryHash,
      })),
  };
}

type Work = (issueKey: string | undefined, caller: Caller, payload: ActionPayload) => Promise<object>;

/**
 * Every action has its own Forge function, so the manifest alone decides which one runs. A shared function would have to
 * read the action key from the payload, which an external MCP client may be able to influence.
 */
function defineAction(work: Work) {
  return async (payload: ActionPayload, context: InvocationContext = {}) => {
    try {
      // Identity comes from the platform only. A payload value could have been written by the model.
      const accountId = context.accountId ?? context.principal?.accountId;
      const cloudId =
        context.cloudId ?? context.installContext?.match(/site\/([\w-]+)/)?.[1] ?? payload.context?.cloudId;
      if (!accountId || !cloudId) throw new UserFacingError('Sign in to Jira to use ChangeGuard.');
      // The model fills in the inputs, so fall back to the issue that the user is actually viewing.
      const issueKey = parseIssueKey(payload.issueKey) ?? parseIssueKey(payload.context?.jira?.issueKey);
      return { ok: true, ...(await work(issueKey, { accountId, cloudId }, payload)) };
    } catch (error) {
      return { ok: false, message: describeError(error, 'ChangeGuard could not complete this request.') };
    }
  };
}

export const analyzeChangeContext = defineAction(async (issueKey, caller) =>
  describeEvaluation(await evaluateChange(issueKey, caller)),
);

export const verifyAuditLedger = defineAction((issueKey) => readVerifiedLedger(issueKey));

export const postRemediationChecklist = defineAction(async (issueKey, caller) => {
  const { evaluation, commentId } = await postChecklist(issueKey, caller);
  return { commentPosted: true, commentId, ...describeEvaluation(evaluation) };
});

export const logComplianceAttestation = defineAction(async (issueKey, caller, { note }) => {
  const { entry, evaluation } = await attestChange(issueKey, note, caller);
  return {
    attestationRecorded: true,
    sequence: entry.seq,
    entryHash: entry.entryHash,
    score: evaluation.snapshot.score,
    status: STATUS_LABELS[evaluation.snapshot.status],
  };
});
