/** An error whose message is written for the person using the app. */
export class UserFacingError extends Error {}

export function describeError(error: unknown, fallback: string): string {
  if (error instanceof UserFacingError) return error.message;
  console.error(fallback, error);
  return fallback;
}
