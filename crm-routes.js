"use strict";
const {authenticate}=require("./crm-access");
const {createReply}=require("./crm-reply");
const path=require("node:path");
function register(app,db,store,env=process.env){
 const reply=createReply(db,env);
 const first=require("./crm-first-contact").createFirstContact(db,env);
 const origin="https://whatsapp-meta-integration-lzm9.onrender.com";
 let failures=0,lockedUntil=0;
 function auth(req,res,next){
 res.set("Cache-Control","no-store");
 res.set("X-Content-Type-Options","nosniff");
 if(env.CRM_ENABLED!=="true")return res.sendStatus(503);
 if(Date.now()<lockedUntil)return res.sendStatus(429);
 const h=req.get("authorization")||"";
 let user=null;
 if(h.startsWith("Basic ")&&h.length<4096){
 const decoded=Buffer.from(h.slice(6),"base64").toString("utf8"),i=decoded.indexOf(":");
 if(i>0)user=authenticate(decoded.slice(0,i),decoded.slice(i+1),env);
 }
 if(!user){if(++failures>=10){lockedUntil=Date.now()+60000;failures=0;}res.set("WWW-Authenticate",'Basic realm="INEDU CRM"');return res.sendStatus(401);}
 failures=0;req.crmUser=user;next();
 }
 function write(req,res,next){if(req.get("origin")!==origin||!req.is("application/json"))return res.sendStatus(403);next();}
 function safe(fn){return async(req,res)=>{try{res.json(await fn(req));}catch(e){const allowed=["Forbidden","Acceso denegado","Mensaje inválido","Contacto excluido","Ventana de atención cerrada","Envíos suspendidos","API no configurada","Revisar resultado antes de reenviar","Plantilla no configurada","Teléfono o consentimiento inválido","Contacto ya registrado","Conversación existente: solicitar asignación"];res.status(allowed.includes(e.message)?400:500).json({error:allowed.includes(e.message)?e.message:"Operación no disponible"});}}}
 app.get("/crm",auth,(req,res)=>{res.set("Content-Security-Policy","default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");res.sendFile(path.join(__dirname,"crm-ui.html"));});
 app.get("/crm/api/me",auth,safe(req=>req.crmUser));
 app.get("/crm/api/stats",auth,(req,res)=>{
   if(!["director","supervisor"].includes(req.crmUser.role))return res.sendStatus(403);
   const counts=db.prepare("SELECT owner,COUNT(*) AS total FROM crm_conversations GROUP BY owner").all();
   const replies=db.prepare("SELECT actor,COUNT(*) AS total FROM crm_messages WHERE direction='out' AND date(created,'-3 hours')=date('now','-3 hours') GROUP BY actor").all();
   res.json({unassigned:counts.find(x=>x.owner===null)?.total||0,advisors:["asesor1","asesor2"].map(id=>({id,clients:counts.find(x=>x.owner===id)?.total||0,repliesToday:replies.find(x=>x.actor===id)?.total||0}))});
 });
 app.get("/crm/api/conversations",auth,safe(req=>store.list(req.crmUser)));
 app.get("/crm/api/history",auth,safe(req=>store.history(req.crmUser,req.query.phone)));
 app.post("/crm/api/assign",auth,write,safe(req=>{store.assign(req.crmUser,req.body?.phone,req.body?.target);return {ok:true};}));
 app.post("/crm/api/first-contact",auth,write,safe(req=>first(req.crmUser,req.body)));
 app.post("/crm/api/reply",auth,write,safe(req=>reply(req.crmUser,req.body?.phone,req.body?.body)));
}
module.exports={register};
