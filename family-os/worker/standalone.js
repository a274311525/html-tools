// Independent hosting adapter. Place beside the original worker as standalone.js.
import original from "./index.js";
const enc = new TextEncoder();
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const random = n => b64(crypto.getRandomValues(new Uint8Array(n)));
const hash = async s => b64(await crypto.subtle.digest("SHA-256",enc.encode(s)));
const cookieName = "__Host-family_session";
const ttl = 30*86400;
const browserTtl = 12*3600;
const pagesOrigin = "https://a274311525.github.io";
const browserJson = (data,status=200) => Response.json(data,{status,headers:{"cache-control":"no-store","x-content-type-options":"nosniff"}});
const cors = response => {
  const h=new Headers(response.headers);
  h.set("access-control-allow-origin",pagesOrigin);
  h.set("vary","Origin");
  h.set("cache-control","no-store");
  return new Response(response.body,{status:response.status,headers:h});
};
const bearer = req => /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.get("authorization")||"")?.[1]||"";
const q = (env,sql,...args) => env.DB.prepare(sql).bind(...args);
const cookie = (token,maxAge=ttl) => cookieName+"="+token+"; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age="+maxAge;
const readToken = req => (req.headers.get("cookie")||"").split(";").map(x=>x.trim()).find(x=>x.startsWith(cookieName+"="))?.split("=")[1] || "";
const escape = s => String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
const headers = {"cache-control":"no-store","x-content-type-options":"nosniff","referrer-policy":"no-referrer","content-security-policy":"default-src 'none'; style-src 'self' 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"};
function page(mode,message="",status=200,invite=""){
  const query=invite?"?invite="+encodeURIComponent(invite):"";
  const register=mode==="register", logout=mode==="logout";
  const title=logout?"退出登录":register?"创建账号":"登录我的小家";
  return new Response('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+title+'</title><style>body{background:#f4f6f1;color:#26382d;font:16px system-ui;margin:0;padding:24px}main{max-width:400px;margin:8vh auto;background:white;border-radius:22px;padding:24px}label{display:block;margin:16px 0}input{box-sizing:border-box;width:100%;padding:12px;font:inherit;border:1px solid #b7c8b6;border-radius:10px}button{width:100%;padding:14px;background:#d5e5cf;border:0;border-radius:12px;font:inherit}a{color:#47664b}p{line-height:1.6}</style><main><h1>'+title+'</h1>'+(message?'<p role="alert">'+escape(message)+'</p>':'')+'<form method="post" action="/account/'+mode+query+'">'+(logout?'':'<label>账号<input name="username" autocomplete="username" required minlength="3" maxlength="40"></label><label>密码<input name="password" type="password" autocomplete="'+(register?'new-password':'current-password')+'" required minlength="6" maxlength="128"></label>')+'<button type="submit">'+title+'</button></form><p>'+(logout?'<a href="/">返回</a>':register?'<a href="/account/login'+query+'">已有账号，登录</a>':'<a href="/account/register'+query+'">没有账号，注册</a>')+'</p></main></html>',{status,headers:{...headers,"content-type":"text/html; charset=utf-8"}});
}
async function passwordHash(password,salt,env){
  const pepper=await crypto.subtle.importKey("raw",enc.encode(env.AUTH_PEPPER),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const material=await crypto.subtle.sign("HMAC",pepper,enc.encode(password));
  const key=await crypto.subtle.importKey("raw",material,"PBKDF2",false,["deriveBits"]);
  return b64(await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt:enc.encode(salt),iterations:100000},key,256));
}
const eq=(a,b)=>{if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;};
async function userFor(req,env,token=readToken(req)){
  if(!/^[A-Za-z0-9_-]{43}$/.test(token))return null;
  const row=await q(env,"SELECT user_id FROM auth_sessions WHERE token_hash=? AND expires_at>?",await hash(token),Date.now()).first();
  return row?.user_id||null;
}
async function allowed(env,key,max){
  const now=Date.now(), bucket=Math.floor(now/900000);
  const row=await q(env,"INSERT INTO auth_throttle (key,bucket,count) VALUES (?,?,1) ON CONFLICT(key,bucket) DO UPDATE SET count=count+1 RETURNING count",await hash(key),bucket).first();
  return row.count<=max;
}
function redirect(token,maxAge=ttl,invite=""){
  return new Response(null,{status:303,headers:{...headers,"location":invite?"/?invite="+encodeURIComponent(invite):"/","set-cookie":cookie(token,maxAge)}});
}
async function account(req,env,url,mode,browser=false){
  const reply=(message,status)=>browser?browserJson({error:message},status):page(mode,message,status,invite);
  const rawInvite=url.searchParams.get("invite")||"";
  const invite=/^[A-Za-z0-9_-]{24}$/.test(rawInvite)?rawInvite:"";
  if(req.method==="GET")return browser?browserJson({error:"请使用 POST"},405):page(mode,"",200,invite);
  if(req.method!=="POST")return new Response("Method not allowed",{status:405});
  if(req.headers.get("origin")!==(browser?pagesOrigin:url.origin))return reply("请从本站提交",403);
  if(mode==="logout"){
    const token=browser?bearer(req):readToken(req);
    if(token)await q(env,"DELETE FROM auth_sessions WHERE token_hash=?",await hash(token)).run();
    return browser?browserJson({ok:true}):redirect("",0);
  }
  if(typeof env.AUTH_PEPPER!=="string"||env.AUTH_PEPPER.length<32)return reply("账号服务尚未完成配置",503);
  if(!req.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded"))return reply("请求格式错误",415);
  if(Number(req.headers.get("content-length"))>8192)return reply("请求过大",413);
  const raw=await req.text();
  if(raw.length>8192)return reply("请求过大",413);
  const form=new URLSearchParams(raw);
  const username=(form.get("username")||"").trim().normalize("NFKC").toLowerCase(),password=form.get("password")||"";
  if(!/^[\p{L}\p{N}_.-]{3,40}$/u.test(username)||password.length<6||password.length>128)return reply("账号需3–40位字母、数字或 . _ -；密码至少6位",400);
  const ip=req.headers.get("cf-connecting-ip")||"local";
  if(!await allowed(env,"ip:"+ip,50)||!await allowed(env,"account:"+username,10))return reply("尝试次数过多，请稍后重试",429);
  let row=await q(env,"SELECT id,salt,password_hash FROM auth_users WHERE username=?",username).first();
  if(mode==="register"){
    if(row)return reply("账号不可用",409);
    const salt=random(16), id=crypto.randomUUID();
    const digest=await passwordHash(password,salt,env);
    const inserted=await q(env,"INSERT OR IGNORE INTO auth_users(id,username,salt,password_hash,created_at) VALUES (?,?,?,?,?)",id,username,salt,digest,Date.now()).run();
    if(!inserted.meta.changes)return reply("账号不可用",409);
    row={id};
  }else{
    const digest=await passwordHash(password,row?.salt||"unused-random-salt",env);
    if(!row||!eq(digest,row.password_hash))return reply("账号或密码错误",401);
  }
  const token=random(32);
  await q(env,"INSERT INTO auth_sessions(token_hash,user_id,expires_at) VALUES (?,?,?)",await hash(token),row.id,Date.now()+(browser?browserTtl:ttl)*1000).run();
  return browser?browserJson({token,expiresIn:browserTtl}):redirect(token,ttl,invite);
}
export default {
  async fetch(req,env){
    const url=new URL(req.url);
    try{
      const path=url.pathname;
      const cross=req.headers.get("origin")===pagesOrigin;
      if(path.startsWith("/api/") && req.headers.has("origin") && req.headers.get("origin")!==url.origin && !cross)
        return browserJson({error:"不允许的来源"},403);
      if(cross && path.startsWith("/api/")){
        if(req.method==="OPTIONS"){
          const method=req.headers.get("access-control-request-method");
          const requested=(req.headers.get("access-control-request-headers")||"").toLowerCase().split(",").map(x=>x.trim()).filter(Boolean);
          if(!["GET","POST"].includes(method)||requested.some(x=>!["authorization","content-type"].includes(x)))return cors(browserJson({error:"不允许的请求"},403));
          return cors(new Response(null,{status:204,headers:{"access-control-allow-methods":"GET, POST, OPTIONS","access-control-allow-headers":"Authorization, Content-Type","access-control-max-age":"600"}}));
        }
        const mode=/^\/api\/browser\/(login|register|logout)$/.exec(path)?.[1];
        if(mode)return cors(await account(req,env,url,mode,true));
        if(path.startsWith("/api/browser/")||path==="/api/reminders/dispatch")return cors(browserJson({error:"找不到接口"},404));
        const h=new Headers(req.headers);
        h.delete("oai-authenticated-user-id");
        h.delete("cookie");
        h.delete("authorization");
        const user=await userFor(req,env,bearer(req));
        if(user)h.set("oai-authenticated-user-id",user);
        h.set("origin",url.origin);
        return cors(await original.fetch(new Request(req,{headers:h}),env));
      }
      if(path.startsWith("/api/browser/"))return browserJson({error:"请从 GitHub 页面使用"},403);
      const aliases={"/signin-with-chatgpt":"login","/signout-with-chatgpt":"logout","/account/login":"login","/account/register":"register","/account/logout":"logout"};
      if(aliases[path])return await account(req,env,url,aliases[path]);
      if(path.startsWith("/api/")){
        const h=new Headers(req.headers);
        h.delete("oai-authenticated-user-id"); // Never trust client-supplied identity.
        const user=await userFor(req,env);
        if(user)h.set("oai-authenticated-user-id",user);
        return await original.fetch(new Request(req,{headers:h}),env);
      }
      const response=await env.ASSETS.fetch(req);
      const h=new Headers(response.headers);
      h.set("x-content-type-options","nosniff");h.set("referrer-policy","same-origin");
      h.set("content-security-policy","default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data:; object-src 'none'");
      return new Response(response.body,{status:response.status,headers:h});
    }catch(e){console.error("Standalone request failed",e.name);const r=browserJson({error:"服务暂时不可用"},503);return req.headers.get("origin")===pagesOrigin?cors(r):r;}
  },
  async scheduled(event,env){
    await q(env,"DELETE FROM auth_sessions WHERE expires_at<=?",Date.now()).run();
    await q(env,"DELETE FROM auth_throttle WHERE bucket<?",Math.floor(Date.now()/900000)-2).run();
    if(env.VAPID_PUBLIC_KEY&&env.VAPID_PRIVATE_KEY&&env.VAPID_SUBJECT)await original.scheduled(event,env);
  }
};
