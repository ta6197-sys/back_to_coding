export interface RunRecord {
  number: string;
  code: string;
  language: string;
  judgeId: string;
  durationMs: number;
  results: { index: number; result: string; elapsed: number; stdout: string; stderr: string }[];
}

export function summarizeRun(run: RunRecord) {
  if (!run.results.length) throw new Error('테스트 결과가 없는 실행은 저장하지 않습니다.');
  const results = run.results.map((r) => r.result);
  const localResult = results.every((r) => r === '맞았습니다!!')
    ? 'passed'
    : results.some((r) => r === '시간 초과')
      ? 'timeout'
      : results.some((r) => ['런타임 에러', '컴파일 에러', '실행 중단', '출력 초과'].includes(r))
        ? 'error'
        : 'failed';
  return {
    problemId: Number(run.number),
    code: run.code,
    language: run.language,
    runId: run.judgeId,
    durationMs: Math.max(0, Math.round(run.durationMs)),
    localResult,
    caseResults: run.results.map((r) => ({ ...r, stdout: r.stdout.slice(0, 2000), stderr: r.stderr.slice(0, 2000) })),
  };
}
