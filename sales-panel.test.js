const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {openStore,register,handleEvent,normalize}=require("./sales-panel");
test("normalization",()=>{assert.equal(normalize("11 1234 5678"),"5491112345678");assert.equal(normalize("123"),null)});
test("panel controls and persistent optouts",async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"sales-test-"));
 let db=openStore(dir);
 try{
 const routes={};const app={get:(p,...h)=>routes["GET "+p]=h,post:(p,...h)=>routes["POST "+p]=h};
 const env={SALES_PANEL_PASSWORD:"test-password-123",SALES_PANEL_ENABLED:"false",WHATSAPP_ACCESS_TOKEN:"fake"};
 let calls=0;
 register(app,db,env,async(url,options)=>{calls++;assert.match(url,/1532349986636523\/messages$/);assert.equal(JSON.parse(options.body).template.name,"primer_contacto_comercial");return {ok:true,json:async()=>({messages:[{id:"fake-id"}]})}});
 const auth="Basic "+Buffer.from("eliana:"+env.SALES_PANEL_PASSWORD).toString("base64");
 async function send(body,headers={}){
 const req={body,get:k=>({...{authorization:auth,origin:"https://whatsapp-meta-integration-lzm9.onrender.com"},...headers})[k],is:()=>true};
 const res={code:200,set(){return this},status(n){this.code=n;return this},sendStatus(n){this.code=n;return this},json(v){this.value=v;return this}};
 const [a,b]=routes["POST /asesoramiento/send"];await a(req,res,()=>b(req,res));return res.code;
 }
 const body={phone:"1112345678",proof:"Formulario autorizado de prueba",consent:true};
 assert.equal(await send(body,{authorization:""}),401);
 assert.equal(await send(body),503);
 env.SALES_PANEL_ENABLED="true";
 assert.equal(await send(body,{origin:"https://invalid.example"}),403);
 assert.equal(await send({...body,consent:false}),400);
 assert.equal(await send(body),200);
 assert.equal(await send(body),409);
 handleEvent(db,{metadata:{phone_number_id:"1532349986636523"},messages:[{from:"5491112345679",button:{text:"No quiero información"}}]});
 assert.equal(await send({...body,phone:"1112345679"}),409);
 assert.equal(calls,1);
 db.close();db=openStore(dir);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM contacts").get().n,1);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM optouts").get().n,1);
 }finally{db.close();fs.rmSync(dir,{recursive:true,force:true})}
});
