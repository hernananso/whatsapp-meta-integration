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
 await assert.rejects(first(b,input),/excluido/);
 db.prepare("UPDATE optouts SET created=? WHERE phone=?").run(new Date(Date.now()-2000).toISOString(),phone);
 store.recordIncoming(phone,"incoming-new","Quisiera consultar por un curso",new Date(Date.now()-1000).toISOString());
 await reply(b,phone,"Respuesta a tu consulta");
 await assert.rejects(first(b,input),/excluido/);
 assert.equal(calls,3);
 db.close();db=openStore(dir);store=init(db);assert.equal(store.history(b,phone).length,5);
 }finally{db.close();fs.rmSync(dir,{recursive:true,force:true});}
});

test("advisor statistics distinguish responses, failures and manual closure",()=>{
 const db=new (require("node:sqlite").DatabaseSync)(":memory:");
 try{const store=init(db),d={id:"director",role:"director"},phone="5491112345678";
 store.assign(d,phone,"asesor1");
 store.recordIncoming(phone,"q1","Hola","2026-12-02T14:00:00.000Z");
 const insert=db.prepare("INSERT INTO crm_messages(id,phone,direction,body,actor,created) VALUES (?,?,'out','Respuesta',?,?)");
 insert.run("r1",phone,"asesor1","2026-12-02T14:05:00.000Z");
 insert.run("r2",phone,"asesor1","2026-12-02T14:06:00.000Z");
 store.recordIncoming(phone,"q2","Otra consulta","2026-12-02T14:10:00.000Z");
 store.recordEcho(phone,"e1","Externo","2026-12-02T14:11:00.000Z");
 const stats=require("./crm-stats").calculate(db,store,d,new Date("2026-12-02T15:00:00Z"));
 assert.equal(stats.advisors[0].repliesToday,2);assert.equal(stats.advisors[0].attendedToday,1);assert.equal(stats.advisors[0].averageMinutes,5);assert.equal(stats.advisors[0].responseSamples,1);assert.equal(stats.advisors[0].clear,1);
 assert.throws(()=>require("./crm-stats").calculate(db,store,{id:"asesor1",role:"advisor"}),/Forbidden/);
 }finally{db.close();}
});

test("followup access and revision",()=>{const db=new (require("node:sqlite").DatabaseSync)(":memory:");try{const s=init(db),p="5491112345678",a={id:"asesor1"},b={id:"asesor2"},d={id:"director"};s.assign(d,p,"asesor1");assert.throws(()=>s.saveFollowup(b,p,{revision:0,due:"2027-01-01T10:00:00-03:00",reason:"Test"}),/Forbidden/);const f=s.saveFollowup(a,p,{revision:0,due:"2027-01-01T10:00:00-03:00",reason:"Test"});assert.equal(f.due,"2027-01-01T13:00:00.000Z");assert.equal(s.list(a)[0].followup.reason,"Test");assert.throws(()=>s.saveFollowup(a,p,{revision:0,due:"",reason:""}),/modificado/);assert.equal(s.saveFollowup(a,p,{revision:1,due:"",reason:""}).status,"none");}finally{db.close();}});

test("send guard blocks concurrent and uncertain duplicate attempts",()=>{const db=new (require("node:sqlite").DatabaseSync)(":memory:");try{const g=require("./crm-send-guard");g.reserve(db,"p","text","Hola","a");assert.throws(()=>g.reserve(db,"p","text","Hola","b"),/Revisar/);g.finish(db,"a","review");assert.throws(()=>g.reserve(db,"p","text","Hola","c"),/Revisar/);g.reserve(db,"p","text","Otro","d");g.finish(db,"d","accepted");assert.throws(()=>g.reserve(db,"p","text","Otro","e"),/Revisar/);}finally{db.close();}});

test("resume requires consent and assigned owner, preserves history and blocks repeat",async()=>{const db=new (require("node:sqlite").DatabaseSync)(":memory:");try{db.exec("CREATE TABLE optouts(phone TEXT PRIMARY KEY,created TEXT)");const s=init(db),p="5491112345678",a={id:"asesor1"};s.assign({id:"director"},p,"asesor1");s.recordIncoming(p,"old","Hola",new Date(Date.now()-90000000).toISOString());let calls=0;const resume=require("./crm-resume").createResume(db,{CRM_FIRST_CONTACT_ENABLED:"true",CRM_REPLY_ENABLED:"true",SALES_PANEL_ENABLED:"true",CRM_RESUME_TEMPLATE:"retomar_conversacion",WHATSAPP_ACCESS_TOKEN:"fake"},async()=>{calls++;return {ok:true,json:async()=>({messages:[{id:"resume-1"}]})}});const input={phone:p,proof:"Consentimiento registrado",consent:true};await assert.rejects(resume({id:"asesor2"},input),/denegado/);await assert.rejects(resume(a,{...input,consent:false}),/consentimiento/);await resume(a,input);await assert.rejects(resume(a,input),/intentado/);assert.equal(calls,1);assert.equal(s.history(a,p).length,2);}finally{db.close();}});

test("automatic assignment and manual existing contact preserve ownership",()=>{const db=new (require("node:sqlite").DatabaseSync)(":memory:");try{const s=init(db,{CRM_AUTO_ASSIGN_ENABLED:"true",CRM_AUTO_ASSIGN_ADVISORS:"asesor1,asesor2"}),a={id:"asesor1"},b={id:"asesor2"},p="5491112345678",q="5491112345679";s.recordIncoming(p,"one","Hola");s.recordIncoming(q,"two","Hola");s.recordIncoming(p,"three","Otra");assert.equal(s.list(a)[0].phone,p);assert.equal(s.list(b)[0].phone,q);assert.throws(()=>s.addExisting(b,{phone:p,name:"Test",course:"Curso"}),/otro asesor/);const r=s.addExisting(a,{phone:"1112345680",name:"Anterior",course:"Curso"});assert.equal(s.history(a,r.phone).length,0);assert.equal(s.profile(a,r.phone).name,"Anterior");}finally{db.close();}});

test("automatic assignment defaults to advisor one only",()=>{const db=new (require("node:sqlite").DatabaseSync)(":memory:");try{const s=init(db,{CRM_AUTO_ASSIGN_ENABLED:"true"});s.recordIncoming("5491112345678","a","Hola");s.recordIncoming("5491112345679","b","Hola");assert.equal(s.list({id:"asesor1"}).length,2);assert.equal(s.list({id:"asesor2"}).length,0);}finally{db.close();}});

test("quick reply ownership protects institutional and other advisor replies",()=>{const db=new (require("node:sqlite").DatabaseSync)(":memory:");try{const q=require("./crm-quick-replies").init(db),a={id:"asesor1"},b={id:"asesor2"},d={id:"director"},input={course:"General",title:"Hola",body:"Bienvenido"};const institutional=q.save(d,input).id,id=q.save(a,input).id;assert.equal(q.list(b).length,2);assert.throws(()=>q.save(b,{...input,id,revision:1}),/Forbidden/);assert.throws(()=>q.remove(a,{id:institutional,revision:1}),/Forbidden/);q.save(d,{...input,id,revision:1});assert.equal(q.list(a).find(x=>x.id===id).owner,a.id);q.remove(a,{id,revision:2});assert.equal(q.list(b).length,1);}finally{db.close();}});


test("import accepts Argentine international and local phone formats without duplicating contacts",()=>{
 const db=new (require("node:sqlite").DatabaseSync)(":memory:");
 try{
  const store=init(db),user={id:"asesor1"};
  const row=(phone,name="Prueba")=>({phone,name,course:"Extraccionista",email:"",locality:"",lead_date:"2026-12-16"});
  const rows=[
   row("5491112345678"),row("+54 9 11 1234-5678"),row("p:+5491112345678"),
   row("'5491112345679"),row("p:+54\u00a09\u202f11 1234-5680"),
   row("005491112345681"),row("541112345682"),row("1112345683"),
   row("02931234567"),row("549111234568"),row("54911123456844"),
   row("5.4911E+12"),row("5491112345685",""),row("5491112345685")
  ];
  const statuses=["nuevo","duplicado","duplicado","nuevo","nuevo","nuevo","nuevo","nuevo","nuevo","inválido","inválido","inválido","inválido","nuevo"];
  const preview=store.importContacts(user,rows);
  assert.deepEqual(preview.map(r=>r.status),statuses);
  assert.equal(preview[0].phone,"5491112345678");
  assert.equal(preview[8].phone,"5492931234567");
  assert.equal(store.list(user).length,0);
  assert.deepEqual(store.importContacts(user,rows,true).map(r=>r.status),statuses);
  assert.equal(store.list(user).length,8);
  assert.equal(store.history(user,"5491112345678").length,0);
  assert.equal(store.importContacts(user,[row("11 1234-5678")])[0].status,"duplicado");
 }finally{db.close();}
});
