import { makeInvoke } from '@forge/bridge';
import type { ResolverDefinitions, Result } from '../types';

export const callBackend = makeInvoke<ResolverDefinitions>();

/** Turns a failed result into an exception, so callers handle every failure in one place. */
export async function unwrap<T>(call: Promise<Result<T>>): Promise<T> {
  const result = await call;
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}

export const messageOf = (error: unknown) =>
  error instanceof Error && error.message ? error.message : 'ChangeGuard did not respond.';
