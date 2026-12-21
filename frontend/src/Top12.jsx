import {useState,useEffect} from "react";
import "./top12.css";

export function ShareRank({request,token}){
 const [value,set]=useState(null),[busy,wait]=useState(false),[message,say]=useState("");
 useEffect(()=>{
  let active=true;
  request("top12/me",token).then(r=>{if(active)set(r.visible)}).catch(()=>{if(active)say("Unable to load sharing settings. Reopen Profile to retry.")});
  return ()=>{active=false};
 },[request,token]);
 async function change(){
  wait(true);
  try{
   const r=await request("top12/me",token,{visible:!value});
   set(r.visible);say(r.visible?"Sharing enabled. Only the highest 12 eligible estimates appear.":"Sharing disabled. Open pages refresh within a minute.");
  }catch{say("Could not confirm the change. Reopen Profile to check.")}
  finally{wait(false)}
 }
 return <div className="oc-share"><h3>Public Top 12</h3>
 <p>Anyone can see your full roll number and estimated GPA if you qualify. Provisional rankings exclude Maths. Once Maths qualifies, all five estimates are required. Sharing is optional. You can turn it off here at any time.</p>
 <button type="button" role="switch" aria-label="Share my roll number and estimated GPA publicly" aria-checked={value===true} disabled={busy||value===null} onClick={change}><i/>{value===null?"Checking setting…":value?"Public sharing on":"Public sharing off"}</button>
 <p role="status">{message}</p></div>;
}
export function Top12({request,login}){
 const [board,set]=useState(null),[retry,refresh]=useState(0);
 const rows=board && board.rows;
 const provisional=board?.provisional;
 useEffect(()=>{
  let active=true,timer;
  async function load(){
   try{
    const data=await request("top12/standings");
    const list=data.rows;
    if(typeof data.provisional!=="boolean")throw Error();
    if(!Array.isArray(list)||list.length>12)throw Error();
    if(active)set(data);
   }catch{if(active)set(false)}
   finally{if(active)timer=setTimeout(load,60000)}
  }
  load();
  return ()=>{active=false;clearTimeout(timer)};
 },[request,retry]);
 return <section className="panel oc-top" id="top12" aria-labelledby="top-title">
 <div className="ot-head"><div><div className="ot-batch">MCA 2026 · SEMESTER 1</div><h2 id="top-title">{provisional?"Provisional Top 12":"Top 12"} <span>{provisional?"— Excluding Maths":"by estimated GPA"}</span></h2></div>
 <small>{Array.isArray(rows)?"Updates every minute":"CT1 + CT2"}</small></div>
 <p>{provisional?"Estimated GPA uses both CTs in Python, DLCO, DSA and OS. Maths joins once enough students submit both scores and the totals vary.":board?"Based on both CTs in all five theory subjects.":""} Only students who choose to share appear here. Official CGPA may differ.</p>
 {rows===null?<p role="status">Loading rankings…</p>:rows===false?<p role="status">Rankings are unavailable. <button onClick={()=>refresh(retry+1)}>Retry</button></p>:rows.length===0?
 <div className="ot-empty"><strong>No eligible scores shared yet</strong><div>Turn on Public Top 12 in your profile. You need {provisional?"four estimates, excluding Maths":"all five theory estimates"} to qualify.</div></div>:
 <><table><thead><tr><th>Rank</th><th>Roll number</th><th>Est. GPA / 10</th></tr></thead>
 <tbody>{rows.map((r,i)=>{
 const rank=rows.findIndex(t=>t.estimate===r.estimate)+1;
 return <tr key={r.rollNumber}><td><b data-place={rank}>{rank}</b></td><td>{r.rollNumber}</td><td>{r.estimate.toFixed(2)}</td></tr>
 })}</tbody></table>
 {rows.length===12&&<div className="ot-mist" aria-hidden="true">{[1,2,3].map(i=><div key={i}><i/><i/><i/></div>)}</div>}</>}
 <div className="ot-foot"><span>CT estimates exclude labs, assignments and FAT. Ties share a rank and are ordered by roll number.</span>
 <button className="primary" onClick={login}>See my dashboard →</button></div>
 </section>
}
