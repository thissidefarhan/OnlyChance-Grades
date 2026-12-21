import {Top12, ShareRank} from "./Top12";
import ocGradingLogo from "./oc-grading.webp";
import "./oc-auth.css";
import { useState, useEffect } from "react";
import "./onlychance.css";
import "./oc-footer.css";

const api = import.meta.env.PROD ? "https://onlychance-grades.onrender.com/api/" : "http://127.0.0.1:5000/api/";
async function request(route, token, body, method = body ? "POST" : "GET") {
  let response;
  try {
    response = await fetch(api + route, {
      method, headers: { ...(token && { Authorization: "Bearer " + token }),
        ...(body && { "Content-Type": "application/json" }) },
      body: body ? JSON.stringify(body) : undefined
    });
  } catch { throw Error("Cannot reach the server. Please wait a moment and try again."); }
  const data = await response.json();
  if (!response.ok) throw Error(data.message || "Please try again.");
  return data;
}
const names = {CA711:"Python",CA713:"Maths",CA715:"DLCO",CA717:"DSA",CA719:"OS"};
const keys = ["ct1","ct2","combined"];
const labels = ["CT1","CT2","Combined"];
const samples = [[15,14,16,18,13],[17,16,15,19,17]];
const means = [[12,11,13,14,12],[13,14,12,15,13]];
const score = (v,i,k) => k===2 ? v[0][i]+v[1][i] : v[k][i];
const format = n => n==null ? "—" : Number(n).toFixed(2);

function Overview({live}) {
  const [k,choose] = useState(2);
  const summary = live?.gpa[keys[k]];
  const rows = Object.entries(names).map(([code,name],i)=>{
    if(!live) return {name,me:score(samples,i,k),avg:score(means,i,k),max:k===2?40:20};
    const item = k===2 ? live.combined.find(r=>r.courseCode===code) :
      live.stats.find(r=>r.courseCode===code && r.assessment===labels[k]);
    return {name,me:item?.yourMarks,avg:item?.classAverage,max:item?.maxMarks,participants:item?.participants,total:item?.totalStudents,grade:item?.predictedGrade};
  });
  const gpa = live ? summary.estimatedGPA : [8.25,9,8.75][k];
  return <section className="panel" id="preview">
    <div className="panelhead"><div className="row"><strong>{live?"My performance":"Dashboard preview"}</strong>{!live && <small>Sample data</small>}</div>
      <div className="tabs">{labels.map((s,i)=><button key={s} aria-pressed={i===k} onClick={()=>choose(i)}>{s}</button>)}</div>
    </div>
    <div className="cols">
      <div className="gpa">
        <div className="muted">{live && gpa!=null && !summary.completePrediction?"Partial":"Estimated"} GPA</div>
        <div className="ring" style={{"--sweep":(gpa??0)*36+"deg"}}><div><b>{format(gpa)}</b><span>out of 10</span></div></div>
        <div>{live?summary.predictedSubjects:5} of 5 subjects included</div>
      </div>
      <div className="plot"><div className="row between"><strong>Marks by subject</strong><div className="legend"><i/>You<i/>Participant average</div></div>
        <div className="chart">
          {[100,75,50,25,0].map(n=><div className="gridline" key={n} style={{bottom:n+"%"}}><span>{n}%</span></div>)}
          {rows.map(r=><div className="group" key={r.name}>
            {[r.me,r.avg].map((v,j)=><div key={j} className={"bar b"+j} style={{height:v==null||!r.max?0:v/r.max*100+"%"}} title={v==null?"Unavailable":v+" / "+r.max}/>)}
            <span>{r.name}</span></div>)}
        </div>
      </div>
    </div>
    {live && <div className="details"><table><thead><tr><th>Subject</th><th>You</th><th>Avg.</th><th>Coverage</th>{k===2&&<th>Grade</th>}</tr></thead>
      <tbody>{rows.map(r=><tr key={r.name}><td>{r.name}</td><td>{r.me??"—"}</td><td>{r.avg??"—"}</td><td>{r.participants??0}/{r.total??"—"}</td>{k===2&&<td>{r.grade??"—"}</td>}</tr>)}</tbody></table>
      <p>Scores are shown in marks. The chart uses percentages. Combined results require both tests. A dash means no result is available yet.</p>
      {gpa==null && <p>GPA needs submitted marks, at least 10 participants, 20% coverage and variation in scores for an eligible subject.</p>}
    </div>}
  </section>;
}
function Auth({close,success}){
  const [step,set]=useState("identify"),[roll,edit]=useState(""),[ticket,save]=useState("");
  const [busy,wait]=useState(false),[msg,say]=useState(""),[now,tick]=useState(Date.now);
  const [serial,refresh]=useState(0);
  const reset=["forgot","resetCode","newPassword"].includes(step);
  const code=step==="resetCode"||step==="signupCode";
  const password=step==="newPassword"||step==="create";
  const key=purpose=>"oc-otp:"+purpose+":"+roll;
  const remaining=purpose=>Math.max(0,Math.ceil((Number(sessionStorage.getItem(key(purpose))||0)-now)/1000));
  const seconds=remaining(reset?"reset":"signup");
  useEffect(()=>{
    if(!code||seconds<=0)return;
    const t=setInterval(()=>tick(Date.now()),500);
    return ()=>clearInterval(t);
  },[code,seconds>0,roll]);
  function go(next){set(next);tick(Date.now());say("");if(!["newPassword","create"].includes(next))save("");}
  async function send(isReset){
    const purpose=isReset?"reset":"signup";
    const next=isReset?"resetCode":"signupCode";
    if(Number(sessionStorage.getItem(key(purpose)))>Date.now()){go(next);return;}
    const response=await request(isReset?"auth/forgot-password":"auth/send-otp",null,{rollNumber:roll});
    if(response.registered===true){go("login");return;}
    sessionStorage.setItem(key(purpose),String(Date.now()+1000*(response.retryAfter??60)));
    refresh(n=>n+1);go(next);
  }
  async function handle(event,resend=false){
    event.preventDefault();if(busy)return;
    const f=resend?null:new FormData(event.currentTarget);
    const pass=f?.get("password"),otp=f?.get("otp");
    wait(true);say("");
    try{
      if(step==="identify"){
        const status=await request("auth/account-step",null,{rollNumber:roll});
        if(status.registered===true)go("login");
        else if(status.registered===false)go("signup");
        else throw Error("Restart the updated backend and try again.");
      }else if(step==="login"){
        success(await request("auth/login",null,{rollNumber:roll,password:pass}));
      }else if(resend||step==="forgot"||step==="signup"){
        await send(reset);
      }else if(code){
        const r=await request(reset?"auth/verify-reset-otp":"auth/verify-otp",null,{rollNumber:roll,otp});
        if(r.registered===true){go("login");return;}
        const token=reset?r.resetToken:r.registrationToken;
        if(!token)throw Error("Verification failed. Please try again.");
        save(token);go(reset?"newPassword":"create");
      }else if(password){
        if(pass!==f.get("confirm"))throw Error("Passwords do not match.");
        if(new TextEncoder().encode(pass).length>72)throw Error("Use at most 72 bytes.");
        const credential=reset?{resetToken:ticket}:{registrationToken:ticket, publicTop12:f.has("publicTop12")};
        await request(reset?"auth/reset-password":"auth/register",null,{rollNumber:roll,password:pass,...credential});
        sessionStorage.removeItem(key(reset?"reset":"signup"));go("login");
        say(reset?"Password changed. Log in with your new password.":"Account created. Log in to continue.");
      }
    }catch(err){say(err.message);}finally{wait(false);}
  }
  const titles={identify:"Welcome",login:"You’re already registered",signup:"Create your account",forgot:"Forgot password?",signupCode:"Verify your email",resetCode:"Verify reset OTP",newPassword:"Choose a new password",create:"Set a password"};
  const actions={identify:"Continue",login:"Log in",signup:"Send registration OTP",forgot:"Send reset OTP",signupCode:"Verify OTP",resetCode:"Verify OTP",newPassword:"Save new password",create:"Create account"};
  const link=(next,label)=><button type="button" disabled={busy} className="link" onClick={()=>go(next)}>{label}</button>;
  return <div className="overlay"><section className="modal oc-auth" role="dialog" aria-modal="true" aria-labelledby="oc-title">
    <button className="close" aria-label="Close" onClick={close}>×</button>
    <h2 id="oc-title" style={{paddingRight:30,fontSize:24}}>{titles[step]}</h2>
    <form key={step} onSubmit={handle}>
      {step==="identify"?<><p>Enter your roll number to log in or create an account.</p>
        <label>Roll number<input required autoFocus disabled={busy} pattern="[0-9]{9}" maxLength={9} inputMode="numeric" autoComplete="username" value={roll} onChange={e=>{edit(e.target.value);say("")}} placeholder="9-digit roll number"/></label></>:
        <p><strong>{roll}@nitt.edu</strong></p>}
      {step==="login"&&<>
        <input type="hidden" autoComplete="username" value={roll}/>
        <label>Password<input required autoFocus name="password" type="password" autoComplete="current-password"/></label>
        {link("forgot","Forgot password?")}</>}
      {step==="forgot"&&<p>Send a six-digit OTP to your college email. Verify it first, then choose a new password.</p>}
      {step==="signup"&&<p>New MCA 2026 students can verify their college email to register.</p>}
      {code&&<><p>Enter the latest {reset?"password reset":"registration"} code from your inbox. Check Spam too. The code expires in 5 minutes.</p>
        <label>Six-digit OTP<input key={serial} autoFocus required name="otp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" placeholder="000000"/></label></>}
      {password&&<><p>Email verified. Finish within 10 minutes.</p>
        <label>New password · 12+ characters<input required autoFocus type="password" name="password" minLength={12} autoComplete="new-password"/></label>
        <label>Confirm password<input required type="password" name="confirm" minLength={12} autoComplete="new-password"/></label></>}
      {step==="create"&&<div style={{marginTop:16,padding:14,background:"var(--glow)",borderRadius:12}}>
        <label style={{display:"flex",alignItems:"flex-start",gap:10,margin:0,cursor:"pointer"}}>
          <input type="checkbox" name="publicTop12" defaultChecked disabled={busy} style={{appearance:"auto",accentColor:"var(--a)",margin:"3px 0 0",padding:0,width:19,height:19,flexShrink:0}}/>
          <span><strong>Share on the public Top 12</strong>
            <span style={{display:"block",fontSize:14,lineHeight:1.5,fontWeight:400,marginTop:4}}>If you qualify, anyone can see your full roll number, rank and estimated GPA. Uncheck to stay private. You can change this in Profile anytime.</span>
          </span>
        </label>
        <a href="/privacy.html" target="_blank" rel="noopener noreferrer" style={{display:"inline-block",margin:"8px 0 0 29px",color:"var(--a)",textDecoration:"underline"}}>Privacy policy</a>
      </div>}
      <p role="status">{msg}</p>
      <button className="primary" disabled={busy}>{busy?"Please wait…":seconds>0&&(step==="forgot"||step==="signup")?"Enter existing OTP":actions[step]}</button>
    </form>
    {code&&<button type="button" className="link resend" disabled={busy||seconds>0} onClick={e=>handle(e,true)}>{seconds?"Resend in "+seconds+"s":"Resend OTP"}</button>}
    {reset&&link("login","Back to login")}
    {step!=="identify"&&link("identify","Change roll number")}
  </section></div>;
}
import "./oc-dashboard.css";
const ocIcon=d=>function Icon({size}){return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8"><path d={d}/></svg>};
const LayoutDashboard=ocIcon("M3 3h7v10H3z M14 3h7v6h-7z M3 17h7v4H3z M14 13h7v8h-7z"),
PencilLine=ocIcon("M3 21l1-5L17 3l4 4-13 13z M14 6l4 4 M13 21h8"),
ChartColumn=ocIcon("M3 3v18h18 M8 16v-5 M13 16V5 M18 16V8"),
UserRound=ocIcon("M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21a8 7 0 0 1 16 0"),
PanelLeft=ocIcon("M3 4h18v16H3z M9 4v16"),
RefreshCw=ocIcon("M21 4v6h-6 M21 10a9 9 0 1 0-1 7"),
ArrowRight=ocIcon("M3 12h18 M14 5l7 7-7 7"),
CircleHelp=ocIcon("M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M9 9a3 3 0 1 1 4 3q-1 0-1 2 M12 17h.1");
const ocPages = [["Overview",LayoutDashboard],["My marks",PencilLine],["Analytics",ChartColumn],["Profile",UserRound]];
const ocNum = n=>n==null?"—":String(Number(Number(n).toFixed(2)));
const ocPct = (v,m)=>v==null||!(m>0)?null:100*Number(v)/Number(m);
function ocRows(data,k){
  return Object.entries(names).map(([code,name])=>{
    const tests=["CT1","CT2"].map(test=>data.subjects.find(s=>s.course_code===code&&s.assessment_name===test));
    const item=(k===2?data.combined:data.stats).find(s=>s.courseCode===code&&(k===2||s.assessment===labels[k]))||{};
    const chosen=k===2?tests:[tests[k]];
    const missing=chosen.filter(t=>t?.obtained_marks==null);
    const max=chosen.reduce((a,t)=>a+Number(t?.max_marks||0),0);
    const me=missing.length?null:chosen.reduce((a,t)=>a+Number(t.obtained_marks),0);
    const pp=tests.map(t=>ocPct(t?.obtained_marks,t?.max_marks));
    const change=pp.includes(null)?null:pp[1]-pp[0];
    const count=Number(item.participants||0),total=Number(item.totalStudents||0);
    const needed=Math.max(10,Math.ceil(total/5));
    const gap=Math.max(0,needed-count);
    const g=data.gpa[keys[k]];
    const included=g.completePrediction||g.includedSubjects?.some?.(x=>x===code||x?.courseCode===code)||item.predictedGradePoint!=null;
    const reason=missing.length?"Add "+missing.map(t=>t?.assessment_name||"score").join(" + "):
      included?(k===2?item.predictedGrade||"Included":"Included"):
      gap?gap+" more needed":item.predictedGrade==="S/A"?"S/A tie":item.standardDeviation!=null&&Number(item.standardDeviation)===0?"No score spread":"Pending";
    return {code,name,tests,me,max,pct:ocPct(me,max),avg:item.classAverage,rank:item.rank,percentile:item.percentile,count,total,gap,reason,included,change};
  });
}
function ocTotals(rows){
  const ready=rows.filter(r=>r.me!=null);
  const earned=ready.reduce((a,r)=>a+r.me,0),max=ready.reduce((a,r)=>a+r.max,0);
  return {earned,max,n:ready.length,pct:ocPct(earned,max)};
}
function Dashboard({session}){
  const [data,put]=useState(null),[msg,say]=useState(""),[busy,wait]=useState(false);
  const [page,move]=useState(0),[k,select]=useState(2),[slim,collapse]=useState(false);
  const [changes,edit]=useState({});
  const {token,student}=session;
  const dirty=Object.keys(changes).length>0;
  useEffect(()=>{
    if(!dirty)return;
    const warn=e=>{e.preventDefault();e.returnValue=""};
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[dirty]);
  async function refresh(){
    const [subjects,stats,combined,gpa]=await Promise.all(["marks/subjects","analytics/stats","analytics/combined","analytics/gpa"].map(x=>request(x,token)));
    put({subjects,stats,combined,gpa});
  }
  async function reload(){
    wait(true);say("");
    try{await refresh()}catch(err){say(err.message)}finally{wait(false)}
  }
  useEffect(()=>{reload()},[token]);
  function go(i){
    if(busy)return;
    move(i);say("");window.scrollTo(0,0);
  }
  async function update(e){
    e.preventDefault();if(busy||!dirty)return;
    const pending={...changes};
    if(Object.values(pending).includes("")&&!confirm("Remove the saved scores you cleared?"))return;
    wait(true);say("Saving…");
    try{
      for(const [id,v] of Object.entries(pending)){
        if(v==="")await request("marks/"+id,token,null,"DELETE");
        else await request("marks/submit",token,{assessmentId:Number(id),obtainedMarks:Number(v)});
        delete pending[id];
      }
      await refresh();edit({});say("Marks saved. Your overview is up to date.");
    }catch(err){
      try{await refresh();edit(pending)}catch{ /* Preserve all visible edits if a reload fails. */ }
      say(err.message+" Some changes may have saved. Review your marks before retrying.");
    }finally{wait(false)}
  }
  const sets=data?labels.map((_,i)=>ocRows(data,i)):[];
  const rows=sets[k]||[];
  const missing=data?.subjects.filter(s=>s.obtained_marks==null)||[];
  const saved=(data?.subjects.length||0)-missing.length;
  const hasAvg=rows.some(r=>r.avg!=null);
  const best=rows.filter(r=>r.pct!=null).sort((a,b)=>b.pct-a.pct)[0];
  const name=student.name.trim().split(/\s+/).map(w=>w.slice(0,1).toUpperCase()+w.slice(1).toLowerCase()).join(" ");
  const roll=student.rollNumber??student.roll_number??student.email?.split("@")[0];
  const initials=name.split(" ").slice(0,2).map(w=>w[0]).join("");
  const tabs=<div className="tabs">{labels.map((s,i)=><button key={s} aria-pressed={i===k} onClick={()=>select(i)}>{s}</button>)}</div>;
  return <main className={"ocd"+(slim?" slim":"")}>
    <aside>
      <button className="oc-fold" aria-label={slim?"Expand sidebar":"Collapse sidebar"} aria-expanded={!slim} onClick={()=>collapse(!slim)}><PanelLeft size={18}/><span>Workspace</span></button>
      {ocPages.map(([text,Icon],i)=><button key={text} title={text} aria-label={text} aria-current={page===i?"page":undefined} disabled={busy} onClick={()=>go(i)}><Icon size={18}/><span>{text}{i===1&&dirty?" •":""}</span></button>)}
    </aside>
    <div className="oc-body">
      <div className="oc-row"><div><div className="oc-sub">MCA · Semester 1 · Section {student.section}</div>
      <h2>{page===0?"Welcome, "+name.split(" ")[0]:ocPages[page][0]}</h2></div>
      <div className="oc-controls"><button className="oc-icon" disabled={busy||dirty} title="Refresh saved scores and participation" aria-label="Refresh dashboard" onClick={reload}><RefreshCw size={17}/></button>
      {page!==1&&<button className="primary" disabled={busy} onClick={()=>go(1)}><PencilLine size={16}/>{dirty?"Resume edits":"Edit marks"}</button>}</div></div>
      {dirty&&page!==1&&<p>These figures use saved marks. Return to My marks to save your changes.</p>}
      {!data&&<p role="status">{msg||"Loading your results…"}</p>}
      {data&&<>
        {page!==1&&msg&&<p role="status">{msg}</p>}
        {page===0&&<>
          <div className="oc-cards">{sets.map((set,i)=>{
            const t=ocTotals(set),g=data.gpa[keys[i]];
            return <button key={i} aria-pressed={i===k} onClick={()=>select(i)}>
              <span className="oc-row"><strong>{labels[i]}</strong><span>{t.n}/{set.length} subjects</span></span>
              <span className="oc-row"><b>{t.n?ocNum(t.earned):"—"}<small>{t.n?" / "+t.max:""}</small></b><strong>{t.pct==null?"":ocNum(t.pct)+"%"}</strong></span>
              <span className="oc-track"><i style={{width:(t.pct??0)+"%"}}/></span>
              <span>{g.estimatedGPA==null?"GPA pending":(g.completePrediction?"Estimated":"Partial")+" GPA "+format(g.estimatedGPA)} · {g.predictedSubjects} of {set.length} estimated</span>
            </button>;
          })}</div>
          <div className="oc-split">
            <section className="oc-box"><div className="oc-row"><h3>{labels[k]} by subject</h3><div className="oc-legend"><i/>You{hasAvg&&<><i/>Group average</>}</div></div>
              <div className="oc-bars">{rows.map(r=><div key={r.code}><strong>{r.name}</strong><div>
                <div className="oc-track"><i style={{width:(r.pct??0)+"%"}}/></div>
                {hasAvg&&<div className="oc-track avg"><i style={{width:(ocPct(r.avg,r.max)??0)+"%"}}/></div>}
              </div><span>{r.pct==null?"Missing":ocNum(r.pct)+"%"}{hasAvg&&<small>{r.avg==null?"—":ocNum(ocPct(r.avg,r.max))+"%"}</small>}</span></div>)}</div>
              {!hasAvg&&<p>Group averages will appear when enough students submit marks.</p>}
            </section>
            <section className="oc-box oc-progress"><h3>Marks entered</h3>
              <div className="oc-ring" style={{"--amount":(saved/(data.subjects.length||1))*360+"deg"}}><div><b>{saved}<small> / {data.subjects.length}</small></b>scores saved</div></div>
              {missing.length?<button className="oc-link" onClick={()=>go(1)}>Add {missing.length===1?names[missing[0].course_code]+" "+missing[0].assessment_name:missing.length+" missing scores"} <ArrowRight size={15}/></button>:<p>All CT marks entered</p>}
              {best&&<p>Highest {labels[k]} score · {best.name} {ocNum(best.pct)}%</p>}
            </section>
          </div>
        </>}
        {(page===0||page===2)&&<section className="oc-box">
          <div className="oc-row"><h3>{labels[k]} standings</h3>{page===2?tabs:<button className="oc-link" onClick={()=>go(2)}>View analytics <ArrowRight size={15}/></button>}</div>
          <div className="oc-scroll"><table><thead><tr><th>Subject</th><th>Score</th><th>Group avg.</th><th>Rank</th><th>Percentile</th><th>Participation</th><th>{k===2?"Grade estimate":"GPA status"}</th></tr></thead>
          <tbody>{rows.map(r=><tr key={r.code}><td><strong>{r.name}</strong></td><td>{r.me==null?"—":ocNum(r.me)+" / "+r.max}</td><td>{ocNum(r.avg)}</td><td>{r.rank==null?"—":r.rank+" / "+r.count}</td><td>{ocNum(r.percentile)}</td><td>{r.count} / {r.total}<div className="oc-track"><i style={{width:Math.min(100,r.count*100/(r.total||1))+"%"}}/></div></td><td>{r.me==null?<button className="oc-link" onClick={()=>go(1)}>{r.reason}</button>:r.reason}</td></tr>)}</tbody></table></div>
          <p>Ranks compare submissions only. Participation shows submissions out of eligible students. Combined scores require both tests.</p>
          <details><summary><CircleHelp size={15}/> How GPA estimates work</summary><p>Each subject needs your marks, at least 10 participants, at least 20% coverage and scores that vary. A tie across the S cutoff stays unresolved. These unofficial credit-weighted estimates exclude missing grades, labs, assignments and FAT. The group sizes and cutoffs are provisional.</p></details>
        </section>}
        {page===2&&<section className="oc-box"><h3>CT1 to CT2</h3><p>Change in percentage points across tests with both scores.</p>
          {rows.map(r=><div key={r.code} className="oc-row oc-trend"><strong>{r.name}</strong><span>{r.tests.map(t=>t?.obtained_marks==null?"—":ocNum(ocPct(t.obtained_marks,t.max_marks))+"%").join(" → ")}</span><b>{r.change==null?"—":(r.change>0?"+":"")+ocNum(r.change)+" pp"}</b></div>)}
        </section>}
        {page===1&&<form onSubmit={update} className="oc-box"><h3>{saved} of {data.subjects.length} marks saved</h3><p>Leave unknown scores blank. Enter 0 only for an actual zero.</p>
          {rows.map(r=><div className="oc-edit" key={r.code}><strong>{r.name}</strong>{r.tests.map(s=>s&&<label key={s.assessment_id}>{s.assessment_name} / {Number(s.max_marks)}
            <input type="number" aria-label={r.name+" "+s.assessment_name} min="0" max={s.max_marks} step="0.01" placeholder="—" disabled={busy} value={changes[s.assessment_id]??s.obtained_marks??""} onChange={e=>{
              const v=e.target.value,next={...changes};
              if(v===""?s.obtained_marks==null:s.obtained_marks!=null&&Number(v)===Number(s.obtained_marks))delete next[s.assessment_id];
              else next[s.assessment_id]=v;
              edit(next);say("");
            }}/></label>)}</div>)}
          <div className="oc-controls"><button className="primary" disabled={busy||!dirty}>Save marks</button><button disabled={busy||!dirty} type="button" onClick={()=>{edit({});say("")}}>Discard edits</button></div>
          <p role="status">{msg}</p></form>}
        {page===3&&<section className="oc-box"><div className="oc-controls"><span className="oc-avatar">{initials}</span><h3>{name}</h3></div>
          <dl>{[["Roll number",roll||"—"],["College email",student.email||(roll?roll+"@nitt.edu":"—")],["Programme","MCA · Semester 1"],["Section",student.section],["Python & DLCO","Section "+student.section],["Maths, DSA & OS","Sections A + B"]].map(([field,v])=><div className="oc-row oc-trend" key={field}><dt>{field}</dt><dd>{v}</dd></div>)}</dl><ShareRank request={request} token={session.token}/></section>}
      </>}
    </div>
  </main>;
}

export default function App(){
  const [light,toggle]=useState(()=>localStorage.getItem("oc-theme-login-v2")!=="dark");
  const [modal,open]=useState(null),[session,login]=useState(null);
  useEffect(()=>{document.title="OnlyChance-Grades | NIT Trichy MCA";document.documentElement.dataset.theme=light?"light":"dark";localStorage.setItem("oc-theme-login-v2",light?"light":"dark");},[light]);
  useEffect(()=>{function esc(e){if(e.key==="Escape")open(null)}window.addEventListener("keydown",esc);return()=>window.removeEventListener("keydown",esc)},[]);
  const theme=light?"dark":"light";
  return <><div inert={modal?true:undefined}>
  <header><nav><a className="brand" style={{minWidth:0}} href="#"><img src={ocGradingLogo} alt="OnlyChance Grading" style={{display:"block",width:"min(226px, 48vw)",maxWidth:"100%",height:"auto"}} /></a>
    {!session && <div className="links"><a href="#top12">Top 12</a><a href="#preview">Preview</a><a href="#how">How it works</a><a href="#faq">FAQ</a></div>}
    <div className="row"><button className="theme" aria-label={"Switch to "+theme+" mode"} title={"Switch to "+theme+" mode"} onClick={()=>toggle(!light)}>{light?"☾":"☼"}</button>
    <button className="outline" onClick={()=>session?login(null):open("login")}>{session?"Log out":"Log in"}</button></div>
  </nav></header>
  {session?<Dashboard session={session}/>:<main>
    <section className="hero"><div className="eyebrow">NIT TRICHY &nbsp; / &nbsp; MCA 2026</div>
    <h1>Know where<br className="mobile"/> you <em>stand.</em></h1>
    <p>Compare your CT scores with classmates and estimate your GPA before results arrive.</p>
    <div className="row actions"><button className="primary" onClick={()=>open("login")}>Get started <span>→</span></button>
    <a className="outline" href="#how">How it works</a></div></section>
    <Top12 request={request} login={()=>open("login")}/>
    <Overview/>
    <section className="section" id="how"><h2>How it works</h2><div className="steps">
      <article><h3>Verify your email</h3><p>Enter your roll number and confirm the code sent to your @nitt.edu inbox.</p></article>
      <article><h3>Add your marks</h3><p>Start with CT1 or CT2. Add both scores to compare your combined performance.</p></article>
      <article><h3>See your estimate</h3><p>Check each subject against its grading group and see which subjects contribute to your GPA.</p></article>
    </div></section>
    <section className="section" id="faq"><h2>Common questions</h2>
    {[
      ["Is this my official SGPA?","No. This student project estimates GPA from theory CT marks only. It makes no assumptions about lab exams, assignments or FAT. The grade thresholds have yet to be validated against official results."],
      ["Who am I compared with?","The current model compares Python and DLCO within your section. Maths, DSA and OS combine both sections. Comparisons use only submitted marks, so the results may differ from the full class."],
      ["Why is a grade missing?","The model needs your marks, at least 10 participants, at least 20% coverage and scores that vary. Unresolved S/A ties are excluded from GPA. Missing grades never count as zero."],
      ["Can classmates see my marks?","The student dashboard displays your own scores and group statistics. It does not list classmates’ names or individual marks. The backend stores submissions against student accounts. Public Top 12 starts on for new accounts. You can uncheck it during signup or turn it off in Profile. If enabled, your full roll number and estimated GPA may be visible to anyone."]
    ].map(([q,a])=><details key={q}><summary>{q}</summary><p>{a}</p></details>)}</section>
  </main>}
  <footer className="oc-credit">
    <div className="oc-byline">Designed &amp; Developed by <strong>Farhan Khan</strong></div>
    <div>MCA 2026 · NIT Trichy</div>
    <div className="oc-profiles">
      <a href="https://github.com/thissidefarhan" target="_blank" rel="noopener noreferrer">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 .7a11.5 11.5 0 0 0-3.64 22.41c.58.11.79-.25.79-.56v-2.14c-3.21.7-3.89-1.36-3.89-1.36-.52-1.34-1.28-1.7-1.28-1.7-1.05-.72.08-.71.08-.71 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.56-.29-5.25-1.28-5.25-5.7 0-1.26.45-2.29 1.18-3.1-.12-.29-.51-1.47.11-3.06 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.62 1.59.23 2.77.11 3.06.73.81 1.18 1.84 1.18 3.1 0 4.43-2.7 5.4-5.27 5.69.42.36.79 1.06.79 2.15v3.16c0 .31.21.68.8.56A11.5 11.5 0 0 0 12 .7Z"/></svg>
        GitHub
      </a>
      <a href="https://www.linkedin.com/in/thissidefarhan/" target="_blank" rel="noopener noreferrer">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path fillRule="evenodd" d="M3 1h18a2 2 0 0 1 2 2v18a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2ZM5.8 4a1.9 1.9 0 1 0 0 3.8 1.9 1.9 0 0 0 0-3.8ZM4.2 9.2V20h3.2V9.2Zm5.5 0V20h3.2v-5.4c0-1.5.3-2.8 2.1-2.8s1.8 1.6 1.8 2.9V20H20v-6c0-2.9-.6-5.1-4-5.1-1.5 0-2.6.8-3.1 1.7h-.1V9.2Z"/></svg>
        LinkedIn
      </a>
      <a href="/privacy.html" target="_blank" rel="noopener noreferrer">Privacy policy</a>
    </div>
    <div className="oc-disclaimer">© 2026 OnlyChance Grades · Independent student project · Unofficial CT-based estimates</div>
  </footer></div>
  {modal&&<Auth start={modal} close={()=>open(null)} success={s=>{login(s);open(null);window.scrollTo(0,0)}}/>}</>;
}
