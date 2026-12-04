export interface Question {
  id: number;
  title: string;
  kind: string;
  concept: string;
  prompt: string;
  starter: string;
  example: string;
  outcome: "correct" | "incorrect" | "skipped" | null;
}
export interface Concept {
  id: string;
  title: string;
  lesson: string;
  example: string;
  prerequisites: string[];
  observations: number;
  mastered:boolean; independent:number;check:string;
  score: number | null;
}
export interface Task {
  id: number;
  slot: number;
  problem_id: number;
  title: string;
  concept: string;
  level: number;
  category: string; rank:string;
  reason: string;
  status: string;
}
export interface Entry {
  id: number;
  task_id: number;
  problem_id: number;
  title: string;
  concept: string;
  result: string;
  helped: boolean;
  submission_no: string;
  revision: number;
  created: string;
  source: string;
}
export interface Workspace {
  day: string;
  timezone: string; target_rank:string;adjustment:string;plan_rank:string|null;
  planned: boolean;
  questions: Question[];
  tasks: Task[];
  concepts: Concept[];
  goal: number;
  history: Entry[];
}
export interface Run {
  status: string;
  output: string;
  elapsed_ms: number;
  revision: number;
}
export interface Detail {
  id: number;
  problem_id: number;
  title: string;
  concept: string;
  level: number;
  day: string;
  reason: string;
  revision: number;
  code: string;
  stdin: string;
  run: Run | null;
  history: Entry[];
}
export const categories: Record<string, string> = {
  review: "복습",
  weak: "취약 개념",
  current: "현재 학습",
  challenge: "도전",
};
export const verdicts: Record<string, string> = {
  accepted: "맞았습니다",
  wrong: "틀렸습니다",
  timeout: "시간 초과",
  runtime: "런타임 오류",
};
export const outcome: Record<string, string> = {
  correct: "정답",
  incorrect: "보충 필요",
  skipped: "미측정",
};
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await fetch("/api" + path, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new ApiError(
      response.status,
      typeof err.detail === "string"
        ? err.detail
        : "입력과 연결 상태를 확인해 주세요.",
    );
  }
  return response.json();
}
export function message(err: unknown) {
  return err instanceof Error ? err.message : "잠시 후 다시 시도해 주세요.";
}
export async function loadWorkspace() {
  let state = await api<Workspace>("/workspace");
  if (!state.planned && state.questions.every((q) => q.outcome)) {
    await api("/daily-plans", "POST");
    state = await api<Workspace>("/workspace");
  }
  return state;
}
export function prettyDate(day: string) {
  return new Intl.DateTimeFormat("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "long",
    timeZone: "Asia/Seoul",
  }).format(new Date(day + "T12:00:00+09:00"));
}
