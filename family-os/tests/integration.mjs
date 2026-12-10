import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import app from "../worker/standalone.js";
const db=new DatabaseSync(":memory:");
db.exec("PRAGMA foreign_keys=ON");
for(const file of ["0000_family.sql","0001_auth.sql"]) db.exec(fs.readFileSync(new URL("../drizzle/"+file,import.meta.url),"utf8"));
const DB={};
DB.prepare=sql=>({bind:(...params)=>({sql,
  first:async()=>db.prepare(sql).get(...params)??null,
  all:async()=>({results:db.prepare(sql).all(...params)}),
  run:async()=>({meta:{changes:Number(db.prepare(sql).run(...params).changes)}})
})});
DB.batch=async stmts=>{db.exec("BEGIN");try{const result=[];for(const s of stmts)result.push(await (/^\s*SELECT/i.test(s.sql)?s.all():s.run()));db.exec("COMMIT");return result}catch(e){db.exec("ROLLBACK");throw e}};
const env={DB,AUTH_PEPPER:"test-only-key-not-for-production-0123456789",ASSETS:{fetch:async()=>new Response("asset")}};
const origin="https://family.example.test";
async function req(path,{method="GET",cookie="",form,json,spoof}={}){
 const headers=new Headers();
 if(cookie)headers.set("cookie",cookie);
 if(spoof)headers.set("oai-authenticated-user-id",spoof);
 if(method!=="GET")headers.set("origin",origin);
 let body;
 if(form){headers.set("content-type","application/x-www-form-urlencoded");body=new URLSearchParams(form).toString()}
 if(json){headers.set("content-type","application/json");body=JSON.stringify(json)}
 return app.fetch(new Request(origin+path,{method,headers,body}),env);
}
const post=(path,cookie,json)=>req(path,{method:"POST",cookie,json});
async function account(username,invite=""){
 const path="/account/register"+(invite?"?invite="+invite:"");
 const r=await req(path,{method:"POST",form:{username,password:"123456"}});
 assert.equal(r.status,303);if(invite)assert.equal(r.headers.get("location"),"/?invite="+invite);
 const cookie=r.headers.get("set-cookie");assert.match(cookie,/HttpOnly/);assert.match(cookie,/Secure/);return cookie.split(";")[0];
}
const a=await account("test-owner");
const family=await post("/api/family/create",a,{name:"Test family",display:"A",timezone:"Asia/Shanghai"});assert.equal(family.status,201);const {invite}=await family.json();
const loginPage=await req("/account/login?invite="+invite);const html=await loginPage.text();assert.ok(html.includes("/account/login?invite="+invite));assert.ok(html.includes("/account/register?invite="+invite));
const b=await account("test-member",invite);
assert.equal((await post("/api/family/join",b,{invite,display:"B"})).status,201);
const create=await post("/api/entries",a,{kind:"task",title:"Test task",at:Date.now()+3600000,lead:0});assert.equal(create.status,201);const entry=await create.json();
const state=await(await req("/api/state",{cookie:b})).json();assert.equal(state.entries[0].id,entry.id);assert.equal(state.members.length,2);
const claim=await post("/api/entries/"+entry.id+"/claim",b,{version:entry.version});assert.equal(claim.status,200);
const c=await account("test-outsider");assert.equal((await post("/api/family/create",c,{name:"Other",display:"C",timezone:"Asia/Shanghai"})).status,201);
assert.equal((await post("/api/entries/"+entry.id+"/delete",c,{version:entry.version+1})).status,404);
const forged=await(await req("/api/state",{spoof:state.me.user_id})).json();assert.equal(forged.signedIn,false);
const wrong=await req("/account/login",{method:"POST",form:{username:"test-owner",password:"wrong-password"}});assert.equal(wrong.status,401);
const good=await req("/account/login",{method:"POST",form:{username:"test-owner",password:"123456"}});assert.equal(good.status,303);
const logout=await req("/account/logout",{method:"POST",cookie:a});assert.equal(logout.status,303);assert.equal((await(await req("/api/state",{cookie:a})).json()).signedIn,false);
assert.equal((await req("/api/health")).status,200);
console.log("PASS: register, 6-character passwords, invitation preservation, family join, shared task, claim, cross-family isolation, spoof rejection, wrong password, login, logout, health");


const pages="https://a274311525.github.io";
const other="https://not-allowed.example";
async function cross(path,{method="GET",token="",form,json,site=pages,spoof="",cookie="",preflight=false}={}){
  const headers=new Headers({origin:site});
  if(token)headers.set("authorization","Bearer "+token);
  if(spoof)headers.set("oai-authenticated-user-id",spoof);
  if(cookie)headers.set("cookie",cookie);
  if(preflight){headers.set("access-control-request-method","POST");headers.set("access-control-request-headers","authorization,content-type");}
  let body;
  if(form){headers.set("content-type","application/x-www-form-urlencoded");body=new URLSearchParams(form).toString();}
  if(json){headers.set("content-type","application/json");body=JSON.stringify(json);}
  return app.fetch(new Request(origin+path,{method,headers,body}),env);
}
let cr=await cross("/api/state",{method:"OPTIONS",preflight:true});assert.equal(cr.status,204);assert.equal(cr.headers.get("access-control-allow-origin"),pages);
cr=await cross("/api/state",{site:other});assert.equal(cr.status,403);assert.equal(cr.headers.get("access-control-allow-origin"),null);
cr=await cross("/api/browser/login",{method:"POST",form:{username:"test-member",password:"123456"}});assert.equal(cr.status,200);assert.equal(cr.headers.get("access-control-allow-origin"),pages);assert.equal(cr.headers.get("set-cookie"),null);const {token}=await cr.json();assert.equal(token.length,43);
cr=await cross("/api/state",{token});assert.equal((await cr.json()).entries[0].id,entry.id);
cr=await cross("/api/state",{cookie:b,spoof:state.me.user_id});assert.equal((await cr.json()).signedIn,false);
cr=await cross("/api/entries",{method:"POST",token,json:{kind:"task",title:"GitHub task",at:Date.now()+3600000}});assert.equal(cr.status,201);
cr=await req("/api/state",{cookie:b});assert.equal((await cr.json()).entries.length,2);
cr=await cross("/api/browser/logout",{method:"POST",token,form:{}});assert.equal(cr.status,200);
cr=await cross("/api/state",{token});assert.equal((await cr.json()).signedIn,false);
cr=await cross("/api/browser/register",{method:"POST",form:{username:"pages-account",password:"654321"}});assert.equal(cr.status,200);const t2=(await cr.json()).token;
cr=await cross("/api/family/join",{method:"POST",token:t2,json:{invite,display:"Pages"}});assert.equal(cr.status,201);
cr=await cross("/api/state",{token:t2});assert.equal((await cr.json()).members.length,3);
cr=await cross("/api/reminders/dispatch",{method:"POST",token:t2,json:{}});assert.equal(cr.status,404);
console.log("PASS: CORS preflight, denied origins, existing account cross-origin login, shared data, cross-origin create, cookie and identity spoof rejection, logout revocation, registration, family join, protected dispatcher");

