"use strict";

const split=location.origin==="https://a274311525.github.io";
const apiRoot=split?"https://family-os-api.a274311525.cc.cd/api/":"/api/";
const appRoot=new URL("./",location.href);
const sessionKey="family-os:browser-session:v1";
let sessionToken="",authMode="login";
if(split){try{sessionToken=sessionStorage.getItem(sessionKey)||"";}catch{}}
function setSession(token){sessionToken=token||"";try{if(sessionToken)sessionStorage.setItem(sessionKey,sessionToken);else sessionStorage.removeItem(sessionKey);}catch{}}
async function networkFetch(url,options){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),15000);
  try{return await fetch(url,{...options,signal:controller.signal});}
  catch(e){throw Error(e?.name==="AbortError"?"连接服务器超时，请检查网络后重试":"无法连接家庭服务器，请检查网络后重试");}
  finally{clearTimeout(timer);}
}
async function browserAccount(mode,values={}){
  const headers={"content-type":"application/x-www-form-urlencoded"};
  if(sessionToken)headers.authorization="Bearer "+sessionToken;
  const r=await networkFetch(apiRoot+"browser/"+mode,{method:"POST",headers,body:new URLSearchParams(values),credentials:"omit",cache:"no-store"});
  const data=await r.json();
  if(!r.ok)throw Error(data.error||"账号操作失败");
  return data;
}
const app=document.querySelector("#app");
const nav=document.querySelector("#nav");
const edit=document.querySelector("#editor");
const notice=document.querySelector("#notice");
const toast=document.querySelector("#toast");
const kinds={task:"待办",chore:"家务",errand:"代办",parcel:"快递",child:"子女",vehicle:"车辆",bill:"缴费",anniversary:"纪念日",wish:"心愿",free:"空闲"};
const states={open:"待处理",doing:"进行中",done:"已完成"};
const parcelStates={open:"待收件",doing:"运输中",done:"已收件"};
const minute=60000;
const day=86400000;
let model={}, tab="today", filter="", groupMode="create", invite="", toastTimer, installPrompt, refreshBusy=false, setupError="", readySW;
const heard=new Set();
let reportForm;
const esc=x=>String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const selected=(actual,expected)=>actual===expected?" selected":"";
const opts=(values,choice)=>Object.entries(values).map(([value,label])=>'<option value="'+esc(value)+'"'+selected(value,choice)+'>'+esc(label)+'</option>').join("");
const mine=id=>model.members?.find(p=>p.user_id===id)?.name || "全家";
const zone=()=>model.family?.timezone||Intl.DateTimeFormat().resolvedOptions().timeZone||"Asia/Shanghai";
const notify=text=>{toast.textContent=text;toast.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.hidden=true,4200);};
const dt=(epoch,options)=>new Intl.DateTimeFormat("zh-CN",{timeZone:zone(),...options}).format(epoch);
function parts(epoch) {
  return Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:zone(),year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(epoch).map(({type,value})=>[type,value]));
}
function fieldsDate(epoch) {
  if(epoch==null)return {date:"",time:""};
  const p=parts(epoch);
  return {date:[p.year,p.month,p.day].join("-"),time:p.hour+":"+p.minute};
}
function instant(date,time) {
  const target=Date.parse(date+"T"+time+":00Z");
  if(!Number.isFinite(target))return null;
  let guess=target;
  for(let i=0;i<3;i++) {
    const p=fieldsDate(guess);
    guess+=target-Date.parse(p.date+"T"+p.time+":00Z");
  }
  const check=fieldsDate(guess);
  if(check.date!==date||check.time!==time)throw new Error("该时间在家庭时区内不存在，请选择其他时间");
  return guess;
}
function pretty(row) {
  if(row.at==null)return "未定日期";
  const date=dt(row.at,{month:"numeric",day:"numeric",weekday:"short"});
  return row.all_day ? date+" · 全天" : date+" "+dt(row.at,{hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
}
function active(row) {return row.status!=="done";}
function dueAt(row) {
  if(row.at==null)return Infinity;
  if(!row.all_day)return row.at;
  const tomorrow=new Date(Date.parse(pickDay(row.at)+"T12:00:00Z")+day).toISOString().slice(0,10);
  return instant(tomorrow,"00:00")-1;
}
function isLate(row,now=Date.now()) {return active(row)&&row.kind!=="free"&&dueAt(row)<now;}
function pickDay(e) {return fieldsDate(e).date;}
function nextDate(n) {
  const current=fieldsDate(Date.now()).date;
  return new Date(Date.parse(current+"T12:00:00Z")+n*day).toISOString().slice(0,10);
}
async function api(path,body) {
  const headers={};
  if(body!==undefined)headers["content-type"]="application/json";
  if(split&&sessionToken)headers.authorization="Bearer "+sessionToken;
  const response=await networkFetch(apiRoot+path,{method:body===undefined?"GET":"POST",headers,body:body===undefined?undefined:JSON.stringify(body),credentials:split?"omit":"same-origin",cache:"no-store"});
  let output;
  try {output=await response.json();} catch {throw new Error("站点暂未连接，请稍后刷新");}
  if(!response.ok)throw new Error(output.error||"请求失败，请重试");
  return output;
}
async function refresh(render=true) {
  if(refreshBusy)return;
  refreshBusy=true;
  try {
    const previous=model;
    const oldToken=sessionToken;
    const nextModel=await api("state");
    if(split&&oldToken!==sessionToken)return;
    model=nextModel;
    if(split&&!model.signedIn&&sessionToken)setSession("");
    setupError="";
    if(render && (JSON.stringify(previous)!==JSON.stringify(model) || !app.dataset.ready))show();
    if(model.family)checkReminders();
  } catch(error) {
    setupError=error.message;
    if(!app.dataset.ready)show();
  } finally {refreshBusy=false;}
}
function button(label,action,extra="",klass="ghost") {
  return '<button type="button" class="'+klass+'" data-action="'+action+'" '+extra+'>'+label+'</button>';
}
function item(row) {
  const late=isLate(row);
  const id='data-id="'+esc(row.id)+'"';
  const tags=row.kind==="parcel"?parcelStates:states;
  const canEdit=row.kind!=="free"||row.author===model.me.user_id||model.me.role==="owner";
  return '<article class="item '+(active(row)?"":"done")+'"><div class="row between"><span class="tag">'+kinds[row.kind]+'</span><span class="small '+(late?"late":"")+'">'+(late?"已逾期 · ":"")+tags[row.status]+'</span></div>'+
    '<h3>'+esc(row.title)+'</h3><div class="small">'+esc(pretty(row))+' · '+esc(mine(row.assignee))+
    (row.repeat==="none"?"":" · "+({daily:"每天",weekly:"每周",monthly:"每月",yearly:"每年"})[row.repeat])+'</div>'+
    (row.note?'<p>'+esc(row.note)+'</p>':"")+
    (row.kind==="wish"?match(row):"")+
    (canEdit?'<div class="actions">'+button("编辑","edit",id,"outline")+
    (row.status==="open"&&row.kind==="parcel"?button("运输中","doing",id):"")+
    (active(row)&&!["wish","free"].includes(row.kind)&&(!row.assignee||row.assignee===model.me.user_id)
      ?button(row.assignee?"取消认领":"认领","claim",id,"outline"):"")+
    button(active(row)?(row.kind==="parcel"?"确认收件":row.kind==="wish"?"已实现":"完成"):"恢复","status",id)+'</div>':"")+'</article>';
}
function items(rows,empty) {return rows.length?rows.map(item).join(""):'<p class="empty">'+empty+'</p>';}
function match(wish) {
  if(!active(wish)||wish.at==null)return "";
  const start=wish.at, end=start+(wish.all_day?1440:wish.minutes)*minute;
  const matching=model.entries.filter(row=>row.kind==="free"&&active(row)&&row.at!=null&&row.at<end&&row.at+row.minutes*minute>start)
    .map(row=>({id:row.assignee,start:Math.max(start,row.at),end:Math.min(end,row.at+row.minutes*minute)}))
    .filter(row=>row.end-row.start>=Math.min(wish.minutes,30)*minute);
  if(!matching.length)return '<p class="small">还没有成员登记重叠空闲</p>';
  const lines=[...new Set(matching.map(row=>mine(row.id)+" "+dt(row.start,{hour:"2-digit",minute:"2-digit",hourCycle:"h23"})+"–"+dt(row.end,{hour:"2-digit",minute:"2-digit",hourCycle:"h23"})))];
  return '<div class="match"><p>可同行 · '+esc(lines.join("、"))+'</p>'+button("约成待办","plan",'data-id="'+esc(wish.id)+'"')+'</div>';
}
function today() {
  const all=model.entries.filter(row=>row.kind!=="free"&&row.kind!=="wish"&&active(row));
  const date=pickDay(Date.now());
  const due=all.filter(row=>row.at!=null&&pickDay(row.at)===date);
  const late=all.filter(row=>isLate(row));
  const waiting=all.filter(row=>row.at==null);
  const soon=all.filter(row=>row.at!=null&&row.at>Date.now()&&pickDay(row.at)!==date).slice(0,5);
  return '<section class="hero"><p>'+esc(dt(Date.now(),{month:"long",day:"numeric",weekday:"long"}))+'</p><h1>'+esc(model.me.name)+'，今天好</h1><div class="stat-grid"><div class="stat"><strong>'+due.length+'</strong>今日安排</div><div class="stat"><strong>'+late.length+'</strong>已逾期</div><div class="stat"><strong>'+waiting.length+'</strong>未定日期</div></div>'+
    button("添加事项","new")+'</section>'+
    '<section class="stack section"><div class="row between"><h2>家庭简报</h2>'+button("整理消息","capture")+'</div>'+items([...new Map([...late,...due].map(row=>[row.id,row])).values()].slice(0,15),"今天没有到期事项")+'</section>'+
    '<section class="stack section"><h2>即将到期</h2>'+items(soon,"还没有排期")+'</section>';
}
function tasks() {
  const taskKinds=Object.fromEntries(Object.entries(kinds).filter(([key])=>key!=="wish"&&key!=="free"));
  return '<section class="stack"><div class="row between"><h1>家庭事项</h1>'+button("添加事项","new")+'</div>'+
    '<label>分类<select id="task-filter">'+opts({"":"全部事项",...taskKinds},filter)+'</select></label>'+
    items(model.entries.filter(row=>taskKinds[row.kind]&&(!filter||row.kind===filter)).sort((a,b)=>Number(active(b))-Number(active(a))),"还没有这类事项")+'</section>';
}
function wishes() {
  return '<section class="stack"><h1>心愿和空闲</h1><p class="dim">登记想去的地方和各自的空闲时间，找到可以一起出发的时段。</p><div class="actions">'+
    button("添加心愿","wish")+button("登记空闲","free")+'</div><h2>家庭心愿</h2>'+
    items(model.entries.filter(row=>row.kind==="wish"),"还没有心愿")+'<h2>成员空闲</h2>'+
    items(model.entries.filter(row=>row.kind==="free"),"还没有成员登记空闲")+'</section>';
}
function family() {
  const ios=/iPhone|iPad/.test(navigator.userAgent);
  const install=ios&&!navigator.standalone ? '<p class="small">iPhone 在 Safari 的分享菜单选择“添加到主屏幕”，再从主屏幕打开。</p>':"";
  return '<section class="stack"><h1>'+esc(model.family.name)+'</h1><div class="white stack"><h2>家庭成员</h2>'+
    model.members.map(person=>'<div class="row between"><span>'+esc(person.name)+'</span><span class="tag">'+(person.role==="owner"?"管理员":"成员")+'</span></div>').join("")+
    (model.me.role==="owner"?'<div class="actions">'+button(invite?"更新邀请码":"生成邀请码","rotate")+(invite?button("复制邀请","share"):"")+'</div>':"")+
    (invite?'<p class="invite">'+esc(invite)+'</p><p class="small">家人登录后粘贴邀请码。更新后旧码失效。</p>':"")+
    '</div><div class="white stack"><h2>安装与提醒</h2>'+install+
    (installPrompt?button("安装到主屏幕","install"):"")+
    '<p class="small">打开小家时会弹出到期提示。系统推送需要在每台手机单独授权。</p>'+
    (model.pushKey?'<div class="actions">'+button("开启手机通知","push")+button("发送测试通知","testPush")+button("关闭本机推送","clearPush","", "outline")+'</div>':'<p class="small">当前可使用网页内提醒。</p>')+
    '</div><div class="white stack"><h2>数据与账号</h2><p class="small">家庭时区 · '+esc(model.family.timezone)+'</p><div class="actions">'+
    button("导出 JSON","export")+button("导入备份","import")+
    (split?button("退出登录","logout"):'<a class="button ghost" href="/account/logout" target="_top">退出登录</a>')+'</div><input id="backup" type="file" accept=".json,application/json" hidden></div></section>';
}
function welcome() {
  if(split){
    const register=authMode==="register";
    return '<section class="stack"><div class="hero"><p>FAMILY OS</p><h1>家里的事，<br>一起安排。</h1><p>和家人共享待办、心愿、空闲时间和到期提醒。</p></div><form id="auth-form" class="white stack"><h2>'+(register?"创建账号":"登录我的小家")+'</h2><label>账号<input name="username" autocomplete="username" required minlength="3" maxlength="40"></label><label>密码<input name="password" type="password" autocomplete="'+(register?"new-password":"current-password")+'" required minlength="6" maxlength="128"></label><button type="submit">'+(register?"注册":"登录")+'</button>'+button(register?"已有账号，登录":"没有账号，注册","auth-switch")+'<p role="alert" class="inline-error"></p></form></section>';
  }
  return '<section class="hero"><p>FAMILY OS</p><h1>家里的事，<br>一起安排。</h1><p>和家人共享待办、心愿、空闲时间和到期提醒。</p><a class="button" target="_top" href="/account/login">登录或注册</a></section>';
}
function onboarding() {
  const preset=new URLSearchParams(location.search).get("invite")||"";
  const create=groupMode==="create";
  return '<section class="stack"><h1>设置你的小家</h1><div class="actions">'+button("创建家庭","switch",'data-mode="create"',create?"":"ghost")+
    button("加入家庭","switch",'data-mode="join"',create?"ghost":"")+'</div><form id="onboarding" class="white stack"><label>你的称呼<input name="display" maxlength="32" required placeholder="例如 妈妈"></label>'+
    (create?'<label>家庭名<input name="name" maxlength="48" required placeholder="例如 我们的小家"></label>':'<label>邀请码<input name="invite" value="'+esc(preset)+'" required autocomplete="off"></label>')+
    '<button type="submit">'+(create?"创建家庭":"加入家庭")+'</button><p role="alert" class="inline-error"></p></form>'+(split?button("退出登录","logout"):"")+'</section>';
}
function show() {
  app.dataset.ready="1";
  nav.hidden=!model.family;
  document.querySelector("#top-label").textContent=model.family?.name||"Family OS";
  for(const btn of nav.querySelectorAll("button")) {
    if(btn.dataset.tab===tab)btn.setAttribute("aria-current","page");else btn.removeAttribute("aria-current");
  }
  app.innerHTML=setupError&&!model.signedIn?'<section class="stack"><p class="empty">'+esc(setupError)+'</p>'+button("重试","reload")+(split?'<a class="button ghost" href="https://family-os-api.a274311525.cc.cd/api/health" target="_blank" rel="noopener noreferrer">检查服务器连接</a>':'')+'</section>': 
    !model.signedIn?welcome():!model.family?onboarding():({today,tasks,wishes,family})[tab]();
}
function formRow(row={}) {
  const current=fieldsDate(row.at);
  return '<form id="entry-form" class="stack" data-id="'+esc(row.id)+'" data-version="'+esc(row.version)+'"><div class="row between"><h2>'+(row.id?"编辑事项":"添加事项")+'</h2>'+button("关闭","close")+'</div>'+
    '<label>事项<input name="title" maxlength="120" required value="'+esc(row.title)+'"></label>'+
    '<div class="grid"><label>分类<select name="kind">'+opts(kinds,row.kind||"task")+'</select></label>'+
    '<label>负责人<select name="assignee">'+opts({"":"全家",...Object.fromEntries(model.members.map(p=>[p.user_id,p.name]))},row.assignee||"")+'</select></label></div>'+
    '<div class="grid"><label>日期<input name="date" type="date" value="'+current.date+'"></label>'+
    '<label>时间<input name="time" type="time" value="'+(row.all_day?"":current.time)+'"></label></div>'+
    '<div class="grid"><label>时长<select name="minutes">'+opts({"15":"15 分钟","30":"30 分钟","60":"1 小时","90":"1.5 小时","120":"2 小时","180":"3 小时","240":"4 小时","480":"8 小时"},String(row.minutes||60))+'</select></label>'+
    '<label>重复<select name="repeat">'+opts({none:"不重复",daily:"每天",weekly:"每周",monthly:"每月",yearly:"每年"},row.repeat||"none")+'</select></label></div>'+
    '<div class="grid"><label>提醒<select name="lead">'+opts({"-1":"关闭","0":"到点提醒","15":"提前 15 分钟","60":"提前 1 小时","1440":"提前 1 天","10080":"提前 1 周"},String(row.lead??0))+'</select></label>'+
    '<label>状态<select name="status">'+opts(row.kind==="parcel"?parcelStates:states,row.status||"open")+'</select></label></div>'+
    '<label>备注<textarea name="note" rows="3" maxlength="1500">'+esc(row.note)+'</textarea></label>'+
    '<p class="small">仅填日期时，按家庭时区当天 09:00 提醒。登记空闲时间需填写具体时刻。</p>'+
    '<div class="actions"><button type="submit">保存事项</button>'+(row.id?button("删除事项","delete",'data-id="'+esc(row.id)+'"',"danger"):"")+'</div><p role="alert" class="inline-error"></p></form>';
}
function openForm(row={}) {
  edit.innerHTML=formRow(row);
  edit.showModal();
}
function capture() {
  edit.innerHTML='<form id="capture-form" class="stack"><div class="row between"><h2>整理消息</h2>'+button("关闭","close")+
    '</div><label>粘贴家庭或老师发来的文字<textarea rows="6" name="text" required maxlength="5000" placeholder="明天 19:30 检查数学作业&#10;周五交物业费"></textarea></label><p class="small">自动识别每行的常见事务、日期和时间。请核对后保存。</p><button type="submit">生成待办草稿</button><p role="alert" class="inline-error"></p></form>';
  edit.showModal();
}
function parseNotes(text) {
  return text.split(/\n+/).map(line=>line.trim()).filter(Boolean).slice(0,25).map(line=>{
    let date="";
    const explicit=line.match(/(20\d{2})[-/年](\d{1,2})[-/月](\d{1,2})/);
    const chinese=line.match(/([今明后])天/);
    const week=line.match(/(?:下|本|这)?(?:周|星期)([一二三四五六日天])/);
    if(explicit)date=explicit[1]+"-"+explicit[2].padStart(2,"0")+"-"+explicit[3].padStart(2,"0");
    else if(chinese)date=nextDate("今明后".indexOf(chinese[1]));
    else if(week) {
      const weekday=new Date(nextDate(0)+"T12:00:00Z").getUTCDay()||7;
      const wanted="一二三四五六日".indexOf(week[1].replace("天","日"))+1;
      const delta=wanted-weekday;
      date=nextDate(week[0][0]==="下"?delta+7:/^[本这]/.test(week[0])?delta:delta<0?delta+7:delta);
    }
    const clock=line.match(/(凌晨|早上|上午|中午|下午|晚上)?\s*(\d{1,2})(?::(\d{2})|[点时](?:(\d{1,2})分?|([半]))?)/);
    let time="";
    if(clock) {
      let hour=Number(clock[2]), minutes=Number(clock[3]||clock[4]||(clock[5]?30:0));
      if(/下午|晚上/.test(clock[1]||"")&&hour<12)hour+=12;
      if(hour<24&&minutes<60)time=String(hour).padStart(2,"0")+":"+String(minutes).padStart(2,"0");
    }
    const kind=/物业|缴费|燃气|水费|电费/.test(line)?"bill":/车险|保养|年检/.test(line)?"vehicle":
      /作业|考试|体检|老师|家长会/.test(line)?"child":/快递|取件|包裹/.test(line)?"parcel":
      /纪念日|生日/.test(line)?"anniversary":/拖地|扫地|洗衣|买菜/.test(line)?"chore":"task";
    return {title:line.slice(0,120),note:line.slice(0,1500),kind,at:date?instant(date,time||"09:00"):null,all_day:!time,lead:0,minutes:60,repeat:"none",status:"open",assignee:""};
  });
}
function checkReminders() {
  if(document.hidden||notice.open||edit.open)return;
  const time=Date.now();
  const due=model.entries.filter(row=>active(row)&&row.kind!=="free"&&row.at!=null&&row.lead>=0&&
    (!row.assignee||row.assignee===model.me.user_id)&&row.at-row.lead*minute<=time&&dueAt(row)>time-7*day);
  const pending=due.filter(row=>!heard.has(row.id+":"+row.at));
  if(!pending.length)return;
  for(const row of pending)heard.add(row.id+":"+row.at);
  notice.innerHTML='<div class="stack"><h2>家庭提醒</h2>'+pending.slice(0,20).map(row=>'<p>'+esc(row.title)+' · '+esc(pretty(row))+'</p>').join("")+
    button("知道了","dismiss")+'</div>';
  notice.showModal();
}
async function registration() {
  if(!readySW)throw new Error("请使用支持 PWA 的浏览器");
  const ready=await readySW;
  if(!ready)throw new Error("页面服务未启动，请刷新后重试");
  return ready;
}
async function push(action) {
  if(!("Notification" in window))throw new Error("请在支持通知的手机浏览器中打开，iPhone 先添加到主屏幕");
  const registrationPromise=registration();
  if(action==="push"&&await Notification.requestPermission()!=="granted")throw new Error("通知权限未开启，请在浏览器或系统设置允许通知");
  const reg=await registrationPromise;
  const subscription=await reg.pushManager.getSubscription();
  if(action==="push") {
    const value=subscription||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:model.pushKey});
    await api("push/subscribe",value.toJSON());
    notify("本机已订阅");
  } else if(!subscription) throw new Error("本机还没有开启通知");
  else if(action==="testPush") {
    await api("push/test",{endpoint:subscription.endpoint});
    notify("测试通知已交给推送服务");
  } else {
    await api("push/unsubscribe",{endpoint:subscription.endpoint});
    await subscription.unsubscribe();
    notify("已关闭本机通知");
  }
}
async function importBackup(input) {
  if(!input.files.length)return;
  try {
    const saved=JSON.parse(await input.files[0].text());
    if(saved.format!=="family-os/1")throw new Error("请选择由我的小家导出的 JSON");
    await busy(input,async()=>{
      const result=await api("import",{entries:saved.entries});
      notify("已导入 "+result.imported+" 条");
      await refresh();
    });
  } catch(error){notify(error.message);}
  finally{input.value="";}
}
function backup() {
  const payload={format:"family-os/1",exportedAt:new Date().toISOString(),family:model.family,
    members:model.members.map(({user_id,name,role})=>({reference:user_id,name,role})),entries:model.entries};
  const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:"application/json"}));
  const link=document.createElement("a");
  link.href=url;
  link.download="family-os-"+nextDate(0)+".json";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function busy(element,work) {
  if(element?.disabled)return;
  if(element)element.disabled=true;
  try{await work();}
  finally{if(element)element.disabled=false;}
}
document.addEventListener("click",event=>{
  const el=event.target.closest("button");
  if(!el)return;
  if(el.dataset.tab) {tab=el.dataset.tab;show();app.focus();return;}
  const action=el.dataset.action;
  if(!action)return;
  event.preventDefault();
  const row=model.entries?.find(entry=>entry.id===el.dataset.id);
  busy(el,async()=>{
    if(action==="auth-switch"){authMode=authMode==="login"?"register":"login";show();return;}
    if(action==="logout"){await browserAccount("logout");setSession("");model={};invite="";tab="today";show();await refresh();return;}
    if(action==="reload"){app.removeAttribute("data-ready");await refresh();return;}
    if(action==="switch"){groupMode=el.dataset.mode;show();return;}
    if(action==="close"){edit.close();return;}
    if(action==="dismiss"){notice.close();return;}
    if(action==="capture"){capture();return;}
    if(action==="install"&&installPrompt){await installPrompt.prompt();installPrompt=null;show();return;}
    if(action==="export"){backup();return;}
    if(action==="import"){document.querySelector("#backup").click();return;}
    if(action==="new"||action==="wish"||action==="free"){openForm({kind:action==="new"?"task":action});return;}
    if(action==="edit"&&row){openForm(row);return;}
    if(action==="plan"&&row){openForm({...row,id:null,kind:"task",title:"家庭出行 · "+row.title,status:"open"});return;}
    if(action==="claim"){
      await api("entries/"+row.id+"/claim",{version:row.version});
      await refresh();
    }
    if(action==="status"||action==="doing"){
      await api("entries/"+row.id+"/status",{version:row.version,status:action==="doing"?"doing":active(row)?"done":"open"});
      await refresh();
    }
    if(action==="delete"&&confirm("删除“"+row.title+"”？")){
      await api("entries/"+row.id+"/delete",{version:row.version});
      edit.close();await refresh();
    }
    if(action==="rotate"){
      if(invite&&!confirm("旧邀请码会失效。更新邀请码？"))return;
      invite=(await api("family/invite",{})).invite;show();
    }
    if(action==="share"){
      await navigator.clipboard.writeText(appRoot.href+"?invite="+encodeURIComponent(invite)+"\n邀请码："+invite);
      notify("邀请已复制");
    }
    if(["push","testPush","clearPush"].includes(action))await push(action);
  }).catch(error=>notify(error.message));
});
document.addEventListener("change",event=>{
  if(event.target.id==="task-filter"){filter=event.target.value;show();}
  if(event.target.id==="backup")importBackup(event.target);
  if(event.target.form?.id==="entry-form"&&event.target.name==="kind")event.target.form.elements.status.innerHTML=opts(event.target.value==="parcel"?parcelStates:states,"open");
});
document.addEventListener("submit",event=>{
  event.preventDefault();
  const form=event.target;
  const values=Object.fromEntries(new FormData(form));
  const error=form.querySelector(".inline-error");
  if(error)error.textContent="";
  busy(form.querySelector('button[type="submit"]'),async()=>{
    if(form.id==="auth-form"){
      const result=await browserAccount(authMode,values);
      setSession(result.token);
      // Reload only the GitHub page so all refreshes use the new session.
      model={}; app.removeAttribute("data-ready");
      if(refreshBusy){location.reload();return;}
      await refresh();
      return;
    }
    if(form.id==="onboarding"){
      const response=await api("family/"+groupMode,{...values,timezone:zone()});
      invite=response.invite||"";
      tab=invite?"family":"today";
      await refresh();return;
    }
    if(form.id==="entry-form"){
      if(values.kind==="free"&&(!values.date||!values.time))throw new Error("请填写空闲日期和开始时间");
      const at=values.date?instant(values.date,values.time||"09:00"):null;
      await api(form.dataset.id?"entries/"+form.dataset.id+"/edit":"entries",{
        ...values,at,all_day:!values.time,version:Number(form.dataset.version),minutes:Number(values.minutes),lead:Number(values.lead)
      });
      edit.close();await refresh();notify("已保存");return;
    }
    if(form.id==="capture-form"){
      reportForm=parseNotes(values.text);
      edit.innerHTML='<form id="accept-capture" class="stack"><div class="row between"><h2>核对待办草稿</h2>'+button("关闭","close")+'</div>'+
        reportForm.map((row,index)=>'<label class="white">'+kinds[row.kind]+' · '+esc(pretty(row))+'<input name="draft-'+index+'" value="'+esc(row.title)+'" maxlength="120"></label>').join("")+
        '<p class="small">清空标题即可忽略该条草稿。保存后可在事项中编辑排期。</p><button type="submit">保存选中草稿</button><p role="alert" class="inline-error"></p></form>';
      return;
    }
    if(form.id==="accept-capture"){
      const entries=reportForm.map((row,i)=>({...row,title:values["draft-"+i]?.trim()})).filter(row=>row.title);
      if(!entries.length)throw new Error("请至少保留一条草稿");
      const result=await api("import",{entries});
      edit.close();await refresh();notify("已保存 "+result.imported+" 条");
    }
  }).catch(e=>{if(error)error.textContent=e.message;else notify(e.message);});
});
window.addEventListener("beforeinstallprompt",event=>{event.preventDefault();installPrompt=event;if(tab==="family"&&model.family)show();});
window.addEventListener("online",()=>refresh());
document.addEventListener("visibilitychange",()=>{if(!document.hidden)refresh();});
if(new URLSearchParams(location.search).has("invite")){
  groupMode="join";
  if(!split){
  const link=()=>document.querySelector('a[href^="/account/login"]');
  new MutationObserver(()=>{
    const anchor=link();
    if(anchor){const invite=new URLSearchParams(location.search).get("invite");const href="/account/login?invite="+encodeURIComponent(invite);if(anchor.getAttribute("href")!==href)anchor.setAttribute("href",href);}
  }).observe(app,{childList:true});
  }
}
if("serviceWorker" in navigator)readySW=navigator.serviceWorker.register("./sw.js").then(()=>navigator.serviceWorker.ready).catch(()=>null);
setInterval(()=>{if(!document.hidden&&!edit.open)refresh();},15000);
refresh();
