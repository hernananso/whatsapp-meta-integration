"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {openStore}=require("./sales-panel");
const {init}=require("./crm-store");
test("commercial profiles preserve ownership and prevent stale updates",()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"crm-profile-"));let db=openStore(dir);
 try{
 let store=init(db);
 const a={id:"asesor1"},b={id:"asesor2"},d={id:"director"},phone="5491112345678";
 store.assign(d,phone,"asesor1");
 assert.equal(store.profile(a,phone).revision,0);
 assert.throws(()=>store.profile(b,phone),/Forbidden/);
 const input={name:"Cliente ficticio",course:"Enfermería",stage:"seguimiento",notes:"Nota interna",revision:0};
 assert.throws(()=>store.saveProfile(b,phone,input),/Forbidden/);
 const saved=store.saveProfile(a,phone,input);
 assert.equal(saved.revision,1);
 assert.throws(()=>store.saveProfile(a,phone,input),/Ficha modificada/);
 assert.throws(()=>store.saveProfile(a,phone,{...input,revision:1,stage:"invalid"}),/Ficha inválida/);
 assert.equal(store.list(a)[0].name,input.name);
 assert.equal(store.list(b).length,0);
 assert.equal(store.saveProfile(a,phone,{...input,revision:1,stage:"inscripto"}).stage,"inscripto");
 assert.equal(store.list(d)[0].stage,"inscripto");
 store.assign(d,phone,"asesor2");
 assert.throws(()=>store.profile(a,phone),/Forbidden/);
 assert.equal(store.profile(b,phone).notes,input.notes);
 db.close();db=openStore(dir);store=init(db);
 assert.equal(store.profile(b,phone).stage,"inscripto");
 assert.equal(store.profile(b,phone).revision,2);
 }finally{db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
