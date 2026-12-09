"use strict";
const {canView}=require("./crm-access");
const guard=require("./crm-send-guard");
function createResume(db,env=process.env,request=fetch){
 db.exec("CREATE TABLE IF NOT EXISTS crm_resume_attempts(id TEXT PRIMARY KEY,phone TEXT NOT NULL,actor TEXT NOT NULL,proof TEXT NOT NULL,created TEXT NOT NULL)");
 return async(user,input)=>{
 if(env.CRM_FIRST_CONTACT_ENABLED!=="true"||env.CRM_REPLY_ENABLED!=="true"||env.SALES_PANEL_ENABLED!=="true")throw Error("Envíos suspendidos");
 const phone=input?.phone,proof=typeof input?.proof==="string"?input.proof.trim():"";
 if(typeof phone!=="string"||!/^549\d{10}$/.test(phone)||input?.consent!==true||proof.length<5||proof.length>250)throw Error("Teléfono o consentimiento inválido");
 const c=db.prepare("SELECT owner FROM crm_conversations WHERE phone=?").get(phone);
 if(!c?.owner||!canView(user,c.owner))throw Error("Acceso denegado");
 if(db.prepare("SELECT 1 FROM optouts WHERE phone=?").get(phone))throw Error("Contacto excluido");
 if(db.prepare("SELECT 1 FROM sqlite_master WHERE type=\'table\' AND name=\'crm_imported\'").get()&&db.prepare("SELECT 1 FROM crm_imported WHERE phone=?").get(phone)&&!db.prepare("SELECT 1 FROM crm_messages WHERE phone=?").get(phone))throw Error("Conversación existente: solicitar asignación");
 const template=env.CRM_RESUME_TEMPLATE;
 if(!template||!env.WHATSAPP_ACCESS_TOKEN)throw Error("Plantilla no configurada");
 const last=db.prepare("SELECT MAX(created) AS stamp FROM crm_messages WHERE phone=? AND direction='in'").get(phone).stamp;
 const age=Date.now()-Date.parse(last);
 if(Number.isFinite(age)&&age>=0&&age<86400000)throw Error("Ventana abierta: enviá una respuesta normal");
 const id=require("node:crypto").randomUUID(),created=new Date().toISOString();
 if(db.prepare("SELECT 1 FROM crm_resume_attempts WHERE phone=? AND created>?").get(phone,new Date(Date.now()-86400000).toISOString()))throw Error("Seguimiento ya intentado hoy");
 guard.reserve(db,phone,"resume",template,id);
 db.prepare("INSERT INTO crm_resume_attempts VALUES (?,?,?,?,?)").run(id,phone,user.id,proof,created);
 try{
 const res=await request("https://graph.facebook.com/v25.0/1532349986636523/messages",{method:"POST",headers:{Authorization:"Bearer "+env.WHATSAPP_ACCESS_TOKEN,"Content-Type":"application/json"},body:JSON.stringify({messaging_product:"whatsapp",to:phone,type:"template",template:{name:template,language:{code:"es_AR"}}}),signal:AbortSignal.timeout(15000)});
 const data=await res.json(),mid=data.messages?.[0]?.id;
 if(!res.ok||typeof mid!=="string"||!mid)throw Error("Resultado incierto");
 db.exec("BEGIN IMMEDIATE");try{db.prepare("INSERT OR IGNORE INTO crm_messages(id,phone,direction,body,actor,created) VALUES (?,?,'out',?,?,?)").run(mid,phone,"[Plantilla comercial: "+template+"]",user.id,created);db.prepare("UPDATE crm_conversations SET updated=? WHERE phone=?").run(created,phone);guard.finish(db,id,"accepted");db.exec("COMMIT");}catch(e){db.exec("ROLLBACK");throw e;}
 return {status:"accepted"};
 }catch(e){guard.finish(db,id,"review");throw Error("Revisar resultado antes de reenviar");}
 };
}
module.exports={createResume};
