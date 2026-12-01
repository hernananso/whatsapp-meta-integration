"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {openStore}=require("./sales-panel");
const {authenticate}=require("./crm-access");
const {init}=require("./crm-store");
const {createReply}=require("./crm-reply");
const {createFirstContact}=require("./crm-first-contact");
test("CRM access and shared contact protections",async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"crm-test-"));let db=openStore(dir);
 try{
 const env={CRM_PASSWORD_ASESOR1:"test-password-1",CRM_PASSWORD_ASESOR2:"test-password-2",CRM_PASSWORD_DIRECTOR:"test-password-3",CRM_FIRST_CONTACT_ENABLED:"true",SALES_PANEL_ENABLED:"true",CRM_REPLY_ENABLED:"true",CRM_TEMPLATE_ASESOR1:"test_template",CRM_TEMPLATE_ASESOR2:"test_template",WHATSAPP_ACCESS_TOKEN:"fake"};
 const a=authenticate("asesor1",env.CRM_PASSWORD_ASESOR1,env),b=authenticate("asesor2",env.CRM_PASSWORD_ASESOR2,env),d=authenticate("director",env.CRM_PASSWORD_DIRECTOR,env);
 assert.ok(a&&b&&d);assert.equal(authenticate("asesor1","incorrect",env),null);
 let store=init(db),calls=0;
 const mock=async(url,options)=>{assert.match(url,/1532349986636523\/messages$/);calls++;return {ok:true,json:async()=>({messages:[{id:"mock-"+calls}]})}};
 const first=createFirstContact(db,env,mock),reply=createReply(db,env,mock);
 const phone="5491112345678",input={phone,proof:"Consentimiento ficticio",consent:true};
 await assert.rejects(first(a,{...input,consent:false}),/consentimiento/);
 await first(a,input);
 assert.equal(store.list(a).length,1);assert.equal(store.list(b).length,0);
 assert.throws(()=>store.history(b,phone),/Forbidden/);
 await assert.rejects(first(b,input),/registrado/);
 await assert.rejects(reply(a,phone,"Hola"),/Ventana/);
 store.recordIncoming(phone,"incoming-1","Hola");
 store.recordIncoming(phone,"incoming-1","Hola");
 await assert.rejects(reply(b,phone,"Hola"),/denegado/);
 await reply(a,phone,"Respuesta de prueba");
 assert.equal(store.history(a,phone).length,3);
 assert.throws(()=>store.assign(a,phone,"asesor2"),/Forbidden/);
 store.assign(d,phone,"asesor2");
 assert.equal(store.list(a).length,0);assert.equal(store.history(b,phone).length,3);
 db.prepare("INSERT INTO optouts VALUES (?,?)").run(phone,new Date().toISOString());
 await assert.rejects(reply(b,phone,"Hola"),/excluido/);
 assert.equal(calls,2);
 db.close();db=openStore(dir);store=init(db);assert.equal(store.history(b,phone).length,3);
 }finally{db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
