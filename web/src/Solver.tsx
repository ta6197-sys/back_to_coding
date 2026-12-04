import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Check,
  FileCode2,
  LockKeyhole,
  Play,
  Save,
  Terminal,
} from "lucide-react";
import {
  api,
  ApiError,
  message,
  verdicts,
  type Concept,
  type Detail,
  type Run,
} from "./api";
import {Tutor} from "./Practice";
const PythonEditor = lazy(() => import("./PythonEditor"));
const runLabels: Record<string, string> = {
  ok: "실행 완료",
  error: "실행 오류",
  timeout: "시간 초과",
  output_limit: "출력 한도 초과",
};

export default function Solver({
  id,
  concepts,
  refresh,
}: {
  id: number;
  concepts: Concept[];
  refresh: () => Promise<void>;
}) {
  const [detail, setDetail] = useState<Detail | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    api<Detail>("/tasks/" + id + "/open", "POST")
      .then((d) => {
        if (active) setDetail(d);
      })
      .catch((e) => {
        if (active) setError(message(e));
      });
    return () => {
      active = false;
    };
  }, [id]);
  if (!detail)
    return (
      <div className={error ? "error" : "loading"}>
        {error || "풀이 불러오는 중…"} <a href="#today">오늘의 학습</a>
      </div>
    );
  return (
    <Editor
      initial={detail}
      concept={concepts.find((c) => c.id === detail.concept)!}
      refresh={refresh}
    />
  );
}
interface Buffer {
  code: string;
  stdin: string;
}
function recover(key: string): { buffer: Buffer; revision: number } | null {
  try {
    const copy = JSON.parse(sessionStorage.getItem(key) || "null");
    return copy &&
      typeof copy.buffer?.code === "string" &&
      typeof copy.buffer?.stdin === "string" &&
      Number.isInteger(copy.revision)
      ? copy
      : null;
  } catch {
    return null;
  }
}
function Editor({
  initial,
  concept,
  refresh,
}: {
  initial: Detail;
  concept: Concept;
  refresh: () => Promise<void>;
}) {
  useEffect(()=>{let last=Date.now();const touch=()=>{last=Date.now()};const tick=()=>{if(document.visibilityState==="visible" && Date.now()-last<90000)void api("/tasks/"+initial.id+"/activity","POST").catch(()=>{})};tick();const timer=setInterval(tick,20000);window.addEventListener("keydown",touch);window.addEventListener("pointerdown",touch);return()=>{clearInterval(timer);window.removeEventListener("keydown",touch);window.removeEventListener("pointerdown",touch)}},[initial.id])
  const base = "/tasks/" + initial.id,
    cache = "codepath-draft-" + initial.id;
  const [recovered] = useState(() => recover(cache));
  const [buffer, setBuffer] = useState<Buffer>(
    recovered?.buffer ?? { code: initial.code, stdin: initial.stdin },
  );
  const [conflict, setConflict] = useState(false);
  const [saveLabel, setLabel] = useState("저장됨"),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(""),
    [run, setRun] = useState<Run | null>(initial.run);
  const [fixed, setFixed] = useState<number | null>(
    () => Number(sessionStorage.getItem(cache + "-fixed")) || null,
  );
  const [result, setResult] = useState("accepted"),
    [helped, setHelped] = useState(false),
    [number, setNumber] = useState("");
  const [record, setRecord] = useState(initial.history[0]),
    [lesson, setLesson] = useState(false);
  const live = useRef(buffer),
    version = useRef(
      recovered &&
        (buffer.code !== initial.code || buffer.stdin !== initial.stdin)
        ? recovered.revision
        : initial.revision,
    ),
    saved = useRef<Buffer>({ code: initial.code, stdin: initial.stdin });
  const mounted = useRef(true),
    queue = useRef<Promise<unknown>>(Promise.resolve()),
    requestKey = useRef({ signature: "", key: "" });
  const sync = useCallback(
    (force = false): Promise<number> => {
      const snapshot = { ...live.current };
      const job = queue.current
        .catch(() => {})
        .then(async () => {
          if (
            (version.current || !force) &&
            saved.current.code === snapshot.code &&
            saved.current.stdin === snapshot.stdin
          )
            return version.current;
          let res: { revision: number };
          try {
            res = await api<{ revision: number }>(base + "/draft", "PUT", {
              revision: version.current,
              ...snapshot,
            });
          } catch (err) {
            if (
              err instanceof ApiError &&
              err.status === 409 &&
              mounted.current
            )
              setConflict(true);
            throw err;
          }
          version.current = res.revision;
          saved.current = snapshot;
          if (
            live.current.code === snapshot.code &&
            live.current.stdin === snapshot.stdin
          ) {
            sessionStorage.removeItem(cache);
            if (mounted.current) setLabel("저장됨");
          } else {
            sessionStorage.setItem(
              cache,
              JSON.stringify({
                buffer: live.current,
                revision: version.current,
              }),
            );
          }
          return res.revision;
        });
      queue.current = job;
      return job;
    },
    [base, cache],
  );
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void sync().catch(() => {});
    };
  }, [sync]);
  useEffect(() => {
    const timer = setTimeout(
      () =>
        void sync().catch((e) => {
          if (mounted.current) {
            setLabel("저장 실패");
            setError(message(e));
          }
        }),
      450,
    );
    return () => clearTimeout(timer);
  }, [buffer, sync]);
  function edit(change: Partial<Buffer>) {
    const b = { ...live.current, ...change };
    live.current = b;
    setBuffer(b);
    sessionStorage.setItem(
      cache,
      JSON.stringify({ buffer: b, revision: version.current }),
    );
    setLabel("저장 중…");
  }
  async function perform(action: string, fn: () => Promise<void>) {
    setBusy(action);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy("");
    }
  }
  async function execute() {
    await perform("run", async () => {
      const revision = await sync(true);
      setRun(await api<Run>(base + "/runs", "POST", { revision }));
    });
  }
  async function freeze() {
    await perform("freeze", async () => {
      const rev = await sync(true);
      setFixed(rev);
      sessionStorage.setItem(cache + "-fixed", String(rev));
    });
  }
  async function finish() {
    if (!fixed) return;
    await perform("record", async () => {
      const data = { revision: fixed, result, helped, submission_no: number },
        sig = JSON.stringify(data);
      if (requestKey.current.signature !== sig)
        requestKey.current = { signature: sig, key: crypto.randomUUID() };
      await api(base + "/verdicts", "POST", {
        ...data,
        request_id: requestKey.current.key,
      });
      const detail = await api<Detail>(base + "/open", "POST");
      setRecord(detail.history[0]);
      setFixed(null);
      sessionStorage.removeItem(cache + "-fixed");
      requestKey.current = { signature: "", key: "" };
      await refresh();
    });
  }
  return (
    <>
      <a className="back" href="#today">
        <ArrowLeft size={15} />
        오늘의 문제
      </a>
      <div className="editor-heading">
        <div>
          <small className="context-label">백준 #{initial.problem_id}</small>
          <h1>{initial.title}</h1>
          <p>{initial.reason}</p>
        </div>
        <a
          className="secondary"
          href={"https://acmicpc.net/problem/" + initial.problem_id}
          target="_blank"
          rel="noreferrer"
        >
          백준 원문
          <ArrowUpRight size={15} />
        </a>
      </div>
      <div className="solve-layout">
        <section>
          <div className="editor-window">
            <div className="filebar">
              <span>
                <FileCode2 size={16} />
                solution.py
              </span>
              <small>{saveLabel}</small>
            </div>
            <Suspense
              fallback={
                <div className="editor-load">Python 편집기 불러오는 중…</div>
              }
            >
              <PythonEditor
                value={buffer.code}
                onChange={(code) => edit({ code })}
              />
            </Suspense>
          </div>
          <div className="panel console">
            <div className="section-title">
              <h2>
                <Terminal size={18} />
                테스트 실행
              </h2>
              <span>Python · Docker</span>
            </div>
            <label className="field">
              사용자 입력
              <textarea
                aria-label="사용자 입력"
                rows={3}
                spellCheck={false}
                value={buffer.stdin}
                onChange={(e) => edit({ stdin: e.target.value })}
                placeholder="프로그램에 전달할 입력"
              />
            </label>
            <button
              className="primary"
              disabled={!!busy || !buffer.code.trim()}
              onClick={execute}
            >
              <Play size={15} />
              {busy === "run" ? "실행 중…" : "코드 실행"}
            </button>
            {run && (
              <div className="output" aria-live="polite">
                <b>
                  {runLabels[run.status]} · {run.elapsed_ms} ms · 버전{" "}
                  {run.revision}
                </b>
                <pre>{run.output || "(출력 없음)"}</pre>
              </div>
            )}
          </div>
        </section>
        <aside>
          <div className="panel solve-card">
            <div className="card-label">
              <BookOpen size={18} />
              관련 개념
            </div>
            <h3>{concept.title}</h3>
            <p>{concept.lesson}</p>
            <button className="text-link" onClick={() => setLesson(!lesson)}>
              {lesson ? "예제 접기" : "예제 코드 보기"}
            </button>
            {lesson && <pre className="code-sample">{concept.example}</pre>}
          </div>
          <div className="panel solve-card">
            <div className="card-label">
              <Check size={18} />
              백준 판정 기록
            </div>
            <p>제출할 코드를 고정하고, 백준에서 받은 결과를 기록하세요.</p>
            <button
              className="secondary"
              disabled={!!busy || !buffer.code.trim()}
              onClick={freeze}
            >
              <LockKeyhole size={14} />
              {fixed ? "현재 버전으로 다시 고정" : "제출 코드 고정"}
            </button>
            {fixed && (
              <div className="verdict-form">
                <small>고정된 코드 · 버전 {fixed}</small>
                <label className="field">
                  백준 판정
                  <select
                    value={result}
                    onChange={(e) => setResult(e.target.value)}
                  >
                    {Object.entries(verdicts).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  제출 번호 (선택)
                  <input
                    value={number}
                    onChange={(e) =>
                      setNumber(e.target.value.replace(/\D/g, "").slice(0, 18))
                    }
                    inputMode="numeric"
                  />
                </label>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={helped}
                    onChange={(e) => setHelped(e.target.checked)}
                  />
                  힌트 또는 정답을 참고했어요
                </label>
                <button className="primary" disabled={!!busy} onClick={finish}>
                  <Save size={14} />
                  판정 저장
                </button>
              </div>
            )}
            {record && (
              <p className="recorded" role="status">
                <Check size={14} />
                버전 {record.revision} · {verdicts[record.result]} 기록됨
              </p>
            )}
          </div>
          <Tutor concept={concept.id} task={initial.id} code={buffer.code}/>
        </aside>
      </div>
      {error && (
        <div className="error" role="alert">
          {error}{" "}
          {conflict && (
            <button
              className="text-link"
              onClick={() => {
                if (
                  window.confirm(
                    "이 탭의 초안을 버리고 최신 저장본을 여시겠어요?",
                  )
                ) {
                  sessionStorage.removeItem(cache);
                  window.location.reload();
                }
              }}
            >
              최신 저장본 열기
            </button>
          )}
        </div>
      )}
    </>
  );
}
