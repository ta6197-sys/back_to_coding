import { useEffect, useState } from 'react';
import { useModifyWebview } from '@/renderer/hooks/useModifyWebview';

interface Status {
  profile: { boj_handle: string; github_repository: string; goal: string };
  problemCount: number;
  importedProblemCount: number;
  attemptCount: number;
  apiConfigured?: boolean;
}
interface Problem {
  problemId: number;
  titleKo: string;
  level?: number;
  cached?: boolean;
}

export function LearningSetup({ embedded = false }: { embedded?: boolean }) {
  const [open, setOpen] = useState(embedded);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('프로필을 저장하고 기존 풀이 이력을 가져오세요.');
  const [handle, setHandle] = useState('');
  const [repository, setRepository] = useState('ta6197-sys/BaekjoonHub');
  const [query, setQuery] = useState('');
  const [clientId, setClientId] = useState('');
  const [secret, setSecret] = useState('');
  const [status, setStatus] = useState<Status | null>(null);
  const [problems, setProblems] = useState<Problem[]>([]);
  useEffect(() => {
    if (!embedded) return undefined;
    let active = true;
    setBusy(true);
    window.electron.learning
      .request('status')
      .then((value) => {
        if (!active) return;
        const current = value as Status;
        setStatus(current);
        setHandle(current.profile.boj_handle);
        setRepository(current.profile.github_repository || 'ta6197-sys/BaekjoonHub');
      })
      .catch((error) => {
        if (active) setMessage(String(error));
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [embedded]);
  const { gotoUrl } = useModifyWebview();
  const run = async (action: string, data?: Record<string, unknown>) => {
    setBusy(true);
    setMessage('처리 중…');
    try {
      const result = await window.electron.learning.request(action, data);
      if (action === 'search' || action === 'search-cache') setProblems(result as Problem[]);
      const current = (await window.electron.learning.request('status')) as Status;
      setStatus(current);
      if (action === 'status') {
        setHandle(current.profile.boj_handle);
        setRepository(current.profile.github_repository || 'ta6197-sys/BaekjoonHub');
      }
      if (action === 'configure-api') {
        setSecret('');
        setClientId('');
      }
      setMessage(
        action === 'python-check'
          ? 'Python 입출력 테스트 통과: 1 + 2 = 3'
          : action === 'import'
            ? `이력 가져오기 완료 · 해결 문제 ${current.importedProblemCount}개. 풀이 시간이 없는 이력은 숙련도 점수로 환산하지 않습니다.`
            : '완료했습니다.',
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  const openProblem = (id: number) => {
    if (!Number.isSafeInteger(id) || id < 1) {
      setMessage('올바른 백준 문제 번호를 입력하세요.');
      return;
    }
    if (!gotoUrl(`https://www.acmicpc.net/problem/${id}`)) {
      setMessage('문제 화면을 준비 중입니다. 잠시 후 다시 열어주세요.');
      return;
    }
    setOpen(false);
  };
  return (
    <>
      {!embedded && (
        <button
          type="button"
          onClick={() => {
            setOpen(true);
            void run('status');
          }}
          style={{ position: 'fixed', right: 18, bottom: 35, zIndex: 9999, padding: 10 }}
        >
          My Coding Lab · 학습 설정
        </button>
      )}
      {open && (
        <section
          role={embedded ? undefined : 'dialog'}
          aria-modal={embedded ? undefined : true}
          aria-label="학습 환경 설정"
          style={
            embedded
              ? { padding: 8 }
              : {
                  position: 'fixed',
                  inset: '6% 8%',
                  zIndex: 10000,
                  background: '#152033',
                  color: '#eef4ff',
                  padding: 28,
                  overflow: 'auto',
                  border: '1px solid #4c6387',
                  borderRadius: 16,
                }
          }
        >
          {!embedded && (
            <button type="button" onClick={() => setOpen(false)} style={{ float: 'right' }}>
              닫기
            </button>
          )}
          <h1>My Coding Lab</h1>
          <p>로컬 Python 학습 환경</p>
          {status && (
            <p>
              캐시 {status.problemCount}문제 · 가져온 해결 이력 {status.importedProblemCount}문제 · 풀이 기록{' '}
              {status.attemptCount}개
            </p>
          )}
          <fieldset disabled={busy} style={{ display: 'grid', gap: 12, marginBottom: 20 }}>
            <legend>1. 학습 프로필</legend>
            <label>
              백준 ID <input value={handle} onChange={(e) => setHandle(e.target.value)} />
            </label>
            <label>
              풀이 저장소 <input value={repository} onChange={(e) => setRepository(e.target.value)} />
            </label>
            <button
              type="button"
              onClick={() =>
                void run('initialize', {
                  bojHandle: handle,
                  githubRepository: repository,
                  goal: 'Python 기초부터 학습',
                })
              }
            >
              프로필 저장
            </button>
            <button type="button" onClick={() => void run('import')}>
              GitHub 풀이 이력 가져오기
            </button>
            <button type="button" onClick={() => void run('python-check')}>
              Python 실행 확인
            </button>
          </fieldset>
          <fieldset disabled={busy} style={{ display: 'grid', gap: 12, marginBottom: 20 }}>
            <legend>2. solved.ac 연결 {status?.apiConfigured ? '· 설정됨' : '· 설정 필요'}</legend>
            <p>본인의 solved.ac 개발자 앱 ID와 Secret을 입력하세요. Secret은 운영체제 보안 저장소로 암호화합니다.</p>
            <label>
              앱 ID <input value={clientId} onChange={(e) => setClientId(e.target.value)} autoComplete="off" />
            </label>
            <label>
              앱 Secret{' '}
              <input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" />
            </label>
            <button type="button" onClick={() => void run('configure-api', { clientId, clientSecret: secret })}>
              연결 정보 저장
            </button>
          </fieldset>
          <fieldset disabled={busy} style={{ display: 'grid', gap: 12 }}>
            <legend>3. 문제 선택</legend>
            <label>
              문제 번호 또는 검색어 <input value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <button type="button" onClick={() => void run('search', { query })}>
              solved.ac 검색
            </button>
            <button type="button" onClick={() => void run('search-cache', { query })}>
              저장된 문제 검색 · 오프라인
            </button>
            <button type="button" onClick={() => openProblem(Number(query))}>
              번호로 백준 문제 바로 열기
            </button>
            <ul>
              {problems.map((problem) => (
                <li key={problem.problemId} style={{ marginBottom: 10 }}>
                  <button type="button" onClick={() => openProblem(problem.problemId)}>
                    {problem.problemId} · {problem.titleKo}
                    {problem.cached ? ' · 캐시' : ''}
                  </button>
                </li>
              ))}
            </ul>
          </fieldset>
          <p role="status">{message}</p>
          <p>
            문제를 열면 기존 에디터와 테스트 케이스를 사용합니다. 공식 제출은 백준에서 직접 진행하며 로컬 테스트 통과와
            구분합니다.
          </p>
        </section>
      )}
    </>
  );
}
