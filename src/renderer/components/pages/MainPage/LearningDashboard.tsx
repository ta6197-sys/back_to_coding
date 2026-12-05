import { useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useModifyWebview } from '@/renderer/hooks/useModifyWebview';
import { useModifyTour } from '@/renderer/hooks/useModifyTour';
import type { Concept, LearningSettings } from '@/core/daily-planner';
import { LearningSetup } from './LearningSetup';

interface Item {
  problemId: number;
  title: string;
  reason: string;
  difficulty: number;
  completed: boolean;
}
interface Attempt {
  id: number;
  problemId: string;
  title: string;
  language: string;
  local_result: string;
  official_verdict: string | null;
  submission_id: string | null;
  duration_ms: number;
  created_at: string;
  sync_status: string | null;
  sync_message: string | null;
}
interface Workspace {
  status: {
    profile: { boj_handle: string; github_repository: string };
    attemptCount: number;
    importedProblemCount: number;
  };
  plan: { date: string; items: Item[] };
  concepts: Concept[];
  settings: LearningSettings;
  attempts: Attempt[];
}
const panel: CSSProperties = { border: '1px solid #32465d', borderRadius: 12, padding: 20, background: '#172638' };
const button: CSSProperties = {
  padding: '9px 14px',
  borderRadius: 7,
  border: '1px solid #486681',
  background: '#233e55',
  color: '#f0f7ff',
  cursor: 'pointer',
};
const request = (action: string, data?: Record<string, unknown>) => window.electron.learning.request(action, data);

export function LearningDashboard() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState('오늘의 학습');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [settings, setSettings] = useState<LearningSettings | null>(null);
  const [selected, setSelected] = useState<{ id: number; code: string; case_results: string } | null>(null);
  const [submissionId, setSubmissionId] = useState('');
  const [verdict, setVerdict] = useState('AC');
  const { gotoUrl } = useModifyWebview();
  const { closeTourStep } = useModifyTour();
  const refresh = async () => {
    const value = (await request('workspace:get')) as Workspace;
    setWorkspace(value);
    setSettings(value.settings);
  };
  const run = async (action: string, data?: Record<string, unknown>) => {
    setBusy(true);
    setMessage('처리 중입니다…');
    try {
      const result = action === 'workspace:get' ? undefined : await request(action, data);
      if (action === 'attempt:get') {
        setSelected(result as typeof selected);
        setSubmissionId('');
      }
      await refresh();
      setMessage(
        action === 'github:sync' ? (result as { message: string }).message : '저장된 학습 상태를 갱신했습니다.',
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  const openProblem = (id: number) => {
    if (gotoUrl(`https://www.acmicpc.net/problem/${id}`)) setOpen(false);
    else setMessage('문제 화면 준비 중입니다. 잠시 후 다시 시도하세요.');
  };
  const toggleConcept = (id: string, checked: boolean) => {
    if (!settings || !workspace) return;
    const completed = new Set(settings.completedConcepts);
    if (checked) completed.add(id);
    else completed.delete(id);
    for (let i = 0; i < workspace.concepts.length; i++) {
      workspace.concepts.forEach((c) => {
        if (c.prerequisites.some((p) => !completed.has(p))) completed.delete(c.id);
      });
    }
    const focus = workspace.concepts.find((c) => c.id === settings.focus)!;
    setSettings({
      ...settings,
      completedConcepts: [...completed],
      focus: focus.prerequisites.every((p) => completed.has(p)) ? focus.id : 'io',
    });
  };
  const currentAttempt = workspace?.attempts.find((a) => a.id === selected?.id);
  const focus = workspace?.concepts.find((c) => c.id === workspace.settings.focus);
  const completed = workspace?.plan.items.filter((p) => p.completed).length || 0;
  return createPortal(
    <>
      <button
        type="button"
        style={{ ...button, position: 'fixed', right: 18, bottom: 35, zIndex: 9999 }}
        onClick={() => {
          closeTourStep();
          setOpen(true);
          void run('workspace:get');
        }}
      >
        My Coding Lab · 학습 홈
      </button>
      {open && (
        <section
          role="dialog"
          aria-modal="true"
          aria-label="My Coding Lab"
          data-learning-ready={workspace && !busy ? 'true' : 'false'}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setOpen(false);
          }}
          style={{
            position: 'fixed',
            inset: '4% 5%',
            zIndex: 10000,
            overflow: 'auto',
            borderRadius: 16,
            padding: 24,
            background: '#101c2c',
            color: '#eef5fc',
            border: '1px solid #506c88',
          }}
        >
          <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <div>
              <h1 style={{ margin: 0 }}>My Coding Lab</h1>
              <p style={{ color: '#abc3d8' }}>오늘의 풀이를 다음 학습으로 이어가는 나만의 코딩 실험실</p>
            </div>
            <button type="button" style={button} onClick={() => setOpen(false)}>
              문제 풀이로 돌아가기
            </button>
          </header>
          <nav aria-label="학습 메뉴" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '12px 0 20px' }}>
            {['오늘의 학습', '학습 트리', '풀이 기록', '설정'].map((name) => (
              <button
                type="button"
                key={name}
                style={{ ...button, background: tab === name ? '#146962' : '#233e55' }}
                onClick={() => {
                  setTab(name);
                  if (name !== '설정') void run('workspace:get');
                }}
                disabled={busy}
              >
                {name}
              </button>
            ))}
          </nav>
          <p role="status" style={{ color: '#bdd4e7' }}>
            {message}
          </p>
          {tab === '설정' ? (
            <LearningSetup embedded />
          ) : !workspace || !settings ? (
            <p>학습 데이터를 불러오는 중입니다.</p>
          ) : (
            <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0 }}>
              {tab === '오늘의 학습' && (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 12 }}>
                    <article style={panel}>
                      <p>오늘의 공식 정답</p>
                      <strong style={{ fontSize: 34 }}>{completed} / 10</strong>
                      <p>
                        {workspace.plan.date} · 추천 {workspace.plan.items.length}/10
                      </p>
                      <progress value={completed} max={10} style={{ width: '100%' }} />
                    </article>
                    <article style={panel}>
                      <p>현재 학습 개념</p>
                      <h2>{focus?.name}</h2>
                      <p>{focus?.description}</p>
                    </article>
                    <article style={panel}>
                      <p>누적 학습 기록</p>
                      <h2>{workspace.status.attemptCount}회 실행</h2>
                      <p>기존 GitHub 해결 이력 {workspace.status.importedProblemCount}문제</p>
                      <p>숙련도 점수는 3단계에서 제공됩니다.</p>
                    </article>
                  </div>
                  <div style={{ margin: '20px 0', display: 'flex', gap: 8 }}>
                    <button type="button" style={button} onClick={() => void run('daily-plan:generate')}>
                      {workspace.plan.items.length ? '부족한 문제 보충' : '오늘의 10문제 선정'}
                    </button>
                    <button type="button" style={button} onClick={() => void run('workspace:get')}>
                      상태 새로고침
                    </button>
                  </div>
                  {workspace.plan.items.length < 10 && (
                    <p>
                      미풀이 후보가 {10 - workspace.plan.items.length}개 더 필요합니다. solved.ac 연결 또는 문제
                      검색으로 후보를 확보한 뒤 보충하세요. 저장된 문제는 교체하지 않습니다.
                    </p>
                  )}
                  <p>로컬 테스트 통과는 공식 정답이 아닙니다. 백준 결과를 확인한 뒤 풀이 기록에서 판정을 입력하세요.</p>
                  <ol style={{ paddingLeft: 24 }}>
                    {workspace.plan.items.map((item) => (
                      <li
                        key={item.problemId}
                        data-plan-problem={item.problemId}
                        style={{ ...panel, marginBottom: 10 }}
                      >
                        <button type="button" style={button} onClick={() => openProblem(item.problemId)}>
                          {item.problemId} · {item.title}
                        </button>{' '}
                        <strong>{item.completed ? '공식 정답 확인됨' : '미완료'}</strong>
                        <p style={{ marginBottom: 0, color: '#bdd4e7' }}>
                          {item.reason} · 난이도 {item.difficulty ?? '미평가'}
                        </p>
                      </li>
                    ))}
                  </ol>
                </>
              )}
              {tab === '학습 트리' && (
                <>
                  <p>
                    선수 개념을 확인하고 이미 배운 내용을 표시하세요. 이 표시는 본인 확인이며 자동 숙련도 평가와
                    구분됩니다.
                  </p>
                  <label>
                    목표 난이도 (solved.ac 1~30){' '}
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={settings.targetDifficulty}
                      onChange={(e) => setSettings({ ...settings, targetDifficulty: Number(e.target.value) })}
                    />
                  </label>{' '}
                  <label>
                    현재 개념{' '}
                    <select
                      value={settings.focus}
                      onChange={(e) => setSettings({ ...settings, focus: e.target.value })}
                    >
                      {workspace.concepts.map((c) => (
                        <option
                          key={c.id}
                          value={c.id}
                          disabled={!c.prerequisites.every((p) => settings.completedConcepts.includes(p))}
                        >
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    style={{ ...button, margin: 12 }}
                    onClick={() => void run('curriculum:configure', { ...settings })}
                  >
                    학습 경로 저장
                  </button>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(230px,1fr))', gap: 12 }}>
                    {workspace.concepts.map((c) => {
                      const unlocked = c.prerequisites.every((p) => settings.completedConcepts.includes(p));
                      const checked = settings.completedConcepts.includes(c.id);
                      return (
                        <article
                          data-concept-id={c.id}
                          key={c.id}
                          style={{
                            ...panel,
                            opacity: unlocked ? 1 : 0.6,
                            borderColor: c.id === settings.focus ? '#43c5b6' : '#32465d',
                          }}
                        >
                          <h3>{c.name}</h3>
                          <p>{c.description}</p>
                          <p>
                            선수:{' '}
                            {c.prerequisites
                              .map((p) => workspace.concepts.find((item) => item.id === p)?.name)
                              .join(' → ') || '없음'}
                          </p>
                          <label>
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={!unlocked}
                              onChange={(e) => toggleConcept(c.id, e.target.checked)}
                            />{' '}
                            학습 완료 · 직접 설정
                          </label>
                          <p>
                            {checked
                              ? '학습 완료'
                              : c.id === settings.focus
                                ? '학습 중'
                                : unlocked
                                  ? '학습 가능'
                                  : '선수 개념 필요'}
                          </p>
                        </article>
                      );
                    })}
                  </div>
                </>
              )}
              {tab === '풀이 기록' && (
                <>
                  <p>
                    실패한 코드도 실행마다 보존합니다. 공식 판정은 사용자가 백준 제출 결과를 확인한 기록입니다. GitHub
                    전송은 정답 확인 후 버튼을 눌렀을 때만 수행합니다.
                  </p>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(280px,1fr))', gap: 16 }}>
                    <div>
                      {workspace.attempts.length === 0 && <p>문제를 실행하면 이곳에 풀이가 기록됩니다.</p>}
                      {workspace.attempts.map((a) => (
                        <article key={a.id} style={{ ...panel, marginBottom: 10 }}>
                          <button
                            type="button"
                            style={button}
                            data-attempt-id={a.id}
                            onClick={() => void run('attempt:get', { attemptId: a.id })}
                          >
                            #{a.id} · {a.problemId} {a.title}
                          </button>
                          <p>
                            로컬: {a.local_result} · 공식: {a.official_verdict || '미확인'}
                          </p>
                          <small>
                            {a.language} · 실행 {a.duration_ms}ms · {a.created_at} UTC
                          </small>
                          {a.sync_status && (
                            <p>
                              GitHub: {a.sync_status} · {a.sync_message}
                            </p>
                          )}
                        </article>
                      ))}
                    </div>
                    <div>
                      {selected && currentAttempt && (
                        <article style={panel}>
                          <h3>#{selected.id} 코드 스냅샷</h3>
                          <pre
                            data-code-snapshot="true"
                            style={{
                              whiteSpace: 'pre-wrap',
                              overflowWrap: 'anywhere',
                              maxHeight: 350,
                              overflow: 'auto',
                            }}
                          >
                            {selected.code}
                          </pre>
                          <details>
                            <summary>테스트 실행 결과</summary>
                            <pre style={{ whiteSpace: 'pre-wrap' }}>{selected.case_results}</pre>
                          </details>
                          {!currentAttempt.official_verdict ? (
                            <>
                              <p>백준 공식 제출 결과를 직접 확인한 후 입력하세요.</p>
                              <label>
                                제출 번호{' '}
                                <input
                                  inputMode="numeric"
                                  value={submissionId}
                                  onChange={(e) => setSubmissionId(e.target.value)}
                                />
                              </label>
                              <label>
                                판정{' '}
                                <select value={verdict} onChange={(e) => setVerdict(e.target.value)}>
                                  {['AC', 'WA', 'TLE', 'MLE', 'RE', 'CE'].map((v) => (
                                    <option key={v}>{v}</option>
                                  ))}
                                </select>
                              </label>
                              <button
                                type="button"
                                style={{ ...button, marginTop: 12 }}
                                onClick={() =>
                                  void run('attempt:confirm-verdict', { attemptId: selected.id, verdict, submissionId })
                                }
                              >
                                확인한 공식 판정 저장
                              </button>
                            </>
                          ) : (
                            <p>
                              공식 판정: {currentAttempt.official_verdict} · 제출 #{currentAttempt.submission_id} ·
                              사용자 확인
                            </p>
                          )}
                          {currentAttempt.official_verdict === 'AC' && (
                            <button
                              type="button"
                              style={button}
                              onClick={() => void run('github:sync', { attemptId: selected.id })}
                            >
                              정답 코드 GitHub 동기화
                            </button>
                          )}
                        </article>
                      )}
                    </div>
                  </div>
                </>
              )}
            </fieldset>
          )}
        </section>
      )}
    </>,
    document.body,
  );
}
