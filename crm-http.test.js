"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const express=require("express");
const {DatabaseSync}=require("node:sqlite");
test("HTTP access boundaries",async()=>{
 const db=new DatabaseSync(":memory:");
 db.exec("CREATE TABLE optouts(phone TEXT PRIMARY KEY,created TEXT); CREATE TABLE contacts(phone TEXT PRIMARY KEY,consent TEXT,created TEXT,status TEXT,message_id TEXT)");
 const store=require("./crm-store").init(db);
 const env={CRM_MEDIA_DIR:require("node:fs").mkdtempSync(require("node:path").join(require("node:os").tmpdir(),"crm-http-media-")),CRM_ENABLED:"true",CRM_PASSWORD_ASESOR1:"test-password-one",CRM_PASSWORD_ASESOR2:"test-password-two",CRM_PASSWORD_DIRECTOR:"test-password-admin"};
 const director={id:"director"},phone="5491112345678";
 store.assign(director,phone,"asesor1");store.recordIncoming(phone,"test-in","Mensaje ficticio");
 const app=express();app.use(express.json());require("./crm-routes").register(app,db,store,env);
 const server=app.listen(0,"127.0.0.1");await new Promise(r=>server.once("listening",r));
 const base="http://127.0.0.1:"+server.address().port;
 const cookies={};
 const origin="https://whatsapp-meta-integration-lzm9.onrender.com";
 async function login(user,password){
 const r=await fetch(base+"/crm/api/login",{method:"POST",headers:{"Content-Type":"application/json",Origin:origin},body:JSON.stringify({username:user,password})});
 if(r.ok)cookies[user]=r.headers.get("set-cookie").split(";")[0];
 return r;
 }
 const get=(route,user,body,source=origin)=>fetch(base+route,{redirect:"manual",method:body?"POST":"GET",headers:{...(user&&cookies[user]?{Cookie:cookies[user]}:{}),...(body?{"Content-Type":"application/json",Origin:source}:{})},...(body?{body:JSON.stringify(body)}:{})});
 try{
 assert.equal((await login("asesor1","incorrect")).status,401);
 for(const user of ["asesor1","asesor2","director"])assert.equal((await login(user,env["CRM_PASSWORD_"+user.toUpperCase()])).status,200);
 assert.equal((await get("/crm/api/conversations")).status,401);
 assert.equal((await (await get("/crm/api/conversations","asesor2")).json()).length,0);
 assert.equal((await get("/crm/api/history?phone="+phone,"asesor2")).status,400);
 assert.equal((await (await get("/crm/api/history?phone="+phone,"asesor1")).json()).length,1);
 assert.equal((await get("/crm/api/stats","asesor1")).status,403);
 assert.equal((await get("/crm/api/assign","asesor1",{phone,target:"asesor2"})).status,400);
 assert.equal((await get("/crm/api/assign","director",{phone,target:"asesor2"},"https://invalid.example")).status,403);
 assert.equal((await get("/crm/api/reply","asesor1",{phone,body:"test"})).status,400);
 assert.equal((await get("/crm/api/logout","asesor1",{})).status,200);
 assert.equal((await get("/crm/api/conversations","asesor1")).status,401);
 assert.equal((await get("/crm","asesor1")).status,302);
 assert.equal((await get("/crm/api/conversations","asesor2")).status,200);
 env.CRM_ENABLED="false";assert.equal((await get("/crm","director")).status,503);
 }finally{await new Promise(r=>server.close(r));db.close();require("node:fs").rmSync(env.CRM_MEDIA_DIR,{recursive:true,force:true});}
});
