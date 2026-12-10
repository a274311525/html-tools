const day = 86400000;
const entryKinds = new Set(["task","chore","errand","parcel","child","vehicle","bill","anniversary","wish","free"]);
const repeatKinds = new Set(["none","daily","weekly","monthly","yearly"]);
const statusKinds = new Set(["open","doing","done"]);
const assetTypes = {"/":"text/html; charset=utf-8", ".js":"application/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".webmanifest":"application/manifest+json",".png":"image/png"};
const db = (env, sql, ...args) => env.DB.prepare(sql).bind(...args);
const json = (body, status = 200) => Response.json(body, {status, headers: {"cache-control":"no-store", "x-content-type-options":"nosniff"}});
const fail = (status, message) => { throw Object.assign(new Error(message), {status}); };
const clean = (value, max) => typeof value === "string" ? value.trim().slice(0,max) : "";
const number = (value, min, max, fallback) => Number.isInteger(value) && value >= min && value <= max ? value : fallback;
const enc = new TextEncoder();
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");
const un64 = value => Uint8Array.from(atob(value.replaceAll("-","+").replaceAll("_","/")), c => c.charCodeAt(0));
const hash = async value => b64(await crypto.subtle.digest("SHA-256",enc.encode(value)));
const code = () => b64(crypto.getRandomValues(new Uint8Array(18)));
const timezone = value => {
  try { return new Intl.DateTimeFormat("zh-CN",{timeZone:value || "Asia/Shanghai"}).resolvedOptions().timeZone; }
  catch { return "Asia/Shanghai"; }
};
const selection = (set,value,fallback) => set.has(value) ? value : fallback;
const memberFor = (env,id) => db(env,"SELECT user_id, family_id, name, role FROM members WHERE user_id=?",id).first();
const getEntry = (env, family, id) => db(env,"SELECT * FROM entries WHERE family_id=? AND id=?",family,id).first();
const asMs = value => number(value,946684800000,4102444799999,null);

function advance(at, repeat, zone) {
  if (repeat === "daily" || repeat === "weekly") {
    return shiftWall(at,zone,date => date.setUTCDate(date.getUTCDate()+(repeat === "daily" ? 1 : 7)));
  }
  return shiftWall(at,zone,date => {
    const d=date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth()+(repeat === "monthly" ? 1 : 12));
    const last = new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();
    date.setUTCDate(Math.min(d,last));
  });
}
function shiftWall(at,zone,change) {
  const wall = instant => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}).formatToParts(instant).map(x=>[x.type,x.value]));
    return Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute,+parts.second);
  };
  const newWall = new Date(wall(at));
  change(newWall);
  const goal = +newWall;
  let test = goal + at - wall(at);
  test += goal-wall(test);
  return test;
}
function publicData(family,members,entries,member,env) {
  return {family,members,entries,me:member,pushKey:env.VAPID_PUBLIC_KEY || null};
}
async function state(env,member) {
  if (!member) return publicData(null,[],[],null,env);
  const [family, members, entries] = await env.DB.batch([
    db(env,"SELECT id,name,timezone FROM families WHERE id=?",member.family_id),
    db(env,"SELECT user_id,name,role FROM members WHERE family_id=? ORDER BY role DESC,name",member.family_id),
    db(env,"SELECT * FROM entries WHERE family_id=? ORDER BY at IS NULL,at,updated_at DESC",member.family_id)
  ]);
  return publicData(family.results[0],members.results,entries.results,member,env);
}
async function makeFamily(env,user,body) {
  if (await memberFor(env,user)) fail(409,"你已经加入一个家庭");
  const name=clean(body.name,48), display=clean(body.display,32);
  if (!name || !display) fail(400,"请填写家庭名和称呼");
  const invite=code(), id=crypto.randomUUID();
  await env.DB.batch([
    db(env,"INSERT INTO families VALUES(?,?,?,?,?)",id,name,await hash(invite),timezone(body.timezone),Date.now()),
    db(env,"INSERT INTO members VALUES(?,?,?,?)",user,id,display,"owner")
  ]);
  return json({invite},201);
}
async function joinFamily(env,user,body) {
  if (await memberFor(env,user)) fail(409,"你已经加入一个家庭");
  const invite=clean(body.invite,64), name=clean(body.display,32);
  if(!name || !/^[A-Za-z0-9_-]{24}$/.test(invite)) fail(400,"请核对邀请码并填写称呼");
  const result=await db(env,"INSERT INTO members SELECT ?,id,?,'member' FROM families WHERE invite_hash=?",user,name,await hash(invite)).run();
  if (!result.meta.changes) fail(404,"邀请码无效或已更新");
  return json({ok:true},201);
}
async function fields(env,member,body) {
  const title=clean(body.title,120);
  if(!title || !entryKinds.has(body.kind)) fail(400,"请填写标题和事项分类");
  const assignee=clean(body.assignee,160);
  if (assignee && (await memberFor(env,assignee))?.family_id !== member.family_id) fail(400,"负责人须为本家庭成员");
  const at=asMs(body.at);
  if(body.at != null && at == null) fail(400,"日期无效");
  const needDate=body.kind === "free";
  if(needDate && at == null) fail(400,"请填写空闲时间");
  return [body.kind,title,clean(body.note,1500),at,body.all_day ? 1 : 0,number(body.minutes,15,1440,60),at == null ? "none" : selection(repeatKinds,body.repeat,"none"),number(body.lead,-1,10080,0),needDate ? member.user_id : assignee,selection(statusKinds,body.status,"open")];
}
async function saveEntry(env, member, body, id) {
  const values=await fields(env,member,body);
  if(!id) {
    const newId=crypto.randomUUID();
    await db(env,"INSERT INTO entries VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)",newId,member.family_id,...values,member.user_id,Date.now()).run();
    return json(await getEntry(env,member.family_id,newId),201);
  }
  const entry=await accessibleEntry(env,member,id);
  if(values[0] === "free" && entry.author !== member.user_id && member.role !== "owner") fail(403,"只有登记人或家庭管理员可以调整空闲");
  if(values[0] === "free" && entry.kind === "free") values[8]=entry.assignee;
  const result=await db(env,"UPDATE entries SET kind=?,title=?,note=?,at=?,all_day=?,minutes=?,repeat=?,lead=?,assignee=?,status=?,updated_at=?,version=version+1 WHERE family_id=? AND id=? AND version=?",...values,Date.now(),member.family_id,id,body.version ?? -1).run();
  if(!result.meta.changes) fail(409,"家人刚更新了这条事项，请刷新后重试");
  return json(await getEntry(env,member.family_id,id));
}
async function accessibleEntry(env,member,id) {
  const entry=await getEntry(env,member.family_id,id);
  if(!entry) fail(404,"事项不存在");
  if(entry.kind === "free" && entry.author !== member.user_id && member.role !== "owner") fail(403,"只有登记人或家庭管理员可以调整空闲");
  return entry;
}
async function completeEntry(env,member,id,body) {
  const row=await accessibleEntry(env,member,id);
  const family=await db(env,"SELECT timezone FROM families WHERE id=?",member.family_id).first();
  const repeats = body.status === "done" && row.repeat !== "none" && row.at != null && row.status !== "done";
  const at = repeats ? advance(row.at,row.repeat,family.timezone) : row.at;
  const result=await db(env,"UPDATE entries SET at=?,status=?,updated_at=?,version=version+1 WHERE family_id=? AND id=? AND version=?",at,repeats ? "open" : selection(statusKinds,body.status,row.status),Date.now(),member.family_id,id,body.version ?? -1).run();
  if(!result.meta.changes) fail(409,"家人刚更新了这条事项，请刷新后重试");
  return json(await getEntry(env,member.family_id,id));
}
async function claimEntry(env,member,id,body) {
  const row=await accessibleEntry(env,member,id);
  if(row.kind === "free" || row.kind === "wish" || row.status === "done") fail(400,"当前事项无法认领");
  if(row.assignee && row.assignee !== member.user_id) fail(409,"这条事项已由家人负责");
  const assignee=row.assignee ? "" : member.user_id;
  const result=await db(env,"UPDATE entries SET assignee=?,updated_at=?,version=version+1 WHERE family_id=? AND id=? AND version=?",assignee,Date.now(),member.family_id,id,body.version ?? -1).run();
  if(!result.meta.changes) fail(409,"家人刚更新了这条事项，请刷新后重试");
  return json(await getEntry(env,member.family_id,id));
}
async function removeEntry(env,member,id,body) {
  await accessibleEntry(env,member,id);
  const result=await db(env,"DELETE FROM entries WHERE family_id=? AND id=? AND version=?",member.family_id,id,body.version ?? -1).run();
  if(!result.meta.changes) fail(409,"家人刚更新了这条事项，请刷新后重试");
  return json({ok:true});
}
async function importEntries(env, member, body) {
  if(!Array.isArray(body.entries) || body.entries.length > 500) fail(400,"请选择家庭备份，每次最多导入 500 条");
  const rows=await Promise.all(body.entries.map(row=>fields(env,member,{...row,assignee:""})));
  if(!rows.length) return json({imported:0});
  const content=await hash(JSON.stringify(rows));
  const ids=await Promise.all(rows.map((_,index)=>hash([member.family_id,content,index].join(":"))));
  const result=await env.DB.batch(rows.map((values,index)=>db(env,"INSERT OR IGNORE INTO entries VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)",ids[index],member.family_id,...values,member.user_id,Date.now())));
  return json({imported:result.reduce((total,row)=>total+row.meta.changes,0)});
}

async function api(request,env,url) {
  const path = url.pathname;
  if (path === "/api/health" && request.method === "GET") {
    await db(env,"SELECT 1 FROM entries LIMIT 1").all();
    return json({status:"ok",database:"ready",pushConfigured:Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY),dispatcherConfigured:Boolean(env.DISPATCH_SECRET)});
  }
  if(request.method !== "GET" && request.headers.get("origin") !== url.origin) fail(403,"请从当前站点提交");
  if(path === "/api/reminders/dispatch") fail(404,"找不到接口");
  const user = request.headers.get("oai-authenticated-user-id");
  if (path === "/api/state" && request.method === "GET" && !user) return json({signedIn:false});
  if (!user) fail(401,"请先登录");
  const member=await memberFor(env,user);
  if (request.method === "GET" && path === "/api/state") return json({signedIn:true,...await state(env,member)});
  if(request.method !== "POST") fail(404,"找不到接口");
  if(!request.headers.get("content-type")?.startsWith("application/json")) fail(415,"请提交 JSON 数据");
  const raw=await request.text();
  if(raw.length > 750000) fail(413,"导入内容过大");
  const body=JSON.parse(raw);
  if(!body || typeof body !== "object" || Array.isArray(body)) fail(400,"数据格式错误");
  if(path === "/api/family/create") return makeFamily(env,user,body);
  if(path === "/api/family/join") return joinFamily(env,user,body);
  if(!member) fail(403,"请先创建或加入家庭");
  if(path === "/api/family/invite") {
    if(member.role !== "owner") fail(403,"只有家庭管理员可以更新邀请码");
    const invite=code();
    await db(env,"UPDATE families SET invite_hash=? WHERE id=?",await hash(invite),member.family_id).run();
    return json({invite});
  }
  if(path === "/api/entries") return saveEntry(env,member,body);
  if(path === "/api/import") return importEntries(env,member,body);
  if(path === "/api/push/subscribe") {
    if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) fail(503,"手机推送尚未启用");
    const endpoint=subscriptionEndpoint(body.endpoint);
    if(!endpoint || !/^[\w-]{87}$/.test(body.keys?.p256dh || "") || !/^[\w-]{22}$/.test(body.keys?.auth || "")) fail(400,"浏览器推送订阅无效");
    await db(env,"INSERT INTO push_subs VALUES(?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id, subscription=excluded.subscription",endpoint,user,JSON.stringify({endpoint,keys:body.keys})).run();
    return json({ok:true});
  }
  if(path === "/api/push/unsubscribe") {
    await db(env,"DELETE FROM push_subs WHERE endpoint=? AND user_id=?",clean(body.endpoint,2048),user).run();
    return json({ok:true});
  }
  if(path === "/api/push/test") {
    const row=await db(env,"SELECT subscription FROM push_subs WHERE user_id=? AND endpoint=?",user,clean(body.endpoint,2048)).first();
    if(!row) fail(404,"请先订阅手机推送");
    const response=await sendPush(env,JSON.parse(row.subscription),{title:"我的小家",body:"手机通知测试",tag:"family-test"});
    if(!response.ok) fail(502,"推送服务未接收测试消息，请重新开启");
    return json({ok:true});
  }
  const route=path.match(/^\/api\/entries\/([a-zA-Z0-9_-]{1,64})\/(edit|status|delete|claim)$/);
  if(!route) fail(404,"找不到接口");
  const [,id,action]=route;
  if(action === "claim") return claimEntry(env,member,id,body);
  if(action === "status") return completeEntry(env,member,id,body);
  if(action === "delete") return removeEntry(env,member,id,body);
  return saveEntry(env,member,body,id);
}

function serve(path) {
  const blob = ASSETS[path];
  if (!blob) return new Response("Not found",{status:404});
  const ext = path.slice(path.lastIndexOf("."));
  return new Response(un64(blob.replaceAll("+","-").replaceAll("/","_").replaceAll("=","")),{
    headers:{"content-type":assetTypes[path] || assetTypes[ext] || "application/octet-stream",
      "cache-control":path.endsWith(".png") ? "public,max-age=86400" : "no-cache",
      "x-content-type-options":"nosniff","referrer-policy":"same-origin",
      "content-security-policy":"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data:; object-src 'none'"}
  });
}
export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    try {
      if(url.pathname === "/api/reminders/dispatch" && request.method === "POST") {
        if(!env.DISPATCH_SECRET || !request.headers.get("authorization") || await hash(request.headers.get("authorization")) !== await hash("Bearer "+env.DISPATCH_SECRET)) fail(401,"需要提醒服务授权");
        return json(await dispatch(env));
      }
      if(url.pathname.startsWith("/api/")) return await api(request,env,url);
      return serve(url.pathname);
    } catch(error) {
      if (!error.status && !(error instanceof SyntaxError)) console.error(error.message);
      return json({error:error.status ? error.message : error instanceof SyntaxError ? "数据格式错误" : "数据库操作失败，请刷新后重试"},error.status || (error instanceof SyntaxError ? 400 : 500));
    }
  },
  async scheduled(_event,env) { await dispatch(env); }
};

function subscriptionEndpoint(input) {
  try {
    const url = new URL(clean(input,2048));
    const host = url.hostname;
    const trusted = host === "fcm.googleapis.com" || host === "updates.push.services.mozilla.com" ||
      host === "web.push.apple.com" || host.endsWith(".push.apple.com") ||
      host.endsWith(".notify.windows.com") || host.endsWith(".push.microsoft.com");
    if (url.protocol === "https:" && !url.username && !url.password && !url.port && trusted) return url.href;
  } catch {}
  return null;
}
const concat = (...parts) => {
  const output = new Uint8Array(parts.reduce((length,part)=>length+part.length,0));
  let offset=0;
  for(const part of parts) { output.set(part,offset); offset+=part.length; }
  return output;
};
async function sendPush(env,subscription,data) {
  const endpoint=subscriptionEndpoint(subscription.endpoint);
  if (!endpoint) throw new Error("Unsupported push service");
  const aud=new URL(endpoint).origin;
  const claims = b64(enc.encode(JSON.stringify({aud,exp:Math.floor(Date.now()/1000)+3600,sub:env.VAPID_SUBJECT})));
  const jwt=b64(enc.encode(JSON.stringify({typ:"JWT",alg:"ES256"})))+"."+claims;
  const signingKey=await crypto.subtle.importKey("jwk",JSON.parse(env.VAPID_PRIVATE_KEY),{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
  const signature=b64(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},signingKey,enc.encode(jwt)));
  const browserPublic=un64(subscription.keys.p256dh);
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const ephemeral=await crypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"},true,["deriveBits"]);
  const senderPublic=new Uint8Array(await crypto.subtle.exportKey("raw",ephemeral.publicKey));
  const recipient=await crypto.subtle.importKey("raw",browserPublic,{name:"ECDH",namedCurve:"P-256"},false,[]);
  const shared=await crypto.subtle.deriveBits({name:"ECDH",public:recipient},ephemeral.privateKey,256);
  const derive=async(material,secret,info,length)=>{
    const key=await crypto.subtle.importKey("raw",material,"HKDF",false,["deriveBits"]);
    return crypto.subtle.deriveBits({name:"HKDF",hash:"SHA-256",salt:secret,info},key,length);
  };
  const ikm=await derive(shared,un64(subscription.keys.auth),concat(enc.encode("WebPush: info\0"),browserPublic,senderPublic),256);
  const [key,nonce]=await Promise.all([
    derive(ikm,salt,enc.encode("Content-Encoding: aes128gcm\0"),128),
    derive(ikm,salt,enc.encode("Content-Encoding: nonce\0"),96)
  ]);
  const aes=await crypto.subtle.importKey("raw",key,"AES-GCM",false,["encrypt"]);
  const ciphertext=await crypto.subtle.encrypt({name:"AES-GCM",iv:nonce},aes,concat(enc.encode(JSON.stringify(data)),Uint8Array.of(2)));
  return fetch(endpoint,{method:"POST",redirect:"error",headers:{
    "authorization":"vapid t="+jwt+"."+signature+", k="+env.VAPID_PUBLIC_KEY,
    "content-encoding":"aes128gcm","content-type":"application/octet-stream","ttl":"3600","urgency":"high"
  },body:concat(salt,Uint8Array.of(0,0,16,0,senderPublic.length),senderPublic,new Uint8Array(ciphertext))});
}
async function dispatch(env) {
  if(!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT) fail(503,"推送服务尚未配置");
  const now=Date.now();
  const rows=(await db(env,`SELECT e.id,e.at,s.endpoint,s.subscription FROM entries e
    JOIN members m ON m.family_id=e.family_id AND (e.assignee='' OR m.user_id=e.assignee)
    JOIN push_subs s ON s.user_id=m.user_id
    LEFT JOIN deliveries d ON d.entry_id=e.id AND d.occurrence=e.at AND d.endpoint=s.endpoint
    WHERE e.kind!='free' AND e.status!='done' AND e.lead>=0 AND e.at-e.lead*60000<=?
    AND e.at>? AND (d.state IS NULL OR (d.state='sending' AND d.claimed_at<?))
    ORDER BY e.at LIMIT 50`,now,now-day,now-300000).all()).results;
  let sent=0, failed=0;
  for(const row of rows) {
    const claim=await db(env,`INSERT INTO deliveries VALUES(?,?,?,'sending',?)
      ON CONFLICT(entry_id,occurrence,endpoint) DO UPDATE SET claimed_at=excluded.claimed_at
      WHERE deliveries.state='sending' AND deliveries.claimed_at<?`,row.id,row.at,row.endpoint,now,now-300000).run();
    if(!claim.meta.changes) continue;
    try {
      const response=await sendPush(env,JSON.parse(row.subscription),{title:"我的小家",body:"你有一条家庭事项提醒",tag:row.id});
      if(response.status===410 || response.status===404) {
        await db(env,"DELETE FROM push_subs WHERE endpoint=?",row.endpoint).run();
      } else if(!response.ok) throw new Error("Push service rejected request");
      else sent++;
      await db(env,"UPDATE deliveries SET state='sent' WHERE entry_id=? AND occurrence=? AND endpoint=?",row.id,row.at,row.endpoint).run();
    } catch { failed++; }
  }
  return {sent,failed,eligible:rows.length};
}
