import {useEffect,useState,type FormEvent} from "react"
import {ArrowRight,BookOpen,Check,ChevronLeft,ChevronRight,ExternalLink,Filter,RefreshCw,Search,Target,Library as LibraryIcon,Sparkles} from "lucide-react"
import {api,message,verdicts,type Concept,type Workspace} from "./api"

export function rank(n:number){return n?(['Bronze','Silver','Gold','Platinum','Diamond','Ruby'][Math.floor((n-1)/5)]+' '+['V','IV','III','II','I'][(n-1)%5]):'미확인'}
type Problem={id:number;title:string;rank:string;tier:number;tags:string[];concept:string;concepts:string[];solved:boolean}
type LibraryResult={page:number;total:number;size:number;items:Problem[]}
type Preferences={start:number;ceiling:number;goal:number;model:string;github:boolean}
type Settings={preferences:Preferences;total:number;distribution:Record<string,number>;workbook:{updated?:string;count?:number;revision?:string}}
type Notes={id:number;title:string;body:string;created:string;task_id:number|null}
type Insights={rank:string;reason:string;today_rank:string|null;level:number;errors:{label:string;concept:string;count:number}[];examples:{label:string;title:string;task:number;output:string;created:string;revision:number}[];trend:[string,[number,number,number]][];seconds:number;runs:number;reviews:{due:string;overdue:boolean;id:number;title:string;concept:string;rank:string}[];notes:Notes[]}
function name(cs:Concept[],key:string){return cs.find(c=>c.id===key)?.title??key}
export function go(to:string){window.location.hash=to}
function useData<T>(path:string,token=0){
 const [data,set]=useState<T|null>(null),[error,err]=useState('')
 useEffect(()=>{let active=true; set(null);err('');api<T>(path).then(d=>{if(active)set(d)}).catch(e=>{if(active)err(message(e))});return()=>{active=false}},[path,token])
 return {data,error}
}
export function Heading({title,sub}:{title:string;sub:string}){return <div className="page-heading"><h1>{title}<span className="heading-dot">.</span></h1><p>{sub}</p></div>}
function Status({error,busy}:{error?:string;busy?:boolean}){return error?<p className="error" role="alert">{error}</p>:busy?<p className="notice" role="status">불러오는 중…</p>:null}
function SkillSelect({cs,value,change,all=false}:{cs:Concept[];value:string;change:(v:string)=>void;all?:boolean}){return <select aria-label="학습 개념" value={value} onChange={e=>change(e.target.value)}>{all&&<option value="">전체 개념</option>}{cs.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select>}
async function start(id:number){const t=await api<{id:number}>('/library/'+id+'/start','POST');go('task/'+t.id)}

export function Library({s,initial=''}:{s:Workspace;initial?:string}){
 const [q,setQ]=useState(''),[term,setTerm]=useState(''),[concept,setConcept]=useState(initial),[band,setBand]=useState(initial?'all':'target'),[level,setLevel]=useState(''),[status,setStatus]=useState(''),[page,setPage]=useState(1),[err,setErr]=useState('')
 const settings=useData<Settings>('/settings')
 const query=new URLSearchParams({q:term,concept,band,level:level||'0',status,page:String(page)})
 const {data,error}=useData<LibraryResult>('/library?'+query.toString())
 function change(fn:(v:string)=>void,v:string){fn(v);setPage(1)}
 useEffect(()=>{const timer=setTimeout(()=>{setTerm(q);setPage(1)},180);return()=>clearTimeout(timer)},[q])
 const d=settings.data?.distribution??{},total=(lo:number,hi:number)=>Object.entries(d).reduce((a,[n,c])=>a+(+n>=lo&&+n<=hi?c:0),0)
 return <><Heading title="문제 탐색" sub="오늘의 추천을 마친 뒤에도 원하는 만큼 이어서 풀 수 있어요."/>
 <div className="library-summary"><div><LibraryIcon/><span>전체 문제<strong>{settings.data?.total.toLocaleString()??'…'}</strong></span></div><div><BookOpen/><span>실버 V–I<strong>{total(6,10)}<em>문제</em></strong></span></div><div><Target/><span>골드 V–IV<strong>{total(11,12)}<em>문제</em></strong></span></div></div>
 <div className="panel filters"><label className="searchbox"><Search size={19}/><input aria-label="문제 검색" placeholder="문제 번호, 제목 또는 알고리즘 태그 검색" value={q} onChange={e=>setQ(e.target.value)}/></label>
 <div className="filter-line"><select aria-label="난이도 범위" value={band} onChange={e=>{change(setBand,e.target.value);setLevel('')}}><option value="target">목표 구간 · 실버~골드 하위</option><option value="all">전체 구간</option><option value="silver">실버 전체</option><option value="gold">골드 하위</option><option value="bronze">브론즈</option></select>
 <select aria-label="세부 난이도" value={level} onChange={e=>{change(setLevel,e.target.value);if(e.target.value)setBand('all')}}><option value="">단계 전체</option>{Array.from({length:20},(_,i)=><option key={i} value={i+1}>{rank(i+1)}</option>)}</select>
 <SkillSelect cs={s.concepts} value={concept} change={v=>change(setConcept,v)} all/><select aria-label="풀이 상태" value={status} onChange={e=>change(setStatus,e.target.value)}><option value="">풀이 상태 전체</option><option value="new">미풀이</option><option value="solved">풀이 완료</option></select></div></div>
 <Status error={error||err} busy={!data}/>{data&&<><div className="section-title"><h2>검색 결과</h2><span>{data.total.toLocaleString()}문제</span></div><div className="panel">{data.items.map(p=><button key={p.id} className="task-row" onClick={()=>start(p.id).catch(e=>setErr(message(e)))}><span className={'tier-badge tier-'+Math.floor((p.tier-1)/5)}>{p.rank}</span><span className="grow"><strong>{p.title}</strong><small>#{p.id} · {p.concepts.map(c=>name(s.concepts,c)).join(' · ')}</small></span>{p.solved&&<Check size={16}/>}<ChevronRight size={15}/></button>)}{!data.total&&<div className="empty">조건에 맞는 문제가 없습니다.</div>}</div><div className="pager"><button disabled={page===1} onClick={()=>setPage(page-1)}><ChevronLeft size={15}/>이전</button><span>{page} / {Math.max(1,Math.ceil(data.total/data.size))}</span><button disabled={page*data.size>=data.total} onClick={()=>setPage(page+1)}>다음<ChevronRight size={15}/></button></div></>}</>
}

export function Roadmap({s,refresh}:{s:Workspace;refresh:()=>Promise<void>}){
 const [selected,setSelected]=useState(s.concepts.find(c=>!c.mastered&&c.observations)?.id??'sort'),[answer,setAnswer]=useState(''),[note,setNote]=useState('')
 const c=s.concepts.find(item=>item.id===selected)??s.concepts[0]
 async function submit(e:FormEvent){e.preventDefault();try{const r=await api<{passed:boolean}>('/concepts/'+c.id+'/check','POST',{text:answer});setNote(r.passed?'정답입니다. 학습 근거에 기록했어요.':'예제를 다시 실행해 보세요. 확인 결과를 기록했어요.');await refresh()}catch(e){setNote(message(e))}}
 return <><Heading title="학습 로드맵" sub="선수 개념을 확인하고 예측 문제와 백준 응용 문제로 연습하세요."/><div className="roadmap-layout"><nav className="panel skill-nav">{s.concepts.map(item=><button className={item.id===c.id?'selected':''} key={item.id} onClick={()=>{setSelected(item.id);setAnswer('');setNote('')}}>{item.title}<small>{item.mastered?'숙련':item.score===null?'미측정':item.score+'%'}</small></button>)}</nav>
 <article className="panel lesson selected-lesson"><small>선수 개념 · {c.prerequisites.map(k=>name(s.concepts,k)).join(', ')||'없음'}</small><h2>{c.title}</h2><p>{c.lesson}</p><pre className="code-sample">{c.example}</pre><div className="summary-line"><span>독립적으로 해결한 서로 다른 문제</span><b>{c.independent}개</b></div>
 <form onSubmit={submit}><label className="field">{c.check}<input value={answer} onChange={e=>setAnswer(e.target.value)} required/></label><button className="secondary">개념 확인</button></form>{note&&<p role="status">{note}</p>}
 <a className="primary" href={'#library/'+c.id}>관련 백준 문제<ArrowRight size={15}/></a></article></div></>
}

export function InsightsPage({s,mode}:{s:Workspace;mode:'analytics'|'reviews'|'notes'}){
 const [rev,update]=useState(0),{data:d,error}=useData<Insights>('/insights',rev),[err,setErr]=useState(''),[body,setBody]=useState(''),[title,setTitle]=useState('')
 const titles={analytics:['학습 분석','독립 풀이와 도움 사용, 소요 시간, 반복 오류를 함께 확인하세요.'],reviews:['복습 관리','복습일에 원문을 다시 풀거나 같은 개념의 다른 문제를 고르세요.'],notes:['오답 노트','실행 오류와 백준 판정에 직접 작성한 개선 메모를 더하세요.']}
 async function save(e:FormEvent){e.preventDefault();try{await api('/notes','POST',{title,body});setBody('');setTitle('');update(i=>i+1)}catch(e){setErr(message(e))}}
 return <><Heading title={titles[mode][0]} sub={titles[mode][1]}/><Status error={err||error} busy={!d}/>{d&&<>{mode==='analytics'?<>
 <div className="library-summary"><div><Target/><span>추천 기준<strong>{d.rank}</strong></span></div><div><BookOpen/><span>활동 시간<strong>{Math.floor(d.seconds/60)}<em>분</em></strong></span></div><div><Check/><span>코드 실행<strong>{d.runs}<em>회</em></strong></span></div></div>
 <div className="panel lesson"><h2>난이도 조정 근거</h2><p>{d.reason}</p><small>추천 수준에 가까운 서로 다른 5문제를 평가합니다. 독립 정답 4개 이상이면 상승, 1개 이하면 하락합니다.</small></div><div className="split-cards"><section className="panel lesson"><h2>날짜별 풀이</h2>{d.trend.length?d.trend.slice(-14).map(([day,v])=><div className="metric" key={day}><b>{day}</b><div className="goal-track"><i style={{width:100*v[2]/v[0]+'%'}}/></div><small>{v[0]}회 중 정답 {v[1]} · 독립 {v[2]}</small></div>):<p>판정을 기록하면 일자별 독립 해결률이 표시됩니다.</p>}</section>
 <section className="panel lesson"><h2>반복 오류</h2>{d.errors.length?d.errors.map(e=><div key={e.concept+e.label} className="summary-line"><span>{name(s.concepts,e.concept)} · {verdicts[e.label]??e.label}</span><b>{e.count}회</b></div>):<p>기록된 오류가 없습니다.</p>}</section></div></>:mode==='reviews'?<div className="panel">{d.reviews.length?d.reviews.map(x=><div className="task-row" key={x.id}><span className="tag">{x.overdue?'복습 도래':x.due}</span><span className="grow"><strong>{x.title}</strong><small>#{x.id} · {x.rank} · {name(s.concepts,x.concept)}</small></span><button className="text-link" onClick={()=>start(x.id).catch(e=>setErr(message(e)))}>재풀이</button><a className="quiet" href={'#library/'+x.concept}>유사 문제</a></div>):<div className="empty">백준 판정을 기록하면 다음 복습일이 정해집니다.</div>}</div>:<>
 <form onSubmit={save} className="panel lesson"><h2>개선 메모</h2><label className="field">제목<input required maxLength={100} value={title} onChange={e=>setTitle(e.target.value)}/></label><label className="field">다음 풀이에서 바꿀 점<textarea required maxLength={5000} value={body} onChange={e=>setBody(e.target.value)}/></label><button className="primary">메모 저장</button></form>
 {d.notes.map(n=><article className="panel lesson snapshot" key={n.id}><h3>{n.title}</h3><p className="prewrap">{n.body}</p></article>)}<div className="section-title"><h2>오류 이력</h2></div><div className="panel">{d.examples.map((x,i)=><details className="record-details" key={i}><summary>{verdicts[x.label]??x.label} · {x.title} · 버전 {x.revision}</summary>{x.output&&<pre className="code-sample">{x.output}</pre>}<a className="text-link" href={'#task/'+x.task}>풀이 열기</a></details>)}{!d.examples.length&&<p className="empty">아직 오류 기록이 없습니다.</p>}</div></>}</>}</>
}

export function SettingsPage({refresh}:{refresh:()=>Promise<void>}){
 const [rev,update]=useState(0),{data:d,error}=useData<Settings>('/settings',rev),{data:local}=useData<{online:boolean;models:string[]}>('/ollama',rev)
 const [prefs,set]=useState<Preferences|null>(null),[status,msg]=useState(''),[busy,wait]=useState(false)
 useEffect(()=>{if(d)set(d.preferences)},[d])
 async function run(action:()=>Promise<unknown>,success:string){wait(true);try{await action();await refresh();update(i=>i+1);msg(success)}catch(e){msg(message(e))}finally{wait(false)}}
 return <><Heading title="설정" sub="공부량과 목표 상한을 정하면 매일의 난이도는 풀이 기록으로 조정합니다."/><Status error={error}/>{prefs&&<div className="split-cards"><form className="panel lesson" onSubmit={e=>{e.preventDefault();run(()=>api('/settings','PUT',prefs),'설정을 저장했습니다. 새 목표는 다음 학습일부터 적용됩니다.')}}><h2>학습 설정</h2>
 <label className="field">일일 백준 문제 수<input type="number" min="1" max="100" required value={prefs.goal} onChange={e=>set({...prefs,goal:Number(e.target.value)})}/></label>
 {(['start','ceiling'] as const).map(k=><label className="field" key={k}>{k==='start'?'학습 시작 기준':'자동 조정 상한'}<select value={prefs[k]} onChange={e=>set({...prefs,[k]:+e.target.value})}>{Array.from({length:k==='start'?8:7},(_,i)=>i+(k==='start'?5:6)).map(n=><option value={n} key={n}>{rank(n)}</option>)}</select></label>)}
 <label className="field">Ollama 모델<input list="models" required value={prefs.model} onChange={e=>set({...prefs,model:e.target.value})}/><datalist id="models">{local?.models.map(m=><option key={m}>{m}</option>)}</datalist></label><small>{local?.online?'로컬 Ollama 연결됨':'Ollama 연결 확인 중 또는 꺼짐'}</small>
 <label className="checkbox"><input type="checkbox" checked={prefs.github} onChange={e=>set({...prefs,github:e.target.checked})}/>완성한 학습 결과를 BaekjoonHub에 자동 저장</label><button className="primary" disabled={busy}>설정 저장</button></form>
 <section className="panel lesson"><h2>문제집 갱신</h2><p>MIT 공개 문제집의 번호·제목·태그·기록 당시 난이도를 로컬에 보관합니다. 일주일마다 새 커밋을 확인합니다.</p><p>현재 {d?.total.toLocaleString()}문제 · {d?.workbook.updated?new Date(d.workbook.updated).toLocaleDateString('ko-KR'):'기본 목록'}</p><button className="secondary" disabled={busy} onClick={()=>run(()=>api('/library/refresh','POST'),'문제집을 갱신했습니다.')}><RefreshCw size={15}/>지금 갱신</button><a className="text-link" href="https://github.com/tony9402/baekjoon" target="_blank" rel="noreferrer">문제집 출처 · tony9402</a></section></div>}{status&&<p className="notice" role="status">{status}</p>}</>
}

type ArchiveState={enabled:boolean;import:{count?:number;updated?:string};error:{message?:string};jobs:{id:number;key:string;state:string;detail:string;attempts:number}[];imports:{id:number;path:string}[]}
export function ArchivePage(){
 const [rev,update]=useState(0),{data:d,error}=useData<ArchiveState>('/archive',rev),[busy,wait]=useState(false),[note,msg]=useState(''),[code,show]=useState('')
 return <><Heading title="GitHub 저장" sub="정답 코드와 학습 결과를 개인 풀이 저장소에 보관합니다."/><Status error={error}/>{d&&<><div className="panel lesson"><div className="section-title"><h2>ta6197-sys / BaekjoonHub</h2><span>{d.enabled?'자동 저장 켜짐':'자동 저장 꺼짐'} · main</span></div><p>기존 Python 풀이 {d.import.count??0}개를 가져왔습니다. 같은 문제를 다시 풀면 기존 파일에 새 커밋이 쌓입니다.</p><button disabled={busy||!d.enabled} className="secondary" onClick={async()=>{wait(true);try{await api('/archive/sync','POST');msg('가져오기와 저장 대기열을 확인했습니다.')}catch(e){msg(message(e))}finally{update(i=>i+1);wait(false)}}}><RefreshCw size={15}/>{busy?'동기화 중…':'동기화 · 재시도'}</button><p role="status">{note||d.error.message}</p></div>
 <div className="section-title"><h2>저장 이력</h2></div><div className="panel">{d.jobs.length?d.jobs.map(j=><div className="task-row" key={j.id}><span className="grow"><strong>{j.key}</strong><small>{j.detail||'로컬 DB에 저장됨'} · 시도 {j.attempts}회</small></span><span className="tag">{{saved:'저장 완료',pending:'대기',retry:'재시도'}[j.state]}</span></div>):<p className="empty">저장 대기 중인 학습 결과가 없습니다.</p>}</div>
 {d.imports.length>0&&<div className="panel lesson"><h2>기존 풀이</h2>{d.imports.map(i=><button className="task-row" key={i.id} onClick={()=>api<{code:string}>('/archive/imported/'+i.id).then(x=>show(x.code)).catch(e=>msg(message(e)))}>{i.path}</button>)}{code&&<pre className="code-sample">{code}</pre>}</div>}</>}</>
}
