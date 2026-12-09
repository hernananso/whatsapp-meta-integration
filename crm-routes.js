"use strict";
const {authenticate}=require("./crm-access");
const {createReply}=require("./crm-reply");
const path=require("node:path");
function register(app,db,store,env=process.env){
 require("./crm-delivery").init(db);
 const quick=require('./crm-quick-replies').init(db);
 const reply=createReply(db,env);
 const media=require("./crm-media-store").initMedia(db,env.CRM_MEDIA_DIR||"/var/data/crm-media");
 const sendMedia=require("./crm-media-send").createMediaSender(db,media,env);
 const resume=require("./crm-resume").createResume(db,env);
 const first=require("./crm-first-contact").createFirstContact(db,env);
 const origin="https://whatsapp-meta-integration-lzm9.onrender.com";
 const crypto=require("node:crypto");
 const sessions=new Map();
 const ttl=8*60*60*1000;
 let failures=0,lockedUntil=0;
 const token=req=>(req.get("cookie")||"").match(/(?:^|;\s*)crm_session=([a-f0-9]{64})(?:;|$)/)?.[1];
 function auth(req,res,next){
 res.set("Cache-Control","no-store");
 res.set("X-Content-Type-Options","nosniff");
 if(env.CRM_ENABLED!=="true")return res.sendStatus(503);
 const key=token(req),session=sessions.get(key);
 if(!session||session.expires<=Date.now()){sessions.delete(key);return req.path==="/crm"?res.redirect("/crm/login"):res.status(401).json({error:"Sesión vencida"});}
 req.crmUser=session.user;next();
 }
 app.get("/crm/login",(req,res)=>{
 if(env.CRM_ENABLED!=="true")return res.sendStatus(503);
 res.set("Cache-Control","no-store");
 res.set("Content-Security-Policy","default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self'; media-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
 res.type("html").send('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>INEDU | Acceso</title><style>body{background:#eef2f7;font:16px system-ui;color:#123c76}main{max-width:380px;margin:12vh auto;background:white;padding:28px;border-radius:14px}label,input,button{display:block;width:100%;box-sizing:border-box;margin:10px 0}input,button{padding:12px;font:inherit}button{background:#123c76;color:white;border:0;border-radius:8px}</style><main><h1>INEDU · Asesoramiento</h1><form id="login"><label>Usuario<input id="u" autocomplete="username" required></label><label>Contraseña<input id="p" type="password" autocomplete="current-password" required></label><button>Ingresar</button><p id="notice" role="status"></p></form></main><script>document.getElementById("login").onsubmit=async e=>{e.preventDefault();try{const r=await fetch("/crm/api/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:document.getElementById("u").value,password:document.getElementById("p").value})});if(r.ok)location.replace("/crm");else document.getElementById("notice").textContent="Acceso no disponible. Revisá tus credenciales o intentá más tarde."}catch{document.getElementById("notice").textContent="Error de conexión"}}</script></html>');
 });
 app.post("/crm/api/login",write,(req,res)=>{
 res.set("Cache-Control","no-store");
 if(env.CRM_ENABLED!=="true")return res.sendStatus(503);
 if(Date.now()<lockedUntil)return res.sendStatus(429);
 const user=authenticate(req.body?.username,req.body?.password,env);
 if(!user){if(++failures>=10){lockedUntil=Date.now()+60000;failures=0;}return res.sendStatus(401);}
 failures=0;for(const [k,v] of sessions)if(v.expires<=Date.now())sessions.delete(k);
 sessions.delete(token(req));if(sessions.size>=1000)return res.sendStatus(503);
 const key=crypto.randomBytes(32).toString("hex");sessions.set(key,{user,expires:Date.now()+ttl});
 res.cookie("crm_session",key,{httpOnly:true,secure:true,sameSite:"strict",path:"/crm",maxAge:ttl});res.json({ok:true});
 });
 app.post("/crm/api/logout",write,(req,res)=>{
 sessions.delete(token(req));res.clearCookie("crm_session",{httpOnly:true,secure:true,sameSite:"strict",path:"/crm"});res.json({ok:true});
 });
 function write(req,res,next){if(req.get("origin")!==origin||!req.is("application/json"))return res.sendStatus(403);next();}
 function safe(fn){return async(req,res)=>{try{res.json(await fn(req));}catch(e){const allowed=["Forbidden","Acceso denegado","Mensaje inválido","Contacto excluido","Ventana de atención cerrada","Envíos suspendidos","API no configurada","Revisar resultado antes de reenviar","Plantilla no configurada","Ventana abierta: enviá una respuesta normal","Seguimiento ya intentado hoy","Teléfono o consentimiento inválido","Contacto ya registrado","Conversación existente: solicitar asignación","Respuesta rápida inválida","Respuesta rápida modificada: actualizar","Seguimiento inválido","Seguimiento modificado: actualizar","Contacto asignado a otro asesor","Importación inválida","Ficha inválida","Ficha modificada: actualizar antes de guardar"];res.status(allowed.includes(e.message)?400:500).json({error:allowed.includes(e.message)?e.message:"Operación no disponible"});}}}
 app.get("/crm",auth,(req,res)=>{res.set("Content-Security-Policy","default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self'; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");res.sendFile(path.join(__dirname,"crm-ui.html"));});
 app.get("/crm/api/me",auth,safe(req=>({...req.crmUser,firstEnabled:req.crmUser.role==="advisor"&&env.CRM_FIRST_CONTACT_ENABLED==="true"&&env.SALES_PANEL_ENABLED==="true"&&!!env["CRM_TEMPLATE_"+req.crmUser.id.toUpperCase()],resumeEnabled:!!env.CRM_RESUME_TEMPLATE&&env.CRM_FIRST_CONTACT_ENABLED==="true"&&env.CRM_REPLY_ENABLED==="true"&&env.SALES_PANEL_ENABLED==="true",replyEnabled:env.CRM_REPLY_ENABLED==="true",mediaEnabled:env.CRM_MEDIA_ENABLED==="true"})));
 app.get("/crm/api/stats",auth,(req,res)=>{
   if(!["director","supervisor"].includes(req.crmUser.role))return res.sendStatus(403);
   res.json(require("./crm-stats").calculate(db,store,req.crmUser));
 });
 app.post("/crm/api/followup",auth,write,safe(req=>store.saveFollowup(req.crmUser,req.body?.phone,req.body)));
 app.post("/crm/api/attended",auth,write,safe(req=>store.markAttended(req.crmUser,req.body?.phone,req.body?.ids)));
 app.post("/crm/api/read",auth,write,safe(req=>store.markRead(req.crmUser,req.body?.phone,req.body?.ids)));
 app.get("/crm/api/quick-replies",auth,safe(req=>quick.list(req.crmUser)));
 app.post("/crm/api/quick-replies/save",auth,write,safe(req=>quick.save(req.crmUser,req.body)));
 app.post("/crm/api/quick-replies/delete",auth,write,safe(req=>quick.remove(req.crmUser,req.body)));
 app.get("/crm/api/conversations",auth,safe(req=>store.list(req.crmUser)));
 app.get("/crm/api/profile",auth,safe(req=>store.profile(req.crmUser,req.query.phone)));
 app.post("/crm/api/profile",auth,write,safe(req=>store.saveProfile(req.crmUser,req.body?.phone,req.body)));
 app.get("/crm/api/history",auth,safe(req=>store.history(req.crmUser,req.query.phone).map(m=>{if(m.direction==="out"){const d=db.prepare("SELECT status,error_code FROM crm_delivery WHERE id=?").get(m.id);m={...m,delivery:d||{status:"unknown"}};}const match=m.body.match(/^\[Archivo: ([a-f0-9-]{36})\] (.*)$/s);if(!match)return m;try{const f=media.get(req.crmUser,match[1]);if(f.phone!==m.phone)return m;return {...m,media:{id:f.id,mime:f.mime,caption:match[2]}};}catch{return m;}})));
 app.post("/crm/api/media/upload",auth,(req,res,next)=>{if(req.get("origin")!==origin||env.CRM_MEDIA_ENABLED!=="true")return res.sendStatus(403);next();},require("express").raw({type:["image/jpeg","image/png","application/pdf","audio/ogg","audio/mpeg","audio/webm"],limit:"20mb"}),safe(async req=>{const mime=req.get("content-type");if(mime==="audio/webm"){store.profile(req.crmUser,req.query.phone);const data=await require("./crm-audio-convert").convert(req.body);return media.put(req.crmUser,req.query.phone,"audio/ogg",data);}return media.put(req.crmUser,req.query.phone,mime,req.body);}));
 app.post("/crm/api/media/send",auth,write,safe(req=>sendMedia(req.crmUser,req.body?.phone,req.body?.id,req.body?.caption)));
 app.get("/crm/media/view/:id",auth,(req,res)=>{try{const f=media.get(req.crmUser,req.params.id);if(!["image/jpeg","image/png"].includes(f.mime))return res.sendStatus(404);const url="/crm/api/media/"+encodeURIComponent(f.id);res.set("Content-Security-Policy","default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");res.type("html").send('<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Visor de imagen</title><style>body{margin:0;background:#111;color:white;font:16px system-ui;display:grid;grid-template-rows:auto 1fr;height:100dvh}header{padding:12px;text-align:right}a{color:white}main{min-height:0;display:grid;place-items:center;padding:12px;box-sizing:border-box}img{max-width:100%;max-height:100%;object-fit:contain;min-height:0}</style><header><a href="'+url+'?download=1">Descargar imagen</a></header><main><img src="'+url+'" alt="Imagen adjunta"></main></html>');}catch{return res.sendStatus(404);}});
 app.get("/crm/api/media/:id",auth,(req,res)=>{try{const f=media.get(req.crmUser,req.params.id);res.set("Content-Security-Policy","default-src 'none'; sandbox");res.set("Cross-Origin-Resource-Policy","same-origin");res.type(f.mime);if(req.query.download==="1")res.attachment(f.mime==="audio/ogg"?"audio.ogg":f.mime==="audio/mpeg"?"audio.mp3":f.mime==="application/pdf"?"documento.pdf":f.mime==="image/png"?"imagen.png":"imagen.jpg");if(req.query.download!=="1")res.set("Content-Disposition","inline");res.sendFile(f.file);}catch{return res.sendStatus(404);}});
 app.post("/crm/api/assign",auth,write,safe(req=>{store.assign(req.crmUser,req.body?.phone,req.body?.target);return {ok:true};}));
 app.post("/crm/api/resume",auth,write,safe(req=>resume(req.crmUser,req.body)));
 app.post("/crm/api/import-preview",auth,write,safe(req=>store.importContacts(req.crmUser,req.body?.rows)));
 app.post("/crm/api/import-commit",auth,write,safe(req=>store.importContacts(req.crmUser,req.body?.rows,true)));
 app.post("/crm/api/import-file",auth,(req,res,next)=>{if(req.get("origin")!==origin)return res.sendStatus(403);next();},require("express").raw({type:"application/octet-stream",limit:"5mb"}),safe(req=>{if(!Buffer.isBuffer(req.body))throw Error("Importación inválida");const wb=require("exceljs");return (async()=>{const book=new wb.Workbook();await book.xlsx.load(req.body);const sheet=book.worksheets[0];if(!sheet||sheet.rowCount>501||sheet.columnCount>100)throw Error("Importación inválida");const rows=[];sheet.eachRow(row=>{rows.push(Array.from({length:Math.min(sheet.columnCount,100)},(_,i)=>{const c=row.getCell(i+1);return c.value instanceof Date?c.value.toISOString():c.text;}));});return rows;})();}));
 app.post("/crm/api/add-existing",auth,write,safe(req=>store.addExisting(req.crmUser,req.body)));
 app.post("/crm/api/first-contact",auth,write,safe(req=>first(req.crmUser,req.body)));
 app.post("/crm/api/reply",auth,write,safe(req=>reply(req.crmUser,req.body?.phone,req.body?.body)));
}
module.exports={register};
