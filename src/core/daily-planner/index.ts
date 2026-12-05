export interface Concept {
  id: string;
  name: string;
  level: number;
  tags: string[];
  prerequisites: string[];
  description: string;
}
export interface LearningSettings {
  focus: string;
  completedConcepts: string[];
  targetDifficulty: number;
}
export interface Candidate {
  problemId: number;
  title: string;
  difficulty: number | null;
  solved: boolean;
  metadata: { tags?: { key: string }[]; isSolvable?: boolean };
}
export interface PlanItem {
  problemId: number;
  category: string;
  reason: string;
  completed?: boolean;
}
export interface DailyPlan {
  date: string;
  items: PlanItem[];
}
export interface Snapshot {
  problems: Candidate[];
  settings: LearningSettings;
  carryover: PlanItem[];
}

export function validateCurriculum(concepts: Concept[]) {
  const ids = new Set(concepts.map((c) => c.id));
  if (ids.size !== concepts.length) throw new Error('중복 개념 ID');
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const visit = (id: string) => {
    if (visiting.has(id)) throw new Error('선수 개념 순환');
    if (visited.has(id)) return;
    const concept = concepts.find((c) => c.id === id);
    if (!concept) throw new Error(`알 수 없는 개념: ${id}`);
    visiting.add(id);
    concept.prerequisites.forEach(visit);
    visiting.delete(id);
    visited.add(id);
  };
  concepts.forEach((c) => visit(c.id));
}

export function validateSettings(value: LearningSettings, concepts: Concept[]) {
  if (
    !value ||
    !Number.isInteger(value.targetDifficulty) ||
    value.targetDifficulty < 1 ||
    value.targetDifficulty > 30 ||
    !Array.isArray(value.completedConcepts)
  )
    throw new Error('학습 설정 형식 오류');
  const focus = concepts.find((c) => c.id === value.focus);
  if (!focus || value.completedConcepts.some((id) => !concepts.some((c) => c.id === id)))
    throw new Error('알 수 없는 개념');
  const completed = new Set(value.completedConcepts);
  for (const concept of concepts.filter((c) => completed.has(c.id) || c.id === focus.id)) {
    if (concept.prerequisites.some((id) => !completed.has(id)))
      throw new Error(`${concept.name}의 선수 개념을 먼저 학습 완료로 표시하세요.`);
  }
  return { ...value, completedConcepts: [...completed] };
}

export function selectDailyItems(snapshot: Snapshot, curriculum: Concept[], existing: PlanItem[] = []): PlanItem[] {
  const settings = validateSettings(snapshot.settings, curriculum);
  const focus = curriculum.find((c) => c.id === settings.focus)!;
  const available = new Set([...settings.completedConcepts, settings.focus]);
  const used = new Set(existing.map((i) => i.problemId));
  const selected: PlanItem[] = [];
  const valid = snapshot.problems.filter((p) => {
    if (
      p.solved ||
      p.metadata.isSolvable === false ||
      used.has(p.problemId) ||
      !p.difficulty ||
      p.difficulty > settings.targetDifficulty + 2
    )
      return false;
    const tags = p.metadata.tags?.map((t) => t.key) || [];
    // Unknown tags do not establish prerequisites. Known advanced concepts do.
    return !curriculum.some(
      (c) => c.tags.some((t) => tags.includes(t)) && c.prerequisites.some((id) => !available.has(id)),
    );
  });
  const add = (p: Candidate, category: string, reason: string) => {
    if (used.has(p.problemId) || selected.length + existing.length >= 10) return;
    used.add(p.problemId);
    selected.push({ problemId: p.problemId, category, reason });
  };
  for (const item of snapshot.carryover) {
    const candidate = snapshot.problems.find(
      (p) => p.problemId === item.problemId && !p.solved && p.metadata.isSolvable !== false,
    );
    if (candidate) add(candidate, 'carryover', '이전 계획의 미완료 문제 이월');
  }
  const sorted = [...valid].sort(
    (a, b) =>
      Math.abs(a.difficulty! - settings.targetDifficulty) - Math.abs(b.difficulty! - settings.targetDifficulty) ||
      a.problemId - b.problemId,
  );
  const groups = [
    {
      category: 'foundation',
      count: 2,
      reason: '기본기 유지',
      match: (p: Candidate) => p.difficulty! < settings.targetDifficulty,
    },
    {
      category: 'current',
      count: 3,
      reason: `${focus.name} 학습`,
      match: (p: Candidate) => focus.tags.some((t) => p.metadata.tags?.some((tag) => tag.key === t)),
    },
    {
      category: 'practice',
      count: 3,
      reason: '현재 범위 추가 연습 · 취약 개념 평가는 다음 단계',
      match: (p: Candidate) => p.difficulty! <= settings.targetDifficulty,
    },
    {
      category: 'challenge',
      count: 2,
      reason: '상위 난이도 도전',
      match: (p: Candidate) => p.difficulty! > settings.targetDifficulty,
    },
  ];
  for (const group of groups) {
    let count = 0;
    for (const p of sorted)
      if (!used.has(p.problemId) && group.match(p) && count < group.count) {
        add(p, group.category, group.reason);
        count++;
      }
  }
  sorted.forEach((p) => add(p, 'practice', '후보 부족으로 학습 범위 안에서 보충'));
  return selected;
}

export function learningDate(date = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export class DailyPlanner {
  constructor(
    private store: (action: string, data?: unknown) => Promise<unknown>,
    private curriculum: Concept[],
    private refresh: (query: string) => Promise<unknown>,
  ) {
    validateCurriculum(curriculum);
  }

  async generate(date = learningDate()): Promise<DailyPlan> {
    const existing = (await this.store('plan-get', { date })) as DailyPlan;
    if (existing.items.length >= 10) return existing;
    let snapshot = (await this.store('snapshot', { date })) as Snapshot;
    let items = selectDailyItems(snapshot, this.curriculum, existing.items);
    if (items.length + existing.items.length < 10) {
      const level = snapshot.settings.targetDifficulty;
      const focus = this.curriculum.find((c) => c.id === snapshot.settings.focus)!;
      // All external calls are bounded; a failed refresh never erases a saved plan.
      const queries = [
        `*1..${Math.max(1, level - 1)} solvablein:boj`,
        `*${Math.max(1, level - 2)}..${Math.min(30, level + 2)} ${focus.tags[0] ? `#${focus.tags[0]} ` : ''}solvablein:boj`,
        `*${level}..${Math.min(30, level + 2)} solvablein:boj`,
      ];
      for (const query of queries) {
        try {
          await this.refresh(query);
        } catch {
          /* Local candidates remain usable offline. */
        }
      }
      snapshot = (await this.store('snapshot', { date })) as Snapshot;
      items = selectDailyItems(snapshot, this.curriculum, existing.items);
    }
    if (items.length === 0 && existing.items.length === 0)
      throw new Error('추천할 미풀이 문제가 없습니다. solved.ac 연결 후 문제를 검색해 후보를 저장하세요.');
    return this.store('plan-append', { date, items }) as Promise<DailyPlan>;
  }
}
