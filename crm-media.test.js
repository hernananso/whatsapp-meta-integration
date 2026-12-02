"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {DatabaseSync}=require("node:sqlite");
test("media permissions and simulated sending",async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"crm-media-")),db=new DatabaseSync(":memory:");
 try{
 db.exec("CREATE TABLE optouts(phone TEXT PRIMARY KEY,created TEXT)");
 const crm=require("./crm-store").init(db),store=require("./crm-media-store").initMedia(db,dir);
 const phone="5491112345678",a={id:"asesor1"},b={id:"asesor2"},d={id:"director"};
 crm.assign(d,phone,"asesor1");
 const pdf=Buffer.from("%PDF-1.4\nfixture");
 assert.throws(()=>store.put(b,phone,"application/pdf",pdf),/denegado/);
 assert.throws(()=>store.put(a,phone,"application/pdf",Buffer.from("bad")),/inválido/);
 const f=store.put(a,phone,"application/pdf",pdf);
 assert.deepEqual(fs.readFileSync(store.get(a,f.id).file),pdf);
 assert.throws(()=>store.get(b,f.id),/denegado/);
 let calls=0;
 const send=require("./crm-media-send").createMediaSender(db,store,{CRM_REPLY_ENABLED:"true",CRM_MEDIA_ENABLED:"true",WHATSAPP_ACCESS_TOKEN:"fake"},async(url,opts)=>{calls++;assert.match(url,/1532349986636523/);if(calls===1)return {ok:true,json:async()=>({id:"media-1"})};assert.equal(JSON.parse(opts.body).type,"document");return {ok:true,json:async()=>({messages:[{id:"out-1"}]})}});
 await assert.rejects(send(a,phone,f.id),/Ventana/);
 crm.recordIncoming(phone,"in-1","Hola");
 await assert.rejects(send(b,phone,f.id),/denegado/);
 await send(a,phone,f.id,"Programa");
 assert.equal(calls,2);assert.match(crm.history(a,phone)[1].body,/Archivo/);
 crm.assign(d,phone,"asesor2");assert.throws(()=>store.get(a,f.id),/denegado/);assert.equal(store.get(b,f.id).id,f.id);
 }finally{db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
test("FFmpeg converts WebM Opus to OGG",async()=>{
 const binary=require("ffmpeg-static");
 const result=require("node:child_process").spawnSync(binary,["-v","error","-f","lavfi","-i","sine=frequency=440:duration=0.2","-c:a","libopus","-f","webm","pipe:1"]);
 assert.equal(result.status,0);
 const audio=await require("./crm-audio-convert").convert(result.stdout);
 assert.equal(audio.subarray(0,4).toString(),"OggS");
});

test("external media attaches only to verified external message and deduplicates",async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"crm-echo-")),db=new DatabaseSync(":memory:");
 try{
 const crm=require("./crm-store").init(db),store=require("./crm-media-store").initMedia(db,dir);
 const phone="5491112345678",pdf=Buffer.from("%PDF-1.4\nfixture");
 crm.assign({id:"director"},phone,"asesor1");
 crm.recordEcho(phone,"echo-1","[Mensaje externo: document]",new Date().toISOString());
 let calls=0;
 const receive=require("./crm-media-receive").createReceiver(db,store,{CRM_MEDIA_ENABLED:"true",WHATSAPP_ACCESS_TOKEN:"fake"},async()=>{calls++;return calls===1?{ok:true,json:async()=>({url:"https://lookaside.fbsbx.com/file",mime_type:"application/pdf",file_size:pdf.length})}:new Response(pdf)});
 const m={id:"echo-1",type:"document",document:{id:"123",mime_type:"application/pdf",caption:"Programa"}};
 await receive(phone,m);assert.equal(calls,0);
 await receive(phone,m,true);await receive(phone,m,true);assert.equal(calls,2);
 assert.match(crm.history({id:"asesor1"},phone)[0].body,/Archivo: .*Programa/);
 }finally{db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
