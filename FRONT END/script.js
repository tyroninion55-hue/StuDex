/* ========== 1. STORAGE KEYS, HELPERS & DATE UTILITIES ========== */
/* localStorage keys, the ls wrapper, DOM shortcuts ($), id/escape helpers, date + time formatting */
const UK="studex.users",SK="studex.session",DK=e=>"studex.data."+e,TK="studex.theme";
const ls={get(k,d){try{const v=JSON.parse(localStorage.getItem(k));return v==null?d:v}catch(e){return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}};
const API_BASE=(location.protocol.startsWith("http")&&location.hostname=== "localhost"&&location.port!== "3000")?"http://localhost:3000":"";
const api={
 async call(path,method="GET",body){
  const r=await fetch(API_BASE+"/api"+path,{method,credentials:"include",headers:body?{"Content-Type":"application/json"}:undefined,body:body?JSON.stringify(body):undefined});
  let out={};try{out=await r.json()}catch(e){}
  if(!r.ok){const x=new Error(out.error||"The server couldn’t complete that request.");x.status=r.status;throw x}
  return out;
 }
};
let serverVersion=0,saveTimer=null,saveBusy=false,saveQueued=false;
async function syncSave(){
 if(!U||!D)return;
 if(saveBusy){saveQueued=true;return}
 saveBusy=true;
 try{const r=await api.call("/data","PUT",{data:D,version:serverVersion});serverVersion=r.version||serverVersion}
 catch(e){if(e.status===409){try{const r=await api.call("/data");const server=r.data||{tasks:[],entries:[],notifs:[]};const local=D||{tasks:[],entries:[],notifs:[]};const merge=(a,b)=>[...a,...b.filter(x=>!a.some(y=>y.id===x.id))];D={...server,tasks:merge(local.tasks||[],server.tasks||[]),entries:merge(local.entries||[],server.entries||[]),notifs:merge(local.notifs||[],server.notifs||[])};serverVersion=r.version||0;ls.set(DK(U),D);draw();await syncSave()}catch(_){} }}
 finally{saveBusy=false;if(saveQueued){saveQueued=false;syncSave()}}
}
const $=s=>document.querySelector(s),root=$("#root"),dlg=$("#dlg"),df=$("#df"),menu=$("#menu");
const pad=n=>String(n).padStart(2,"0"),iso=d=>d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate());
const pd=s=>{const[a,b,c]=s.split("-").map(Number);return new Date(a,b-1,c)};
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const uid=()=>Math.random().toString(36).slice(2,9);
const MON=["January","February","March","April","May","June","July","August","September","October","November","December"];
const fh=h=>pad(h%12||12)+" "+(h<12?"AM":"PM");
const ft=t=>{const[h,m]=t.split(":").map(Number);return(h%12||12)+":"+pad(m)+" "+(h<12?"AM":"PM")};
const longD=s=>{const d=pd(s);return MON[d.getMonth()]+" "+d.getDate()+", "+d.getFullYear()};
const td=()=>iso(new Date());
try{document.documentElement.dataset.theme=localStorage.getItem(TK)||"dark"}catch(e){document.documentElement.dataset.theme="dark"}


/* app state: U = user email, D = user data, sel = selected day, cur = calendar month, nt = notification tab */
let U=null,D=null,sel=td(),cur={y:0,m:0},filter="all",view="day",pf=null,nt="Months",mode="in",authView="faq";


/* ========== 2. LOGIN / SIGN UP ========== */
/* hash = password hashing | showAuth = login screen | submitAuth = form submit | login = start session */
async function hash(pw,salt){
 const enc=new TextEncoder(),k=await crypto.subtle.importKey("raw",enc.encode(pw),"PBKDF2",false,["deriveBits"]);
 const b=await crypto.subtle.deriveBits({name:"PBKDF2",salt:enc.encode(salt),iterations:100000,hash:"SHA-256"},k,256);
 return[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");
}
function showAuth(){
 if(authView=== "faq"){
  root.innerHTML=`<div class="auth auth-faq"><aside class="hero faq-hero reference-hero"><svg class="auth-topo auth-topo-left" id="faqTopoLeft" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true"></svg><div class="faq-hero-copy"><h1>Quick answers.<br>Then get to work.</h1><p>Everything new students ask before signing up.</p><button type="button" class="faq-skip" data-a="signin">Skip to sign in</button></div><small>© ${new Date().getFullYear()} Studex</small></aside>
  <section class="faq-panel reference-side"><svg class="auth-topo auth-topo-right" id="faqTopoRight" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true"></svg><div class="faq-wrap"><h2>Before you sign in</h2><p class="faq-sub">Tap a question to see the answer.</p>
  <div class="faq-search"><input id="faqSearch" type="search" placeholder="Search questions" aria-label="Search questions"></div>
  <div class="faq-chips"><button type="button" class="faq-chip on" data-fq="all">All</button><button type="button" class="faq-chip" data-fq="start">Getting started</button><button type="button" class="faq-chip" data-fq="features">Features</button><button type="button" class="faq-chip" data-fq="account">Account and privacy</button></div>
  <div id="faqList"></div><p id="faqEmpty" class="faq-empty">No matches. Try a different word.</p>
  <div class="faq-cta"><div><strong>Ready to start?</strong><span>Sign in to open your planner.</span></div><button type="button" class="faq-go" data-a="signin">Continue to sign in</button></div></div></section></div>`;
  setupFaq();makeAuthTopo("faqTopoLeft",function(x,y){return Math.sin(x*5.1+1.3)*Math.cos(y*4.3)+.6*Math.sin((x+y)*7.7+2)+.45*Math.cos(x*11-y*6+.5)+1.6*Math.exp(-(Math.pow(x-.72,2)+Math.pow(y-.3,2))/.05)+1.4*Math.exp(-(Math.pow(x-.2,2)+Math.pow(y-.78,2))/.07)},18);makeAuthTopo("faqTopoRight",function(x,y){return Math.sin(x*4.2+.4)*Math.cos(y*5.6+1)+.55*Math.sin((x-y)*6.3+1.1)+.4*Math.cos(x*9+y*7)+1.7*Math.exp(-(Math.pow(x-.15,2)+Math.pow(y-.2,2))/.06)+1.5*Math.exp(-(Math.pow(x-.85,2)+Math.pow(y-.82,2))/.07)},16);return;
 }
 const up=mode=== "up";
 root.innerHTML=`<div class="auth auth-reference"><aside class="hero reference-hero"><svg class="auth-topo auth-topo-left" id="authTopoLeft" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true"></svg><div class="reference-center"><h1 class="reference-word" aria-label="Studex"><span>S</span><span>t</span><span>u</span><span>d</span><span>e</span><span>x</span></h1><h2>Plan <i></i> Study <i></i> Achieve</h2><p>Your Goals. Your Schedule. Your Success.</p></div><small>© ${new Date().getFullYear()} Studex</small></aside>
 <section class="fp reference-side"><svg class="auth-topo auth-topo-right" id="authTopoRight" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true"></svg><form id="af" novalidate><div><h2>${up?"Create your account":"Welcome back"}</h2><p>${up?"Start planning in under a minute.":"Sign in to continue."}</p></div>
 ${up?`<div><label for="nm">Name</label><input id="nm" name="name" autocomplete="name" placeholder="Your name"></div>`:""}
 <div><label for="em">Email</label><input id="em" name="email" type="email" required autocomplete="email" placeholder="you@example.com"></div>
 <div><div class="lr"><label for="pw">Password</label>${up?"":`<button type="button" class="lk" data-a="forgot">Forgot?</button>`}</div>
 <div class="pw"><input id="pw" name="pw" type="password" required autocomplete="${up?"new-password":"current-password"}" placeholder="${up?"At least 8 characters":"Your password"}"><button type="button" data-a="show">Show</button></div></div>
 <div class="err" id="err" role="alert"></div><button class="pri">${up?"Create account":"Sign in"}</button>
 <p class="sw">${up?"Already have an account?":"New here?"} <button type="button" class="lk" data-a="swap">${up?"Sign in":"Create an account"}</button></p><p class="faq-back"><button type="button" class="lk" data-a="faq">← Back to frequently asked questions</button></p></form></section></div>`;
 $("#af").addEventListener("submit",submitAuth);
 makeAuthTopo("authTopoLeft",function(x,y){return Math.sin(x*5.1+1.3)*Math.cos(y*4.3)+.6*Math.sin((x+y)*7.7+2)+.45*Math.cos(x*11-y*6+.5)+1.6*Math.exp(-(Math.pow(x-.72,2)+Math.pow(y-.3,2))/.05)+1.4*Math.exp(-(Math.pow(x-.2,2)+Math.pow(y-.78,2))/.07)},18);
 makeAuthTopo("authTopoRight",function(x,y){return Math.sin(x*4.2+.4)*Math.cos(y*5.6+1)+.55*Math.sin((x-y)*6.3+1.1)+.4*Math.cos(x*9+y*7)+1.7*Math.exp(-(Math.pow(x-.15,2)+Math.pow(y-.2,2))/.06)+1.5*Math.exp(-(Math.pow(x-.85,2)+Math.pow(y-.82,2))/.07)},16);
}
function makeAuthTopo(id,h,L){
 const N=110,svg=document.getElementById(id);if(!svg)return;svg.innerHTML="";
 const g=[],values=[];let min=9,max=-9;
 for(let j=0;j<=N;j++){g[j]=[];for(let i=0;i<=N;i++){const v=h(i/N,j/N);g[j][i]=v;values.push(v);if(v<min)min=v;if(v>max)max=v}}
 const S=1000/N,lerp=(l,a,b)=>(l-a)/(b-a);
 for(let k=1;k<=L;k++){const lv=min+(max-min)*k/(L+1);let d="";
  for(let j=0;j<N;j++)for(let i=0;i<N;i++){const a=g[j][i],b=g[j][i+1],c=g[j+1][i+1],e=g[j+1][i],x0=i*S,y0=j*S,x1=x0+S,y1=y0+S;
   const T=[x0+S*lerp(lv,a,b),y0],R=[x1,y0+S*lerp(lv,b,c)],B=[x0+S*lerp(lv,e,c),y1],Lf=[x0,y0+S*lerp(lv,a,e)],ci=(a>lv?8:0)+(b>lv?4:0)+(c>lv?2:0)+(e>lv?1:0);let s=[];
   switch(ci){case 1:case 14:s=[[Lf,B]];break;case 2:case 13:s=[[B,R]];break;case 3:case 12:s=[[Lf,R]];break;case 4:case 11:s=[[T,R]];break;case 5:s=[[T,R],[Lf,B]];break;case 6:case 9:s=[[T,B]];break;case 7:case 8:s=[[T,Lf]];break;case 10:s=[[T,Lf],[B,R]];break}
   s.forEach(q=>d+=`M${q[0][0].toFixed(1)} ${q[0][1].toFixed(1)}L${q[1][0].toFixed(1)} ${q[1][1].toFixed(1)}`)
  }
  const p=document.createElementNS("http://www.w3.org/2000/svg","path");p.setAttribute("d",d);p.setAttribute("class",k%4===0?"major":"minor");svg.appendChild(p)
 }
}
const FAQS=[
 {cat:"start",q:"What is Studex?",a:"Studex is a study planner for students. Keep your schedule, assignments, and exam preparation in one place."},
 {cat:"start",q:"Is Studex free?",a:"Yes. Studex is free to use for planning, task tracking, reminders, and schedule syncing."},
 {cat:"start",q:"Who is it for?",a:"Middle school, high school, and college students, plus anyone studying independently."},
 {cat:"features",q:"Can it track assignments and deadlines?",a:"Yes. Add tasks with a date and time, set a priority, and Studex shows what is coming up."},
 {cat:"features",q:"Does it work on my phone?",a:"Yes. Studex adjusts to smaller screens and works in a modern phone browser."},
 {cat:"features",q:"Can I receive reminders?",a:"Yes. Enable browser alerts or configure SMS reminders from the reminders and sync panel."},
 {cat:"account",q:"Do I need an account?",a:"Yes. An account saves and syncs your tasks, notes, settings, and schedule history."},
 {cat:"account",q:"I forgot my password. What now?",a:"Passwords cannot be retrieved, but an administrator can reset your account password."},
 {cat:"account",q:"Is my data private?",a:"Your account information and planner data are protected. Do not share your password or account session."}
];
function setupFaq(){
 let cat="all";
 const render=()=>{const term=$("#faqSearch")?.value.trim().toLowerCase(),list=$("#faqList");if(!list)return;let shown=0;
  list.innerHTML=FAQS.map(f=>{const ok=(cat=== "all"||f.cat===cat)&&(!term||(f.q+" "+f.a).toLowerCase().includes(term));if(!ok)return"";shown++;return`<div class="faq-item"><button type="button" class="faq-q" aria-expanded="false"><span>${esc(f.q)}</span><b>+</b></button><div class="faq-a"><p>${esc(f.a)}</p></div></div>`}).join("");
  $("#faqEmpty").classList.toggle("show",shown===0);
 };
 render();
 $("#faqSearch")?.addEventListener("input",render);
 document.querySelectorAll(".faq-chip").forEach(b=>b.addEventListener("click",()=>{cat=b.dataset.fq;document.querySelectorAll(".faq-chip").forEach(x=>x.classList.toggle("on",x===b));render()}));
 $("#faqList")?.addEventListener("click",e=>{const b=e.target.closest(".faq-q");if(!b)return;const open=b.getAttribute("aria-expanded")==="true";document.querySelectorAll(".faq-q").forEach(x=>x.setAttribute("aria-expanded","false"));b.setAttribute("aria-expanded",open?"false":"true")});
}
const err=m=>{$("#err").textContent=m};
async function submitAuth(e){
 e.preventDefault();
 const f=new FormData(e.target),email=String(f.get("email")).trim().toLowerCase(),pw=String(f.get("pw")),name=String(f.get("name")||"").trim();
 if(!/^\S+@\S+\.\S+$/.test(email))return err("Enter a valid email address.");
 try{
  const r=await api.call(mode==="up"?"/signup":"/login","POST",mode==="up"?{email,password:pw,name}:{email,password:pw});
  U=r.user.email;D=r.data||seed();serverVersion=r.version||0;
  ls.set(SK,U);ls.set(DK(U),D);ls.set(UK,Object.assign(ls.get(UK,{}),{[U]:r.user}));
  login(U);
 }catch(x){return err(x.status===409&&mode==="up"?"An account with this email already exists.":x.message)}
}
function login(email){
 U=email;D=ls.get(DK(email),null)||seed();
 const n=new Date();sel=td();cur={y:n.getFullYear(),m:n.getMonth()};filter="all";view="day";pf=null;
 dueCheck();showApp();remindCheck();syncSave();
}
function seed(){
 return{tasks:[],entries:[],notifs:[]};
}

/* ========== 3. DATA, NOTIFICATIONS & TOASTS ========== */
/* save = write data | notify = add to Schedule updates | sysLog = add to System messages (bell) */
const save=()=>{ls.set(DK(U),D);gSchedule();clearTimeout(saveTimer);saveTimer=setTimeout(syncSave,400)};
const notify=t=>{D.notifs.unshift({id:uid(),text:t,ts:Date.now(),read:false})};
/* system alerts: pop-up only, kept out of the personal notification board */
const sysList=()=>D?(D.sys=D.sys||[]):[];
function sysLog(msg,kind){
 if(!D)return;const l=sysList();
 l.unshift({id:uid(),text:msg,kind:kind||"",ts:Date.now(),read:sysOpen});
 if(l.length>50)l.length=50;
 ls.set(DK(U),D);drawBadge();if(sysOpen)drawSys();
}


/* undoToast = pop-up with Undo button | toast = simple pop-up | dueCheck = adds overdue / due-soon notices */
function undoToast(msg,fn){
 const box=$("#toasts");if(!box)return;const d=D;
 const el=document.createElement("div");el.className="toast undo";
 el.innerHTML=`<div class="tx">${esc(msg)}</div><button class="ub">Undo</button><button aria-label="Dismiss">×</button>`;
 const gone=()=>{el.classList.add("out");setTimeout(()=>el.remove(),200)};
 el.querySelector(".ub").onclick=()=>{if(D===d)fn();gone()};
 el.querySelector('[aria-label="Dismiss"]').onclick=gone;
 box.appendChild(el);while(box.children.length>4)box.firstChild.remove();
 setTimeout(gone,7000);
}
function toast(msg,kind){
 sysLog(msg,kind);
 const box=$("#toasts");if(!box)return;
 const el=document.createElement("div");el.className="toast"+(kind?" t-"+kind:"");
 el.innerHTML=`<div class="tx"><small>System</small>${esc(msg)}</div><button aria-label="Dismiss">×</button>`;
 const gone=()=>{el.classList.add("out");setTimeout(()=>el.remove(),200)};
 el.querySelector("button").onclick=gone;box.appendChild(el);
 while(box.children.length>4)box.firstChild.remove();
 setTimeout(gone,kind==="err"?9000:5000);
}
function dueCheck(){
 const t0=td(),t1=iso(new Date(Date.now()+864e5));
 for(const t of D.tasks)if(t.status!=="done"&&!t.nd&&t.date<=t1){
  notify(t.date<t0?`“${t.title}” is overdue.`:`“${t.title}” is due ${t.date===t0?"today":"tomorrow"} at ${ft(t.time)}.`);t.nd=true}
 save();
}


/* ========== 4. APP SHELL (header, layout, icons) ========== */
/* ICON = svg icons | showApp = builds the page | draw = redraws every panel */
const ICON={bell:'<svg viewBox="0 0 24 24"><path d="M6 9a6 6 0 1 1 12 0c0 6 2 7 2 7H4s2-1 2-7zM10 20a2 2 0 0 0 4 0"/></svg>',
 hex:'<svg viewBox="0 0 24 24"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><circle cx="12" cy="12" r="2.5"/></svg>'};
function showApp(){
 const name=(ls.get(UK,{})[U]||{}).name||U;
 root.innerHTML=`<header class="hd"><div class="brand"><span class="logo">S</span><span class="word">Stu<em>Dex</em></span></div>
 <div class="search"><input id="q" placeholder="Search your tasks" aria-label="Search tasks" autocomplete="off"><div id="sr" class="sr" hidden></div></div>
 <button class="ib" data-a="bell" aria-label="System messages" aria-expanded="false" title="System messages">${ICON.bell}<i id="badge"></i></button>
 <button class="ib" data-a="theme" aria-label="Toggle light or dark theme">${ICON.hex}</button>
 <button class="av" data-a="avatar" aria-label="Account menu">${esc(name[0].toUpperCase())}</button></header>
 <main class="dash"><section><h1>Every task you complete is a <em>step closer</em> to your goals.</h1>
 <div class="top"><div class="stats" id="stats"></div><button class="addt" data-a="add">+<br>Add Task</button></div>
 <div class="col"><div class="panel" id="daily"></div><div class="panel" id="notifs"></div></div></section>
 <section class="col"><div class="panel" id="cal"></div><div class="panel" id="settings"></div></section></main>
 <footer class="foot"><div class="fb"><span class="logo sm">S</span><div><b>Stu<em>Dex</em></b><small>Plan • Study • Achieve</small></div></div>
 <p>Your tasks are securely synced to your online account.</p><p>© ${new Date().getFullYear()} Studex</p></footer>`;
 draw();
}
function draw(){drawStats();drawMain();drawNotifs();drawCal()}

/* ========== 5. TASKS: stats, list views & projects ========== */
/* drawMain = main list / view | drawProjects = Projects view | drawStats = the 3 counters */
const VT={all:"All Tasks",ongoing:"Ongoing Tasks",done:"Completed Tasks",projects:"Projects"};
function mainHead(title,sub){return`<div class="ph"><h2>${esc(title)}</h2><span class="d">${esc(sub||"")}</span><button class="small" data-a="back">← Daily view</button></div>`}
function drawMain(){
 if(view==="day")return drawDaily();
 if(view==="projects"&&!pf)return drawProjects();
 const list=D.tasks.filter(t=>(view==="ongoing"||view==="done"?t.status===view:true)&&(!pf||(t.project||"No project")===pf)).sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time));
 let h="",last="";
 for(const t of list){if(t.date!==last){last=t.date;h+=`<div class="dh">${t.date===td()?"Today · ":""}${longD(t.date)}</div>`}h+=`<div class="stack" style="margin-bottom:6px">${taskHTML(t)}</div>`}
 $("#daily").innerHTML=mainHead(pf||VT[view],list.length+" task"+(list.length===1?"":"s"))+(pf?`<button class="small" data-a="view" data-v="projects" style="margin-bottom:8px">← All projects</button>`:"")+(h||`<div class="none">No ${view==="all"||view==="projects"?"":VT[view].toLowerCase()+" "}tasks here yet.</div>`)+`<div class="row" style="justify-content:flex-end;margin-top:12px"><button class="addt" data-a="add">+ Add Task</button></div>`;
}
function drawProjects(){
 const m={};D.tasks.forEach(t=>{const p=t.project||"No project";(m[p]=m[p]||[]).push(t)});
 const rows=Object.entries(m).sort((a,b)=>a[0].localeCompare(b[0])).map(([p,ts])=>{const d=ts.filter(t=>t.status==="done").length,pc=Math.round(d/ts.length*100);
  return`<button class="pj" data-a="proj" data-p="${esc(p)}"><b>${esc(p)}</b><small>${d}/${ts.length} done · ${pc}%</small><div class="bar"><i style="width:${pc}%"></i></div></button>`}).join("");
 $("#daily").innerHTML=mainHead("Projects",Object.keys(m).length+" total")+(rows||`<div class="none">No projects yet. Add a task with a project name.</div>`)+`<div class="row" style="justify-content:flex-end;margin-top:12px"><button class="addt" data-a="add">+ Add Task</button></div>`;
}
function drawStats(){
 const T=D.tasks,proj=new Set(T.map(t=>t.project).filter(Boolean)).size;
 const items=[["all","Total Tasks",T.length],["ongoing","Ongoing Tasks",T.filter(t=>t.status==="ongoing").length],["done","Completed Tasks",T.filter(t=>t.status==="done").length]];
 $("#stats").innerHTML=items.map(([k,l,n])=>`<button class="stat" data-a="view" data-v="${k}" aria-pressed="${view===k}" title="${view===k?"Back to daily view":"Show "+l}"><b>${n}</b>${l}</button>`).join("");
}

/* ========== 6. TASK ROWS & DAILY TASKS PANEL ========== */
/* PRI = priority colors | taskHTML = one task row | drawDaily = hourly schedule for the selected day */
const PRI={high:["High","#F25C5C"],med:["Medium","#F5A524"],low:["Low","#2F9E44"]};
const pri=t=>PRI[t.priority]||PRI.med;
const priTag=t=>`<span class="pr" style="--c:${pri(t)[1]}"><i></i>${pri(t)[0]}</span>`;
function taskHTML(t){
 return`<div class="task ${t.status}"><div class="tt"><b>${esc(t.title)}</b><small>${ft(t.time)} · ${priTag(t)}${t.status==="ongoing"?" · Ongoing":""}</small></div>
 <button class="vd" data-a="viewtask" data-id="${t.id}">View Details</button><button class="kb" data-a="menu" data-id="${t.id}" aria-label="Actions for ${esc(t.title)}">⋮</button></div>`;
}
let lastSlotDay=null,lastSlotTop=0;
function scrollSlots(hrs){
 const box=$("#slots");if(!box)return;
 if(lastSlotDay===sel){box.scrollTop=lastSlotTop}
 else{
  const t=hrs.length?Math.min(...hrs):(sel===td()?new Date().getHours():9);
  const h=t>=9&&t<=12?9:t;
  const row=box.querySelector('[data-h="'+h+'"]');
  box.scrollTop=row?row.offsetTop:0;lastSlotDay=sel;
 }
 box.onscroll=()=>{lastSlotTop=box.scrollTop};
}
function drawDaily(){
 const list=D.tasks.filter(t=>t.date===sel&&(filter==="all"||t.status===filter));
 const hrs=list.map(t=>+t.time.slice(0,2));
 const lo=0,hi=23;
 let rows="";
 for(let h=lo;h<=hi;h++){
  const at=list.filter(t=>+t.time.slice(0,2)===h).sort((a,b)=>a.time.localeCompare(b.time));
  rows+=`<div class="slot" data-h="${h}"><span>${fh(h)}</span>${at.length?`<div class="stack">${at.map(taskHTML).join("")}</div>`:`<button class="empty" data-a="add" data-t="${pad(h)}:00">No task scheduled</button>`}</div>`;
 }
 $("#daily").innerHTML=`<div class="ph"><h2>Daily Tasks</h2><span class="d">${sel===td()?"<b class=\"tdy\">Today</b>, ":""}${longD(sel)}</span>
 <button class="nav" data-a="dprev" aria-label="Previous day">‹</button><button class="nav" data-a="dnext" aria-label="Next day">›</button></div><div class="slots" id="slots">${rows}</div>`;
 scrollSlots(hrs);
}

/* ========== 7. SYSTEM MESSAGES (bell popup) ========== */
/* drawBadge = bell count | drawSys = popup contents | openSys / closeSys = show / hide | box_pos = popup position */
let sysOpen=false;
function drawBadge(){const b=$("#badge");if(b)b.textContent=sysList().filter(n=>!n.read).length||""}
function drawSys(){
 const l=sysList(),box=$("#sysp"),un=l.filter(n=>!n.read).length;
 box.innerHTML=`<div class="sph"><div class="phi"><span class="ic2 sys">${SI.pulse}</span><div><h2>System messages</h2><small>Sync, export &amp; alert status</small></div></div><span class="pill ${un?"":"zero"}">${un} new</span>${l.length?`<button class="link" data-a="sysclear">Clear</button>`:""}</div>
 <div class="spl">${l.length?l.map(n=>`<div class="si ${n.read?"r":""} ${n.kind?"k-"+n.kind:""}"><i></i><span class="t">${esc(n.text)}<small>${new Date(n.ts).toLocaleString([], {month:"short",day:"numeric",hour:"numeric",minute:"2-digit"})}</small></span></div>`).join(""):`<div class="none">All quiet.<br>Sync, export and alert messages show up here.</div>`}</div>`;
}
function openSys(btn){
 sysOpen=true;drawSys();box_pos(btn);$("#sysp").hidden=false;btn.setAttribute("aria-expanded","true");
}
function closeSys(){
 if(!sysOpen)return;sysOpen=false;
 sysList().forEach(n=>n.read=true);ls.set(DK(U),D);
 $("#sysp").hidden=true;drawBadge();
 const b=document.querySelector('[data-a="bell"]');b&&b.setAttribute("aria-expanded","false");
}
function box_pos(btn){
 const r=btn.getBoundingClientRect(),el=$("#sysp"),w=Math.min(360,innerWidth-24);
 el.style.top=(r.bottom+8)+"px";el.style.width=w+"px";
 el.style.left=Math.max(12,Math.min(r.right-w,innerWidth-w-12))+"px";
}

/* ========== 8. SCHEDULE UPDATES PANEL ========== */
/* lists notifications with Day / Weeks / Months / All tabs */
function drawNotifs(){
 const AG={Day:864e5,Weeks:7*864e5,Months:31*864e5,All:Infinity},now=Date.now(),inT=(n,k)=>now-n.ts<=AG[k];
 const list=D.notifs.filter(n=>inT(n,nt)),un=D.notifs.filter(n=>!n.read).length,rd=D.notifs.length-un;
 drawBadge();
 $("#notifs").innerHTML=`<div class="ph"><div class="phi"><span class="ic2 sch">${SI.cal}</span><div><h2>Schedule updates</h2><small>Your tasks: due, added &amp; done</small></div></div><span class="pill ${un?"":"zero"}">${un} unread</span><button class="link" data-a="readall" ${un?"":"disabled"}>Mark all read</button><button class="link" data-a="clearread" ${rd?"":"disabled"}>Clear read${rd?` (${rd})`:""}</button></div>
 <div class="tabs">${["Day","Weeks","Months","All"].map(t=>`<button data-a="ntab" data-t="${t}" aria-pressed="${t===nt}">${t}<small>${D.notifs.filter(n=>inT(n,t)).length}</small></button>`).join("")}</div>
 <div class="nlist">${list.length?list.map(n=>`<button class="ni ${n.read?"r":""}" data-a="nread" data-id="${n.id}"><i></i><span class="t">${esc(n.text)}<small>${new Date(n.ts).toLocaleString([], {month:"short",day:"numeric",hour:"numeric",minute:"2-digit"})}</small></span></button>`).join(""):`<div class="none">No schedule updates in this period.</div>`}</div>`;
 drawSettings();
}

/* ========== 9. REMINDERS & SYNC PANEL ========== */
/* SI = panel icons | drawSettings = alerts, remind-me options, share + calendar cards */
const SI={
 bell:'<svg viewBox="0 0 24 24"><path d="M6 9a6 6 0 1 1 12 0c0 6 2 7 2 7H4s2-1 2-7zM10 20a2 2 0 0 0 4 0"/></svg>',
 send:'<svg viewBox="0 0 24 24"><path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/></svg>',
 down:'<svg viewBox="0 0 24 24"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>',
 pulse:'<svg viewBox="0 0 24 24"><path d="M3 12h4l3-8 4 16 3-8h4"/></svg>',
 cal:'<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M8 3v4M16 3v4M3.5 10h17"/></svg>'};
const LEAD_S={0:"On time",5:"5 min",10:"10 min",30:"30 min",60:"1 hour",1440:"1 day"};
function drawSettings(){
 const el=$("#settings");if(!el)return;
 const sup=canN(),native=sup&&Notification.permission=== "granted",on=!!st().alerts;
 const smsOn=!!st().sms;
 const smsLead=Number.isFinite(st().smsLead)?st().smsLead:10;
 const leadChips=LEADS.map(([v,l])=>`<button class="chip" data-a="smslead" data-v="${v}" aria-pressed="${smsLead===v}" title="${l}">${LEAD_S[v]||l}</button>`).join("");
 el.innerHTML=`<div class="ph"><h2>Reminders and sync</h2></div>
 <div class="alr ${on?"live":""}">
  <div class="ic">${SI.bell}</div>
  <div class="ht"><b>Browser alerts</b><small>${on?(native?"You’ll get a system alert before each task.":"On. Reminders pop up inside Studex."):"Get a text even when your browser is closed."}</small></div>
  <button class="btn2 ${on?"on":"pri2"}" data-a="alerts" aria-pressed="${on}">${on?"On ✓":"Enable"}</button>
  <div class="lead"><span>Remind me</span><div class="chips">${LEADS.map(([v,l])=>`<button class="chip" data-a="lead" data-v="${v}" aria-pressed="${st().lead===v}" title="${l}">${LEAD_S[v]||l}</button>`).join("")}</div></div>
 </div>
 <div class="smsr ${smsOn?"live":""}">
  <div class="ic">${SI.send}</div>
  <div class="ht"><b>SMS reminders</b><small>${smsOn?"Get a text before every task.":"Get a text even when your browser is closed."}</small></div>
  <button class="btn2 ${smsOn?"on":"pri2"}" data-a="smstoggle" aria-pressed="${smsOn}">${smsOn?"On ✓":"Enable"}</button>
  <div class="lead"><span>Remind me</span><div class="chips">${leadChips}</div></div>
  <div class="sms-phone"><label for="smsphone">Phone number</label><div class="pfield"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2A19.8 19.8 0 0 1 11.19 18a19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 1.1 3.18 2 2 0 0 1 3.09 1h3a2 2 0 0 1 2 1.72c.12.9.33 1.78.62 2.62a2 2 0 0 1-.45 2.11L7.03 8.68a16 16 0 0 0 6.29 6.29l1.23-1.23a2 2 0 0 1 2.11-.45c.84.29 1.72.5 2.62.62A2 2 0 0 1 22 16.92z"/></svg><input id="smsphone" type="tel" inputmode="tel" autocomplete="tel" value="${esc(st().phone||"")}" placeholder="+63 9XX XXX XXXX"><button type="button" class="test-sms" data-a="smstest"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/></svg><span>Send test</span></button></div></div>
  <div class="sms-foot"><span class="conn ${smsOn?"":"off"}"><i></i><b id="smsstate">${smsOn?"Connected":"Not connected"}</b></span><small id="sms-test-status" class="test-status" aria-live="polite"></small></div>
 </div>`;
}


/* ========== 10. CALENDAR PANEL ========== */
/* month grid + notes / assignments for the selected day */
function drawCal(){
 const first=new Date(cur.y,cur.m,1),n=new Date(cur.y,cur.m+1,0).getDate();
 let g=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map(d=>`<div class="wd">${d}</div>`).join("")+"<span></span>".repeat(first.getDay());
 for(let i=1;i<=n;i++){
  const ds=cur.y+"-"+pad(cur.m+1)+"-"+pad(i),has=D.tasks.some(t=>t.date===ds)||D.entries.some(e=>e.date===ds);
  g+=`<button class="day ${ds===sel?"sel":""} ${ds===td()?"today":""}" data-a="pick" data-d="${ds}" aria-label="${longD(ds)}">${i}${has?"<i></i>":""}</button>`;
 }
 const ents=D.entries.filter(e=>e.date===sel),tks=D.tasks.filter(t=>t.date===sel);
 $("#cal").innerHTML=`<div class="ch"><button class="nav" data-a="cprev" aria-label="Previous month">‹</button><h2>${MON[cur.m]} <em>${cur.y}</em></h2><button class="nav" data-a="cnext" aria-label="Next month">›</button></div>
 <div class="cal">${g}</div><div class="dayp"><h3>${longD(sel)}</h3>
 ${ents.map(e=>`<button class="ent" data-a="editent" data-id="${e.id}"><span><b>${esc(e.title)}</b>${e.text?`<small>${esc(e.text)}</small>`:""}</span><small>Note</small></button>`).join("")}
 ${tks.map(t=>`<button class="ent" data-a="edit" data-id="${t.id}"><span><b>${esc(t.title)}</b><small>${ft(t.time)}</small></span><small>${t.status==="done"?"Done":"Task"}</small></button>`).join("")}
 ${ents.length||tks.length?"":`<div class="row"><span style="color:var(--mut)">No notes or assignments for this day.</span></div>`}
 <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="addt" data-a="addent">+ Add Entry</button></div></div>`;
}


/* ========== 11. DIALOGS (add / edit task and entry) ========== */
/* openTask = task form | openEntry = notes / assignment form */
function openTask(id,pre={}){
 if(id){openTaskView(id);return}
 const t={title:"",priority:"med",date:sel,time:"09:00",status:"todo",notes:"",...pre};
 df.dataset.k="task";df.dataset.id="";
 df.innerHTML=`<h3>New task</h3>
 <label>Title<input name="title" required value=""></label>
 <div class="two"><label>Priority<select name="priority">${Object.entries(PRI).map(([v,[l]])=>`<option value="${v}" ${v===t.priority?"selected":""}>${l}</option>`).join("")}</select></label>
 <label>Status<select name="status">${[["todo","To do"],["ongoing","Ongoing"],["done","Done"]].map(([v,l])=>`<option value="${v}" ${t.status===v?"selected":""}>${l}</option>`).join("")}</select></label></div>
 <div class="two"><label>Date<input type="date" name="date" required value="${t.date}"></label><label>Time<input type="time" name="time" required value="${t.time}"></label></div>
 <label>Notes<textarea name="notes" rows="3"></textarea></label>
 <div class="acts"><button type="button" class="g" data-a="close">Cancel</button><button type="button" class="p" id="save-dialog-item">Save</button></div>`;
 dlg.showModal();
 $("#save-dialog-item")?.addEventListener("click",saveDialog);
}
function openTaskView(id){
 const t=D.tasks.find(x=>x.id===id);if(!t)return;
 const [priLabel,priColor]=pri(t),statusLabel=t.status=== "done"?"Done":t.status=== "ongoing"?"Ongoing":"To do";
 const d=pd(t.date),dateLabel=d.toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"});
 df.dataset.k="task-view";df.dataset.id=id;
 df.innerHTML=`<div class="td-head"><h3>Task details</h3></div>
 <div class="td-title">${esc(t.title)}</div>
 <div class="td-tags"><span class="td-priority"><i style="background:${priColor}"></i>${priLabel} priority</span><span class="td-status"><i></i>${statusLabel}</span></div>
 <div class="td-grid"><div><small>Date</small><b>${esc(dateLabel)}</b></div><div><small>Time</small><b>${esc(ft(t.time))}</b></div></div>
 <div class="td-notes"><small>Notes</small><p>${t.notes?esc(t.notes):"No notes for this task"}</p></div>
 <div class="td-actions"><button type="button" class="td-delete" data-a="deltask" data-id="${id}">Delete task</button><button type="button" class="td-close" data-a="close">Close</button><button type="button" class="td-primary" data-a="toggle-view" data-id="${id}">${t.status=== "done"?"Mark as to do":"Mark as done"}</button></div>`;
 dlg.showModal();
}
function openTaskEdit(id){
 const t=id?D.tasks.find(x=>x.id===id):null;if(!t)return;
 df.dataset.k="task";df.dataset.id=id;
 df.innerHTML=`<h3>Edit task</h3>
 <label>Title<input name="title" required value="${esc(t.title)}"></label>
 <div class="two"><label>Priority<select name="priority">${Object.entries(PRI).map(([v,[l]])=>`<option value="${v}" ${(t.priority||"med")===v?"selected":""}>${l}</option>`).join("")}</select></label>
 <label>Status<select name="status">${[["todo","To do"],["ongoing","Ongoing"],["done","Done"]].map(([v,l])=>`<option value="${v}" ${t.status===v?"selected":""}>${l}</option>`).join("")}</select></label></div>
 <div class="two"><label>Date<input type="date" name="date" required value="${t.date}"></label><label>Time<input type="time" name="time" required value="${t.time}"></label></div>
 <label>Notes<textarea name="notes" rows="3">${esc(t.notes)}</textarea></label>
 <div class="acts"><button type="button" class="x" data-a="deltask" data-id="${id}">Delete</button><button type="button" class="g" data-a="close">Cancel</button><button type="button" class="p" id="save-dialog-item">Save</button></div>`;
 dlg.showModal();
 $("#save-dialog-item")?.addEventListener("click",saveDialog);
}
function openEntry(id){
 const e=id?D.entries.find(x=>x.id===id):null;if(id&&!e)return;
 df.dataset.k="entry";df.dataset.id=id||"";
 df.innerHTML=`<h3>${id?"Edit entry":"New entry"}</h3>
 <label>Title<input name="title" required value="${e?esc(e.title):""}" placeholder="Note or assignment"></label>
 <label>Date<input type="date" name="date" required value="${e?e.date:sel}"></label>
 <label>Details<textarea name="text" rows="3">${e?esc(e.text):""}</textarea></label>
 <div class="acts">${id?`<button type="button" class="x" data-a="delent" data-id="${id}">Delete</button>`:""}<button type="button" class="g" data-a="close">Cancel</button><button type="button" class="p" id="save-dialog-item">Save</button></div>`;
 dlg.showModal();
 $("#save-dialog-item")?.addEventListener("click",saveDialog);
}
function saveDialog(){
 if(!D||df.dataset.k==="sms")return;
 const f=Object.fromEntries(new FormData(df)),id=df.dataset.id;
 if(df.dataset.k==="task"){
  const t={title:String(f.title||"").trim(),priority:f.priority||"med",date:f.date||sel,time:f.time||"09:00",status:f.status||"todo",notes:String(f.notes||"").trim()};
  if(!t.title||!t.date||!t.time){toast("Add a title, date, and time before saving.","err");return}
  if(id){const o=D.tasks.find(x=>x.id===id);if(o&&o.status!=="done"&&t.status=== "done")notify(`You completed “${t.title}”. Nice work.`);if(o)Object.assign(o,t,{nd:o.date===t.date?o.nd:false})}
  else{D.tasks.push({id:uid(),...t});notify(`New task added: “${t.title}”.`)}
  sel=t.date;
 }else if(df.dataset.k==="entry"){
  const en={title:String(f.title||"").trim(),text:String(f.text||"").trim(),date:f.date||sel};
  if(!en.title||!en.date){toast("Add a title and date before saving.","err");return}
  if(id){const o=D.entries.find(x=>x.id===id);if(o)Object.assign(o,en)}else D.entries.push({id:uid(),...en});
  sel=en.date;
 }else return;
 const d=pd(sel);cur={y:d.getFullYear(),m:d.getMonth()};
 save();dlg.close();dueCheck();draw();syncSave();
}
df.addEventListener("submit",e=>{
 e.preventDefault();saveDialog();
});


/* ========== 12. CLICKS & KEYBOARD (all buttons) ========== */
/* setDay = move selected day | showMenu = task menu | the click handler runs every data-a action (toggle, deltask, readall ...) */
function setDay(delta){const d=pd(sel);d.setDate(d.getDate()+delta);sel=iso(d);cur={y:d.getFullYear(),m:d.getMonth()};draw()}
function showMenu(btn,html){
 const r=btn.getBoundingClientRect();menu.innerHTML=html;menu.hidden=false;
 menu.style.top=Math.min(r.bottom+4,innerHeight-menu.offsetHeight-8)+"px";
 menu.style.left=Math.max(8,Math.min(r.right-menu.offsetWidth,innerWidth-menu.offsetWidth-8))+"px";
}
document.addEventListener("click",async ev=>{
 const el=ev.target.closest("[data-a]"),a=el&&el.dataset.a;
 if(!(a==="menu"||a==="avatar"))menu.hidden=true;
 if(sysOpen&&a!=="bell"&&!ev.target.closest("#sysp"))closeSys();
 if(!ev.target.closest(".search"))$("#sr")&&($("#sr").hidden=true);
 if(!a)return;
 const id=el.dataset.id,t=id&&D&&D.tasks.find(x=>x.id===id);
 switch(a){
  /* --- login screen buttons --- */
  case"signin":authView="login";showAuth();break;
  case"faq":authView="faq";showAuth();break;
  case"swap":mode=mode=== "in"?"up":"in";showAuth();break;
  case"show":{const i=$("#pw");i.type=i.type==="password"?"text":"password";el.textContent=i.type==="password"?"Show":"Hide";break}
  case"forgot":err("Password reset is handled by the server administrator. Contact the Studex administrator if you’ve forgotten your password.");break;
  /* --- header: theme, avatar menu, sign out --- */
  case"theme":{const r=document.documentElement,dark=r.dataset.theme!=="light";r.dataset.theme=dark?"light":"dark";try{localStorage.setItem(TK,r.dataset.theme)}catch(e){}break}
  case"avatar":{const u=ls.get(UK,{})[U]||{};showMenu(el,`<div>${esc(u.name||"")}<br>${esc(U)}</div><button data-a="out" class="dg">Sign out</button>`);break}
  case"out":closeSys();$("#toasts").innerHTML="";try{await api.call("/logout","POST");}catch(e){}try{localStorage.removeItem(SK)}catch(e){}U=D=null;mode="in";authView="faq";showAuth();break;
  /* --- System messages (bell) --- */
  case"bell":if(sysOpen)closeSys();else openSys(el);break;
  case"sysclear":D.sys=[];ls.set(DK(U),D);drawSys();drawBadge();break;
  /* --- task actions: add, edit, menu, done, ongoing, delete --- */
  case"add":openTask(null,el.dataset.t?{time:el.dataset.t}:{});break;
  case"edit":openTaskEdit(id);break;
  case"viewtask":openTaskView(id);break;
  case"toggle-view":if(t){if(t.status!=="done")notify(`You completed “${t.title}”. Nice work.`);t.status=t.status=== "done"?"todo":"done";save();dlg.close();draw()}break;
  case"close":dlg.close();break;
  case"menu":showMenu(el,`<button data-a="toggle" data-id="${id}">${t.status==="done"?"Mark as to do":"Mark as done"}</button>${t.status==="ongoing"?"":`<button data-a="ongo" data-id="${id}">Mark ongoing</button>`}<button data-a="edit" data-id="${id}">Edit</button><button data-a="deltask" data-id="${id}" class="dg">Delete</button>`);break;
  case"toggle":if(t.status!=="done")notify(`You completed “${t.title}”. Nice work.`);t.status=t.status==="done"?"todo":"done";save();draw();break;
  case"ongo":t.status="ongoing";save();draw();break;
  case"deltask":{
   if(!t)break;
   const i=D.tasks.findIndex(x=>x.id===id),queued=!!t.gs;
   if(queued)(D.gdel=D.gdel||[]).push(id);
   D.tasks.splice(i,1);sysLog(`Task deleted: “${t.title}”.`,"deleted");const nid=sysList()[0].id;
   save();dlg.open&&dlg.close();draw();
   undoToast(`Deleted “${t.title}”.`,()=>{
    D.tasks.splice(Math.min(i,D.tasks.length),0,{...t,gs:false,gh:""});
    D.gdel=(D.gdel||[]).filter(x=>x!==id);D.sys=sysList().filter(n=>n.id!==nid);drawBadge();if(sysOpen)drawSys();
    sel=t.date;const d=pd(sel);cur={y:d.getFullYear(),m:d.getMonth()};
    save();draw();
   });break}
   
  /* --- notes / assignment entries --- */
  case"addent":openEntry();break;
  case"editent":openEntry(id);break;
  case"delent":{
   const i=D.entries.findIndex(x=>x.id===id);if(i<0)break;
   const en=D.entries.splice(i,1)[0];save();dlg.close();draw();
   undoToast(`Deleted “${en.title}”.`,()=>{D.entries.splice(Math.min(i,D.entries.length),0,en);sel=en.date;const d=pd(sel);cur={y:d.getFullYear(),m:d.getMonth()};save();draw()});break}


  /* --- views, share, Google Calendar, alerts, .ics export --- */
  case"view":view=view===el.dataset.v&&!pf?"day":el.dataset.v;pf=null;draw();break;
  case"share":openShare();break;
  case"scopy":case"sshare":case"ssms":await sendAct(a);break;
  case"gcal":await gSync(true);break;
  case"gout":gOut();break;
  case"alerts":await toggleAlerts();break;
  case"lead":st().lead=+el.dataset.v;save();drawSettings();remindCheck();break;
  case"smslead":st().smsLead=+el.dataset.v;save();syncSave();drawSettings();break;
  case"smstoggle":{const phone=(($("#smsphone")?.value)||"").replace(/[\s()-]/g," ");if(!/^\+[0-9]{8,15}$/.test(phone))return toast("Enter a phone number in international format, like +639171234567.","err");const S=st();S.phone=phone;S.sms=!S.sms;S.tz=Intl.DateTimeFormat().resolvedOptions().timeZone;save();drawSettings();toast(S.sms?"SMS reminders enabled.":"SMS reminders disabled.",S.sms?"ok":"");break}
  case"smstest":{const phone=(($("#smsphone")?.value)||"").replace(/[\s()-]/g,"");const button=el.closest(".pfield")?.querySelector(".test-sms"),status=$("#sms-test-status");if(!/^\+[0-9]{8,15}$/.test(phone)){if(status){status.textContent="Enter a valid phone number.";status.className="test-status err"}return toast("Enter a valid international phone number first.","err")}const S=st();S.phone=phone;S.tz=Intl.DateTimeFormat().resolvedOptions().timeZone;save();if(button){button.disabled=true;button.innerHTML="Sending…"}try{await api.call("/sms/test","POST",{});if(button){button.classList.add("sent");button.innerHTML="<span>Sent ✓</span>"}if(status){status.textContent="Test SMS sent successfully.";status.className="test-status ok"}toast("Test SMS sent.","ok")}catch(e){if(button){button.classList.remove("sent");button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/></svg><span>Send test</span>'}if(status){status.textContent=e.message||"Couldn’t send test SMS.";status.className="test-status err"}toast(e.message||"TextBee could not send the test SMS.","err")}finally{if(button)button.disabled=false};break}
  case"ics":exportICS();break;
  case"back":view="day";pf=null;draw();break;
  case"proj":pf=el.dataset.p;draw();break;


  /* --- day + calendar navigation --- */
  case"dprev":setDay(-1);break;case"dnext":setDay(1);break;
  case"cprev":cur.m--;if(cur.m<0){cur.m=11;cur.y--}drawCal();break;
  case"cnext":cur.m++;if(cur.m>11){cur.m=0;cur.y++}drawCal();break;
  case"pick":sel=el.dataset.d;draw();break;


  /* --- Schedule updates: tabs, clear read, mark all read, search results --- */
  case"ntab":nt=el.dataset.t;drawNotifs();break;
  case"clearread":{
   const gone=D.notifs.filter(x=>x.read),n=gone.length;if(!n)break;
   D.notifs=D.notifs.filter(x=>!x.read);save();drawNotifs();
   undoToast(`Cleared ${n} read update${n===1?"":"s"}.`,()=>{D.notifs=[...D.notifs,...gone].sort((a,b)=>b.ts-a.ts);save();drawNotifs()});break}
  case"readall":D.notifs.forEach(n=>n.read=true);save();drawNotifs();break;
  case"nread":{const n=D.notifs.find(x=>x.id===id);n.read=true;save();drawNotifs();break}
  case"sr":{const x=D.tasks.find(q=>q.id===id);sel=x.date;const d=pd(sel);cur={y:d.getFullYear(),m:d.getMonth()};$("#sr").hidden=true;$("#q").value="";draw();openTask(id);break}
 }
});
document.addEventListener("input",e=>{
 if(e.target.id!=="q")return;
 const v=e.target.value.trim().toLowerCase(),box=$("#sr");
 if(!v){box.hidden=true;return}
 const hits=D.tasks.filter(t=>(t.title+" "+pri(t)[0]+" "+t.notes).toLowerCase().includes(v)).slice(0,6);
 box.innerHTML=hits.length?hits.map(t=>`<button data-a="sr" data-id="${t.id}"><b>${esc(t.title)}</b><br><small style="color:var(--mut)">${longD(t.date)} · ${pri(t)[0]} priority</small></button>`).join(""):`<div class="none">No matching tasks.</div>`;
 box.hidden=false;
});
document.addEventListener("keydown",e=>{if(e.key==="Escape"){menu.hidden=true;closeSys()}});
const s=ls.get(SK,null);
if(s){api.call("/me").then(r=>{U=r.user.email;D=r.data||seed();serverVersion=r.version||0;ls.set(DK(U),D);ls.set(UK,Object.assign(ls.get(UK,{}),{[U]:r.user}));login(U)}).catch(()=>{try{localStorage.removeItem(SK)}catch(e){}showAuth()})}else showAuth();

/* ========== 13. REMINDERS & CALENDAR FILE (.ics) ========== */
const LEADS=[[0,"At start time"],[5,"5 min before"],[10,"10 min before"],[30,"30 min before"],[60,"1 hour before"],[1440,"1 day before"]];
const st=()=>{if(!D)return{lead:10,smsLead:10,alerts:false,sms:false,phone:""};const S=D.set||(D.set={});S.lead=Number.isFinite(S.lead)?S.lead:10;S.smsLead=Number.isFinite(S.smsLead)?S.smsLead:S.lead;S.alerts=!!S.alerts;S.sms=!!S.sms;S.phone=String(S.phone||"");return S};
const canN=()=>"Notification" in window;
function startMs(t){const[h,m]=t.time.split(":").map(Number),d=pd(t.date);d.setHours(h,m,0,0);return d.getTime()}
function remindCheck(){
 if(!D)return;const S=st();if(!S.alerts)return;
 const native=canN()&&Notification.permission==="granted",now=Date.now();let ch=false;
 for(const t of D.tasks){if(t.status=== "done")continue;const s=startMs(t),key=t.date+t.time+S.lead;if(t.rk===key)continue;if(now>=s-S.lead*6e4&&now<=s+36e5){const body=`${t.title} · ${S.lead&&now<s?"starts at ":"scheduled "}${ft(t.time)} · ${pri(t)[0]} priority`;if(native){try{new Notification("Studex reminder",{body,tag:t.id})}catch(e){toast(body)}}else toast("Reminder: "+body);t.rk=key;ch=true}}
 if(ch)save();
}
async function toggleAlerts(){
 const S=st();if(S.alerts){S.alerts=false;save();drawNotifs();toast("Alerts turned off.");return}
 S.alerts=true;let p=canN()?Notification.permission:"unsupported";
 if(p=== "default"){try{p=await Notification.requestPermission()}catch(e){p="denied"}}
 if(p=== "granted"){try{new Notification("Studex alerts are on",{body:"You’ll be reminded while Studex is open."})}catch(e){}}else toast(location.protocol=== "file:"?"Alerts are on as in-app pop-ups. Open Studex from a web address for system notifications.":p=== "unsupported"?"Alerts are on as in-app pop-ups. Your browser doesn’t support system notifications.":"Alerts are on as in-app pop-ups. Allow notifications in browser site settings.","ok");save();drawNotifs();remindCheck();
}
function exportICS(){
 const S=st(),z=pad,f=ms=>{const d=new Date(ms);return d.getFullYear()+z(d.getMonth()+1)+z(d.getDate())+"T"+z(d.getHours())+z(d.getMinutes())+":00"};
 const dd=ds=>ds.replace(/-/g,""),e=x=>String(x||"").replace(/\\/g,"\\\\").replace(/;/g,"\\;").replace(/,/g,"\\,").replace(/\r?\n/g,"\\n"),stamp=new Date().toISOString().replace(/[-:]|\.\d{3}/g,""),L=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Studex//Reminders//EN","CALSCALE:GREGORIAN"];
 const tasks=D.tasks.filter(t=>t.status!== "done");
 for(const t of tasks){const s=startMs(t),mins=[...new Set([S.lead,0])];L.push("BEGIN:VEVENT","UID:"+t.id+"@studex","DTSTAMP:"+stamp,"DTSTART:"+f(s),"DTEND:"+f(s+18e5),"SUMMARY:"+e(t.title));const desc=["Priority: "+pri(t)[0],t.notes].filter(Boolean).join("\n");if(desc)L.push("DESCRIPTION:"+e(desc));for(const m of mins)L.push("BEGIN:VALARM","ACTION:DISPLAY","DESCRIPTION:"+e(t.title),"TRIGGER:"+(m?"-PT"+m+"M":"PT0M"),"END:VALARM");L.push("END:VEVENT")}
 L.push("END:VCALENDAR");const out=L.join("\r\n")+"\r\n",a=document.createElement("a");a.href=URL.createObjectURL(new Blob([out],{type:"text/calendar"}));a.download="studex-reminders.ics";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),2000);toast(`Exported ${tasks.length} task${tasks.length===1?"":"s"} to a calendar file.`,"ok");
}
setInterval(remindCheck,30000);

/* ========== 14. SEND SCHEDULE ========== */
const DOW=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
function schedText(r){const d0=r=== "sel"?pd(sel):new Date();if(r=== "tmrw")d0.setDate(d0.getDate()+1);const n=r=== "week"?7:1,out=[];for(let i=0;i<n;i++){const d=new Date(d0);d.setDate(d.getDate()+i);const ds=iso(d),lb=DOW[d.getDay()]+' '+MON[d.getMonth()].slice(0,3)+" "+d.getDate();const ts=D.tasks.filter(t=>t.date===ds&&t.status!== "done").sort((a,b)=>a.time.localeCompare(b.time));if(!ts.length){if(n===1)out.push(lb+": nothing scheduled");continue}out.push(lb,...ts.map(t=>`• ${ft(t.time)} ${t.title}${t.priority=== "high"?" (High priority)":""}`))}return "Studex schedule\n"+(out.length?out.join("\n"):"No tasks scheduled.")}
function openShare(){const S=st();df.dataset.k="sms";df.dataset.id="";df.innerHTML=`<h3>Send my schedule</h3><div class="two"><label>Phone number (optional)<input id="sph" type="tel" inputmode="tel" autocomplete="tel" value="${esc(S.phone||"")}" placeholder="+63 9XX XXX XXXX"></label><label>What to send<select id="srg"><option value="sel">Selected day</option><option value="today">Today</option><option value="tmrw">Tomorrow</option><option value="week">Next 7 days</option></select></label></div><label>Message<textarea id="smsg" rows="8">${esc(schedText("sel"))}</textarea></label><div class="err" id="sst" role="status" style="color:var(--mut)"></div><div class="acts"><button type="button" class="g" data-a="close">Close</button><button type="button" class="g" data-a="scopy">Copy</button>${navigator.share?`<button type="button" class="g" data-a="sshare">Share…</button>`:""}<button type="button" class="p" data-a="ssms">Text it</button></div>`;dlg.showModal()}
const sMsg=()=>$("#smsg").value,sNote=m=>{$("#sst").textContent=m};
async function sendAct(a){if(a=== "scopy"){try{await navigator.clipboard.writeText(sMsg());sNote("Copied.")}catch(e){$("#smsg").select();sNote("Press Ctrl+C to copy.")}}else if(a=== "sshare"){try{await navigator.share({text:sMsg()})}catch(e){}}else{const num=$("#sph").value.replace(/[^\d+]/g,""),message=sMsg();if(!/^\+\d{8,15}$/.test(num)){sNote("Enter a phone number in international format, like +639171234567.");return}st().phone=$("#sph").value.trim();syncSave();try{const r=await api.call("/sms/schedule","POST",{phone:num,message});if(r.status===201||r.ok){sNote("Schedule sent through TextBee.");return}}catch(e){if(e.status===501){location.href="sms:"+num+"?&body="+encodeURIComponent(message);sNote("TextBee isn’t set up. Opening your messaging app…");return}sNote(e.message||"TextBee could not send the schedule.")}}}

/* ========== 15. GOOGLE CALENDAR SYNC ========== */
const GK="studex.gcid",G={tok:null,exp:0,busy:false},gOK=()=>G.tok&&Date.now()<G.exp-6e4,gid=id=>"tsk"+id.replace(/[w-z]/g,c=>c.charCodeAt(0)-119),gMsg=m=>toast(m,"err");
function gLoad(){return new Promise((ok,no)=>{if(window.google&&google.accounts)return ok();const x=document.createElement("script");x.src="https://accounts.google.com/gsi/client";x.onload=ok;x.onerror=()=>no(new Error("Couldn’t load Google sign-in. Check your connection."));document.head.appendChild(x)})}
async function gAuth(){if(!/^https?:$/.test(location.protocol)){gMsg("Google sign-in needs HTTPS or localhost.");return false}let id=ls.get(GK,"");if(!id){id=(prompt("Paste your Google OAuth Client ID:")||"").trim();if(!id)return false;ls.set(GK,id)}try{await gLoad()}catch(e){gMsg(e.message);return false}return new Promise(res=>google.accounts.oauth2.initTokenClient({client_id:id,scope:"https://www.googleapis.com/auth/calendar.events",callback:r=>{if(r.error){gMsg("Google sign-in failed: "+r.error);return res(false)}G.tok=r.access_token;G.exp=Date.now()+(r.expires_in||3600)*1e3;res(true)},error_callback:()=>{gMsg("Google sign-in was closed or blocked.");res(false)}}).requestAccessToken({prompt:""}))}
function gEvent(t){const s=startMs(t),tz=Intl.DateTimeFormat().resolvedOptions().timeZone,L=ms=>{const d=new Date(ms);return iso(d)+"T"+pad(d.getHours())+":"+pad(d.getMinutes())+":00"};return{summary:t.title,description:["Priority: "+pri(t)[0],t.notes].filter(Boolean).join("\n"),start:{dateTime:L(s),timeZone:tz},end:{dateTime:L(s+18e5),timeZone:tz},reminders:{useDefault:false,overrides:[...new Set([st().lead,0])].map(m=>({method:"popup",minutes:m}))}}}
async function gApi(m,id,body){const r=await fetch("https://www.googleapis.com/calendar/v3/calendars/primary/events"+(id?"/"+id:""),{method:m,headers:{Authorization:"Bearer "+G.tok,"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined});if(r.status===401){G.tok=null;throw new Error("auth")}return r}
const gGone=r=>r.ok||r.status===404||r.status===410;
async function gSync(manual){if(G.busy||!gOK()){if(!manual||!(await gAuth()))return}G.busy=true;let n=0,bad=0;try{for(const t of D.tasks){const g=gid(t.id);if(t.status=== "done"){if(t.gs&&gGone(await gApi("DELETE",g))){t.gs=false;t.gh="";n++}continue}const b=gEvent(t),h=JSON.stringify(b);if(t.gs&&t.gh===h)continue;let r=await gApi("PUT",g,{...b,id:g,status:"confirmed"});if(r.status===404)r=await gApi("POST","",{...b,id:g});if(r.ok){t.gs=true;t.gh=h;n++}else bad++}for(const id of(D.gdel||[]).slice())if(gGone(await gApi("DELETE",gid(id)))){D.gdel=D.gdel.filter(x=>x!==id);n++}else bad++}catch(e){bad++;if(e.message=== "auth")toast("Google session expired. Click Sync now to reconnect.","err");else toast("Google Calendar sync failed. Check your connection.","err")}if(manual||bad)toast(`Google Calendar: ${n} change${n===1?"":"s"} synced${bad?`, ${bad} failed`:""}.`,bad?"err":"ok");save();G.busy=false;drawNotifs()}
let gT;function gSchedule(){if(G.busy||!gOK())return;clearTimeout(gT);gT=setTimeout(()=>gSync(false),1500)}
function gOut(){try{if(G.tok&&window.google)google.accounts.oauth2.revoke(G.tok)}catch(e){}G.tok=null;ls.set(GK,"");D.tasks.forEach(t=>{t.gs=false;t.gh=""});D.gdel=[];save();toast("Disconnected from Google Calendar. Events already created stay in your calendar.");drawNotifs()}

