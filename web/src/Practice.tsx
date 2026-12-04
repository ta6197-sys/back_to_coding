import {useEffect,useState} from "react"
import {ArrowRight,BookOpen,ChevronRight,MessageSquare,Play,Sparkles} from "lucide-react"
import {api,message,type Workspace,type Concept} from "./api"
import {Heading} from "./Study"
type Turn={id:number;prompt:string;reply:string;step:number;mode:string}
type Training={id:number;concept:string;title:string;kind:string;statement:string;input_rule:string;output_rule:string;starter:string;draft:string;topic:string;scalar:boolean;origin:string;example:{input:string;output:string|null};grades?:{passed:boolean;revealed:boolean;created:string}[]}
export function Tutor({concept,task,code=""}:{concept:string;task?:number;code?:string}){
 const [text,setText]=useState(''),[mode,setMode]=useState(task?'단계별 힌트':'개념 설명'),[step,setStep]=useState(1),[turns,setTurns]=useState<Turn[]>([]),[pending,wait]=useState(false),[error,err]=useState('')
 useEffect(()=>{let active=true;setTurns([]);api<Turn[]>('/tutor?concept='+concept+(task?'&task_id='+task:'')).then(t=>{if(active)setTurns(t)}).catch(e=>{if(active)err(message(e))});return()=>{active=false}},[concept,task])
 async function ask(){wait(true);err('');const q=text.trim()||({ '개념 설명':'이 개념을 예제와 함께 설명해 주세요.','코드 리뷰':'현재 코드에서 우선 고칠 한 가지와 그 이유는 무엇인가요?','학습 진단':'현재 학습 근거로 다음 공부 순서를 추천해 주세요.','단계별 힌트':'다음 단계의 힌트를 주세요.' }[mode]??'학습을 도와주세요.')
 try{const a=await api<{reply:string}>('/tutor','POST',{concept,task_id:task??null,mode,step,question:q,code});setTurns(t=>[...t,{id:Date.now(),prompt:q,reply:a.reply,step,mode}]);setText('')}catch(e){err(message(e))}finally{wait(false)}}
 return <div className="panel solve-card tutor"><div className="card-label"><MessageSquare size={17}/>로컬 AI 도우미</div>
 {turns.slice(-5).map(t=><div key={t.id} className="exchange"><b>{t.prompt}</b><p className="prewrap">{t.reply}</p></div>)}
 <label className="field">학습 지원<select value={mode} onChange={e=>setMode(e.target.value)}>{['개념 설명','단계별 힌트','코드 리뷰','학습 진단'].map(t=><option key={t}>{t}</option>)}</select></label>
 <label className="field">도움 단계<select value={step} onChange={e=>setStep(+e.target.value)}>{['방향','개념','오류 위치','부분 코드','전체 정답 및 해설 요청'].map((t,i)=><option key={t} value={i+1}>{i+1} · {t}</option>)}</select></label>
 <label className="field">질문<textarea rows={2} value={text} maxLength={1200} onChange={e=>setText(e.target.value)} placeholder="막힌 부분을 적어 보세요"/></label><button className="secondary" disabled={pending} onClick={ask}><Sparkles size={15}/>{pending?'로컬 모델 응답 중…':step===5?'전체 해답 요청':'도움 받기'}</button>{error&&<p className="error">{error}</p>}</div>
}
export function PracticePage({s,refresh}:{s:Workspace;refresh:()=>Promise<void>}){
 const weak=[...s.concepts].filter(c=>c.score!==null).sort((a,b)=>a.score!-b.score!)
 const [concept,select]=useState(weak[0]?.id??'sort'),[kind,setKind]=useState('직접 구현'),[source,setSource]=useState('ollama'),[kinds,types]=useState<string[]>([]),[items,setItems]=useState<Training[]>([]),[busy,wait]=useState(false),[error,err]=useState('')
 async function load(){const x=await api<{kinds:string[];items:Training[]}>('/practice');setItems(x.items);types(x.kinds)}
 useEffect(()=>{load().catch(e=>err(message(e)))},[])
 async function build(){wait(true);err('');try{const e=await api<Training>('/practice','POST',{concept,kind,source});await load();window.location.hash='exercise/'+e.id}catch(e){err(message(e))}finally{wait(false)}}
 return <><Heading title="맞춤 학습" sub="취약한 개념을 다시 설명받고, 백준 일일 목표와 별도로 보충 문제를 풉니다."/><div className="split-cards"><section className="panel lesson"><h2>보충 문제 만들기</h2><p>{weak[0]?'최근 근거에서 먼저 확인할 개념은 '+weak[0].title+'입니다.':'원하는 개념으로 첫 보충 학습을 시작하세요.'}</p><label className="field">대상 개념<select value={concept} onChange={e=>select(e.target.value)}>{s.concepts.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
 <label className="field">연습 유형<select value={kind} onChange={e=>setKind(e.target.value)}>{kinds.map(k=><option key={k}>{k}</option>)}</select></label><label className="field">출제 방식<select value={source} onChange={e=>setSource(e.target.value)}><option value="ollama">로컬 Ollama 맞춤 출제</option><option value="local">검증된 규칙으로 출제</option></select></label>
 <button className="primary" disabled={busy} onClick={build}><Sparkles size={15}/>{busy?'출제 및 Docker 검증 중…':'문제 생성'}</button>{error&&<p className="error">{error}</p>}</section><Tutor key={concept} concept={concept}/></div>
 <div className="section-title"><h2>내 연습 문제</h2><span>{items.length}문제</span></div><div className="panel">{items.map(e=><a key={e.id} className="task-row" href={'#exercise/'+e.id}><BookOpen size={18}/><span className="grow"><strong>{e.title}</strong><small>{s.concepts.find(c=>c.id===e.concept)?.title} · {e.kind}</small></span><ChevronRight size={15}/></a>)}{!items.length&&<p className="empty">생성 후 검증을 통과한 문제가 여기에 저장됩니다.</p>}</div></>
}
export function ExercisePage({id,refresh}:{id:number;refresh:()=>Promise<void>}){
 const [p,set]=useState<Training|null>(null),[answer,edit]=useState(''),[result,msg]=useState(''),[busy,wait]=useState(false),[solution,show]=useState(''),[err,error]=useState('')
 useEffect(()=>{api<Training>('/practice/'+id).then(x=>{set(x);edit(x.draft);if(x.grades?.length)msg(x.grades[0].passed?'최근 채점 · 정답':'최근 채점 · 오답')}).catch(e=>error(message(e)))},[id])
 async function save(){await api('/practice/'+id+'/draft','PUT',{text:answer})}
 async function grade(){wait(true);error('');try{const res=await api<{passed:boolean}>('/practice/'+id+'/grade','POST',{text:answer});msg(res.passed?'정답입니다. 개념 평가에 반영했어요.':'아직 통과하지 못했어요. 경계값을 확인하세요.');await refresh()}catch(e){error(message(e))}finally{wait(false)}}
 return <><a href="#practice" className="back">← 맞춤 학습</a>{err&&<p className="error">{err}</p>}{p&&<><Heading title={p.title} sub={p.kind+' · '+p.topic+' · '+(p.origin==='ollama'?'로컬 AI 출제':'규칙 기반 출제')}/><div className="panel lesson"><p className="prewrap">{p.statement}</p><small>{p.input_rule} · 출력 {p.output_rule}</small><pre className="example">예제 입력{'\n'}{p.example.input}{p.example.output!=null?'예제 출력\n'+p.example.output:''}</pre><label className="field">{p.scalar?'예상 답':'Python 풀이'}<textarea rows={p.scalar?2:10} value={answer} spellCheck={false} onChange={e=>edit(e.target.value)} onBlur={()=>save().catch(e=>error(message(e)))}/></label><div className="actions"><button className="primary" disabled={!answer.trim()||busy} onClick={grade}><Play size={15}/>{busy?'채점 중…':'자체 채점'}</button><button className="secondary" onClick={()=>save().then(()=>msg('초안을 저장했습니다.')).catch(e=>error(message(e)))}>초안 저장</button></div>{result&&<p className="notice" role="status">{result}</p>}
 <button className="text-link" onClick={()=>api<{code:string;explanation:string;answer:string}>('/practice/'+id+'/solution','POST').then(a=>show(a.explanation+'\n\n'+a.code+'\n예제 정답 · '+a.answer)).catch(e=>error(message(e)))}>정답·해설 열기 (참고 기록)</button>{solution&&<pre className="code-sample">{solution}</pre>}</div></>}</>
}
