// Daily plans are introduced in stage 2. Do not call the upstream hosted service.
export function useFetchDailyProblem(): { date: string; problemNumbers: string[] } | null {
  return null;
}
