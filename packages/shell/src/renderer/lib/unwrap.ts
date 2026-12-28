import type { Result } from "neverthrow";

// An API call's answer for React Query, which hears of a failure as a throw.
export const unwrap = async <T>(result: Promise<Result<T, { message: string }>>) => {
  const r = await result;
  if (r.isErr()) throw new Error(r.error.message);
  return r.value;
};
