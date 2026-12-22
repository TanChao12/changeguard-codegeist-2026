import { makeResolver } from '@forge/resolver';
import { describeError, UserFacingError } from '../services/errors';
import {
  attestChange,
  evaluateChange,
  exportAuditPacket,
  findChanges,
  getPortfolio,
  type Caller,
} from '../services/readinessService';
import { readLedger, savePolicy } from '../services/storageService';
import type { ResolverDefinitions, Result } from '../types';

function callerFrom({ accountId, cloudId }: Record<string, unknown>): Caller {
  if (typeof accountId !== 'string' || typeof cloudId !== 'string') {
    throw new UserFacingError('Sign in to Jira to use ChangeGuard.');
  }
  return { accountId, cloudId };
}

async function toResult<T>(fallback: string, work: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    return { ok: false, reason: describeError(error, fallback) };
  }
}

export const handler = makeResolver<ResolverDefinitions>({
  evaluateChange: ({ payload, context }) =>
    toResult('This change could not be evaluated.', () => evaluateChange(payload.issueKey, callerFrom(context))),
  attestChange: ({ payload, context }) =>
    toResult('The attestation was not recorded.', () =>
      attestChange(payload.issueKey, payload.note, callerFrom(context)),
    ),
  getPortfolio: () => toResult('The portfolio could not be loaded.', getPortfolio),
  findChanges: ({ payload }) => toResult('The search did not work.', () => findChanges(payload.jql)),
  verifyLedger: () =>
    toResult('The ledger could not be verified.', async () => (await readLedger()).verification),
  savePolicy: ({ payload, context }) =>
    toResult('The policy was not saved.', () => savePolicy(payload, callerFrom(context).accountId)),
  exportAuditPacket: () => toResult('The audit packet could not be created.', exportAuditPacket),
});
