import { useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  Library as LibraryIcon, CalendarCheck, ChartColumn, NotebookPen, Settings, Github, Sparkles,
  ArrowUpRight,
  BookOpen,
  Boxes,
  Braces,
  CalendarDays,
  Check,
  ChevronRight,
  Code2,
  FileClock,
  LayoutDashboard,
  LoaderCircle,
  Menu,
  Monitor,
  Route,
  SquareTerminal,
  Target,
  X,
} from "lucide-react";
import {
  api,
  categories,
  loadWorkspace,
  message,
  outcome,
  prettyDate,
  verdicts,
  type Concept,
  type Entry,
  type Question,
  type Task,
  type Workspace,
} from "./api";
import Solver from "./Solver";
import {Library,Roadmap,InsightsPage,SettingsPage,ArchivePage} from "./Study";
import {PracticePage,ExercisePage} from "./Practice";

const items = [
  { id: "today", text: "오늘의 학습", icon: LayoutDashboard },
  { id:"library",text:"문제 탐색", icon:LibraryIcon},
  { id: "concepts", text: "학습 로드맵", icon: Route },
  {id:"practice",text:"맞춤 학습",icon:Sparkles},
  {id:"reviews",text:"복습 관리",icon:CalendarCheck},
  {id:"notes",text:"오답 노트",icon:NotebookPen},
  {id:"analytics",text:"학습 분석",icon:ChartColumn},
  { id: "history", text: "풀이 기록", icon: FileClock },
  {id:"archive",text:"GitHub 저장",icon:Github},{id:"settings",text:"설정",icon:Settings},
];
const forms = [SquareTerminal, Braces, Code2];
function go(route: string) {
  window.location.hash = route;
}
function getRoute() {
  return window.location.hash.slice(1) || "today";
}
function KeyArt() {
  return (
    <div className="key-art" aria-hidden="true">
      <div className="art-grid" />
      <div className="key-bed">
        {["{", "[", "↗", "⌘", "</>", "}", ":", "↵", "]"].map((s, i) => (
          <div key={i} className={"key key-" + i}>
            <span>{s}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function TaskList({ tasks, concepts }: { tasks: Task[]; concepts: Concept[] }) {
  return (
    <div className="panel task-panel">
      {tasks.map((t) => (
        <button
          key={t.id}
          className="task-row"
          onClick={() => go("task/" + t.id)}
        >
          <span
            className={"task-mark " + (t.status === "accepted" ? "done" : "")}
          >
            {t.status === "accepted" ? (
              <Check size={18} />
            ) : (
              String(t.slot).padStart(2, "0")
            )}
          </span>
          <span className="grow">
            <strong>{t.title}</strong>
            <small>
              #{t.problem_id} ·{" "}
              {concepts.find((c) => c.id === t.concept)?.title} · {t.reason}
            </small>
          </span>
          <span className={"tag " + t.category}>{categories[t.category]}</span>
          <ChevronRight size={15} />
        </button>
      ))}
    </div>
  );
}

function Home({ s }: { s: Workspace }) {
  const ready = s.questions.every((q) => q.outcome),
    done = s.tasks.filter((t) => t.status === "accepted").length;
  const next = s.tasks.find((t) => t.status !== "accepted");
  const start = () =>
    go(
      ready
        ? next
          ? "task/" + next.id
          : s.tasks.length
            ? "history"
            : "concepts"
        : "diagnostic",
    );
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>
            오늘의 학습<span className="heading-dot">.</span>
          </h1>
          <p>
            {ready
              ? "오늘 배정된 문제와 학습 진행 상황을 확인하세요."
              : "나의 현재 수준을 확인하고 첫 학습을 시작하세요."}
          </p>
        </div>
      </div>
      <section className="hero">
        <div className="hero-text">
          <span className="hero-kicker">
            <span className="tiny-line" />
            {ready ? "맞춤 학습 계획" : "시작 진단"}
          </span>
          <h2>
            {ready
              ? next
                ? "오늘의 문제를 풀어볼까요?"
                : s.tasks.length
                  ? "오늘의 학습을 마쳤어요"
                  : "오늘 배정할 문제가 없어요"
              : "나의 시작점 찾기"}
          </h2>
          <p>
            {ready
              ? "진단과 풀이 기록을 바탕으로 선정한 백준 문제입니다."
              : "세 문항으로 실력을 확인하고\n오늘 풀 백준 문제를 추천받으세요."}
          </p>
          <button className="primary" onClick={start}>
            {ready
              ? next
                ? "문제 풀기"
                : s.tasks.length
                  ? "기록 보기"
                  : "개념 보기"
              : s.questions.some((q) => q.outcome)
                ? "진단 이어하기"
                : "진단 시작하기"}
            <ArrowRight size={16} />
          </button>
        </div>
        <KeyArt />
      </section>
      <div className="rank-strip"><Target size={19}/><div><strong>추천 기준 · {s.target_rank}</strong><span>{s.adjustment}{s.plan_rank && s.plan_rank!==s.target_rank?' 오늘의 목록은 '+s.plan_rank+' 기준으로 유지합니다.':''}</span></div><a href="#library">더 풀기 →</a></div>
      <div className="dashboard-grid">
        <section>
          <div className="section-title">
            <h2>{ready ? "오늘의 문제" : "진단 구성"}</h2>
            <span>{ready ? s.tasks.length + "문제" : "3문항"}</span>
          </div>
          {ready ? (
            <>
              {s.tasks.length < s.goal && (
                <p className="notice">
                  현재 가능한 {s.tasks.length}문제를 배정했습니다.
                </p>
              )}
              <TaskList tasks={s.tasks} concepts={s.concepts} />
            </>
          ) : (
            <div className="panel">
              {s.questions.map((q, i) => {
                const Icon = forms[i];
                return (
                  <div className="diagnostic-row" key={q.id}>
                    <div className={"icon-tile tone" + i}>
                      <Icon size={21} />
                    </div>
                    <div className="grow">
                      <small>{q.kind}</small>
                      <strong>{q.title}</strong>
                    </div>
                    <span className="row-num">
                      {q.outcome ? outcome[q.outcome] : "0" + q.id}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
        <aside>
          <div className="section-title">
            <h2>학습 요약</h2>
          </div>
          <div className="panel summary">
            <div className="card-label">
              <Target size={17} />
              오늘의 목표
            </div>
            <div className="goal-count">
              {done}
              <span> / {s.goal}문제</span>
            </div>
            <div className="goal-track">
              <i style={{ width: (done / s.goal) * 100 + "%" }} />
            </div>
            <div className="summary-line">
              <span>진단 진행</span>
              <b>{s.questions.filter((q) => q.outcome).length} / 3문항</b>
            </div>
            <div className="summary-line">
              <span>기록한 풀이</span>
              <b>{s.history.length}건</b>
            </div>
          </div>
          <button className="concept-link" onClick={() => go("concepts")}>
            <BookOpen size={17} />
            <span>개념별 학습 가이드</span>
            <ArrowUpRight size={16} />
          </button>
        </aside>
      </div>
    </>
  );
}

function Diagnostic({
  s,
  refresh,
}: {
  s: Workspace;
  refresh: () => Promise<void>;
}) {
  const q = s.questions.find((q) => !q.outcome);
  if (!q)
    return (
      <>
        <h1>진단 결과</h1>
        <div className="panel result-list">
          {s.questions.map((q) => (
            <div className="summary-line" key={q.id}>
              <b>{q.title}</b>
              <span>{outcome[q.outcome!]}</span>
            </div>
          ))}
        </div>
        <button className="primary" onClick={() => go("today")}>
          오늘의 문제 보기 <ArrowRight size={16} />
        </button>
      </>
    );
  return <QuestionForm key={q.id} q={q} refresh={refresh} />;
}
function QuestionForm({
  q,
  refresh,
}: {
  q: Question;
  refresh: () => Promise<void>;
}) {
  const key = "codepath-quiz-" + q.id;
  const [reply, setReply] = useState(
      () => localStorage.getItem(key) ?? (q.id === 2 ? q.starter : ""),
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(skip: boolean) {
    setBusy(true);
    setError("");
    try {
      await api("/diagnostics/" + q.id, "POST", {
        answer: skip ? "" : reply,
        skip,
      });
      localStorage.removeItem(key);
      await refresh();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>
            시작 진단<span className="heading-dot">.</span>
          </h1>
          <p>
            혼자 풀 수 있는 만큼 답해 주세요. 어려운 문항은 건너뛸 수 있어요.
          </p>
        </div>
      </div>
      <div className="panel quiz">
        <div className="quiz-progress">
          {[1, 2, 3].map((i) => (
            <i key={i} className={i <= q.id ? "filled" : ""} />
          ))}
        </div>
        <span className="context-label">
          문항 0{q.id} / 03 · {q.kind}
        </span>
        <h2>{q.title}</h2>
        <p>{q.prompt}</p>
        {q.id === 1 && <pre className="code-sample">{q.starter}</pre>}
        {q.example && <pre className="example">{q.example}</pre>}
        <label className="field">
          {q.id === 1 ? "예상 출력" : "Python 코드"}
          <textarea
            aria-label={q.id === 1 ? "예상 출력" : "Python 코드"}
            spellCheck={false}
            rows={q.id === 1 ? 2 : 7}
            value={reply}
            onChange={(e) => {
              setReply(e.target.value);
              localStorage.setItem(key, e.target.value);
            }}
            placeholder={
              q.id === 1 ? "출력될 값을 입력하세요" : "여기에 코드를 작성하세요"
            }
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button
            className="primary"
            disabled={busy || !reply.trim()}
            onClick={() => submit(false)}
          >
            {busy ? "확인 중…" : "답안 제출"}
            <ArrowRight size={15} />
          </button>
          <button
            className="quiet"
            disabled={busy}
            onClick={() => submit(true)}
          >
            건너뛰기
          </button>
        </div>
      </div>
    </>
  );
}

function History({ s }: { s: Workspace }) {
  const [item, select] = useState<{ entry: Entry; code: string } | null>(null),
    [error, setError] = useState("");
  async function show(entry: Entry) {
    try {
      const d = await api<{ code: string }>("/submissions/" + entry.id);
      select({ entry, code: d.code });
      setError("");
    } catch (e) {
      setError(message(e));
    }
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>
            풀이 기록<span className="heading-dot">.</span>
          </h1>
          <p>백준 판정을 기록한 시점의 코드를 다시 볼 수 있어요.</p>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {s.history.length ? (
        <div className="panel">
          {s.history.map((e) => (
            <button key={e.id} className="task-row" onClick={() => show(e)}>
              <span className="icon-tile tone0">
                <FileClock size={18} />
              </span>
              <span className="grow">
                <strong>{e.title}</strong>
                <small>
                  #{e.problem_id} ·{" "}
                  {new Date(e.created).toLocaleString("ko-KR")} ·{" "}
                  {e.helped ? "도움 참고" : "독립 풀이"}
                </small>
              </span>
              <span className="tag">{verdicts[e.result]}</span>
              <ChevronRight size={16} />
            </button>
          ))}
        </div>
      ) : (
        <div className="panel empty">
          <FileClock size={30} />
          <h2>아직 기록한 풀이가 없어요</h2>
          <p>문제 풀이 화면에서 백준 결과를 기록하면 여기에 모입니다.</p>
          <button className="primary" onClick={() => go("today")}>
            오늘의 학습 <ArrowRight size={16} />
          </button>
        </div>
      )}
      {item && (
        <div className="panel lesson snapshot">
          <button
            className="quiet right"
            onClick={() => select(null)}
            aria-label="기록 닫기"
          >
            <X size={17} />
          </button>
          <h2>{item.entry.title}</h2>
          <small>
            {item.entry.source} · 버전 {item.entry.revision}
          </small>
          <pre className="code-sample">{item.code}</pre>
        </div>
      )}
    </>
  );
}

export default function App() {
  const [s, setState] = useState<Workspace | null>(null),
    [route, setRoute] = useState(getRoute),
    [open, setOpen] = useState(false),
    [err, setErr] = useState("");
  const refresh = useCallback(async () => {
    const data = await loadWorkspace();
    setState(data);
    setErr("");
  }, []);
  useEffect(() => {
    const change = () => {
      setRoute(getRoute());
      setOpen(false);
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, [refresh]);
  useEffect(() => {
    if (route === "today" || !s) refresh().catch((e) => setErr(message(e)));
  }, [route, refresh]);
  useEffect(() => {
    const timer = setInterval(() => {
      if (
        s &&
        new Date().toLocaleDateString("sv-SE", { timeZone: s.timezone }) !==
          s.day
      )
        refresh().catch((e) => setErr(message(e)));
    }, 30000);
    return () => clearInterval(timer);
  }, [s, refresh]);
  const task = route.match(/^task\/(\d+)$/),
    tab = items.find((t) => t.id === route.split("/")[0]),
    title = route.startsWith("exercise/")?"보충 문제":task ? "문제 풀이" : (tab?.text ?? "시작 진단");
  return (
    <div className="app-shell">
      {open && (
        <button
          aria-label="메뉴 닫기"
          className="scrim"
          onClick={() => setOpen(false)}
        />
      )}
      <aside className={"sidebar " + (open ? "visible" : "")}>
        <a href="#today" className="brand">
          <span className="brand-icon">
            <Code2 size={23} strokeWidth={2.7} />
          </span>
          CodePath
        </a>
        <div className="nav-label">학습 공간</div>
        <nav>
          {items.map(({ id, text, icon: Icon }) => (
            <a
              key={id}
              href={"#" + id}
              aria-current={id === (tab?.id ?? "today") ? "page" : undefined}
              className={id === (tab?.id ?? "today") ? "active" : ""}
            >
              <Icon size={18} />
              {text}
            </a>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="avatar">
            <Monitor size={19} />
          </div>
          <div>
            <strong>개인 워크스페이스</strong>
            <small>
              <i /> 로컬 환경
            </small>
          </div>
        </div>
      </aside>
      <main>
        <header className="topbar">
          <button
            className="menu-button"
            aria-label="메뉴 열기"
            onClick={() => setOpen(true)}
          >
            <Menu size={21} />
          </button>
          <span className="crumb">
            <Boxes size={15} />
            워크스페이스 <ChevronRight size={13} /> <b>{title}</b>
          </span>
          <span className="date">
            <CalendarDays size={15} />
            {s ? prettyDate(s.day) : "학습 일정"}
          </span>
        </header>
        <div className="content">
          {err && (
            <div className="error" role="alert">
              {err}{" "}
              <button
                onClick={() => refresh().catch((e) => setErr(message(e)))}
              >
                다시 연결
              </button>
            </div>
          )}
          {!s ? (
            !err && (
              <div className="loading">
                <LoaderCircle />
                학습 기록을 불러오는 중
              </div>
            )
          ) : task ? (
            <Solver
              key={task[1]}
              id={Number(task[1])}
              concepts={s.concepts}
              refresh={refresh}
            />
          ) : route.split("/")[0]==="library" ? (<Library key={route} s={s} initial={route.split("/")[1]}/>) : route==="practice" ? (<PracticePage s={s} refresh={refresh}/>) : /^exercise\/\d+$/.test(route) ? (<ExercisePage key={route} id={Number(route.split("/")[1])} refresh={refresh}/>) : route==="settings" ? (<SettingsPage refresh={refresh}/>) : route==="archive" ? (<ArchivePage/>) : (route==="reviews"||route==="notes"||route==="analytics") ? (<InsightsPage key={route} s={s} mode={route}/>) : route === "diagnostic" ? (
            <Diagnostic s={s} refresh={refresh} />
          ) : route === "history" ? (
            <History s={s} />
          ) : route === "concepts" ? (
            <Roadmap s={s} refresh={refresh} />
          ) : (
            <Home s={s} />
          )}
        </div>
      </main>
    </div>
  );
}
