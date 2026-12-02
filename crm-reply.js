"use strict";
const {canView}=require("./crm-access");
const PHONE="1532349986636523";
function createReply(db,env=process.env,request=fetch){
 db.exec("CREATE TABLE IF NOT EXISTS crm_reply_attempts(id TEXT PRIMARY KEY, phone TEXT NOT NULL, actor TEXT NOT NULL, body TEXT NOT NULL, created TEXT NOT NULL, status TEXT NOT NULL)");
 return async function reply(user,phone,body){
 if(env.CRM_REPLY_ENABLED!=="true")throw Error("Envíos suspendidos");
 if(typeof phone!=="string"||!/^549\d{10}$/.test(phone)||typeof body!=="string"||!body.trim()||body.length>4096)throw Error("Mensaje inválido");
 const c=db.prepare("SELECT owner FROM crm_conversations WHERE phone=?").get(phone);
 if(!c||!c.owner||!canView(user,c.owner))throw Error("Acceso denegado");
 const optout=db.prepare("SELECT created FROM optouts WHERE phone=?").get(phone);
 const last=db.prepare("SELECT MAX(created) AS stamp FROM crm_messages WHERE phone=? AND direction='in'").get(phone).stamp;
 if(optout){
 const recent=db.prepare("SELECT body,created FROM crm_messages WHERE phone=? AND direction='in' ORDER BY created DESC,id DESC LIMIT 1").get(phone);
 const blocked=["no quiero información","no quiero informacion","no estoy interesado","baja","stop","no me contacten"];
 if(!recent||!(Date.parse(recent.created)>Date.parse(optout.created))||blocked.includes(recent.body.trim().toLowerCase())||recent.body.startsWith("[Mensaje no textual:"))throw Error("Contacto excluido");
 }
 const age=Date.now()-Date.parse(last);
 if(!Number.isFinite(age)||age<0||age>=86400000)throw Error("Ventana de atención cerrada");
 if(!env.WHATSAPP_ACCESS_TOKEN)throw Error("API no configurada");
 const id=require("node:crypto").randomUUID(),created=new Date().toISOString();
 require("./crm-send-guard").reserve(db,phone,"text",body,id);
 db.prepare("INSERT INTO crm_reply_attempts VALUES (?,?,?,?,?,?)").run(id,phone,user.id,body,created,"pending");
 try{
 const res=await request("https://graph.facebook.com/v25.0/"+PHONE+"/messages",{method:"POST",headers:{Authorization:"Bearer "+env.WHATSAPP_ACCESS_TOKEN,"Content-Type":"application/json"},body:JSON.stringify({messaging_product:"whatsapp",to:phone,type:"text",text:{body}}),signal:AbortSignal.timeout(15000)});
 const data=await res.json(),mid=data.messages?.[0]?.id;
 if(!res.ok||typeof mid!=="string"||!mid)throw Error("Resultado incierto");
 db.exec("BEGIN IMMEDIATE");
 try{
 db.prepare("INSERT OR IGNORE INTO crm_messages(id,phone,direction,body,actor,created) VALUES (?,?,'out',?,?,?)").run(mid,phone,body,user.id,created);
 db.prepare("UPDATE crm_conversations SET updated=? WHERE phone=?").run(created,phone);
 db.prepare("UPDATE crm_reply_attempts SET status='accepted' WHERE id=?").run(id);
 require("./crm-send-guard").finish(db,id,"accepted");
 db.exec("COMMIT");
 }catch(e){db.exec("ROLLBACK");throw e;}
 return {status:"accepted",id:mid};
 }catch(e){require("./crm-send-guard").finish(db,id,"review");db.prepare("UPDATE crm_reply_attempts SET status='review' WHERE id=?").run(id);throw Error("Revisar resultado antes de reenviar");}
 };
}
module.exports={createReply};
