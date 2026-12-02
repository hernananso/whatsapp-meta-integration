"use strict";
const fs=require("node:fs");
const {canView}=require("./crm-access");
const PHONE="1532349986636523";
function createMediaSender(db,store,env=process.env,request=fetch){
 return async function send(user,phone,id,caption=""){
 if(env.CRM_REPLY_ENABLED!=="true"||env.CRM_MEDIA_ENABLED!=="true")throw Error("Envíos suspendidos");
 if(typeof caption!=="string"||caption.length>1024)throw Error("Archivo inválido");
 const c=db.prepare("SELECT owner FROM crm_conversations WHERE phone=?").get(phone);
 if(!c||!c.owner||!canView(user,c.owner))throw Error("Acceso denegado");
 const file=store.get(user,id);
 if(file.phone!==phone)throw Error("Acceso denegado");
 function check(){
 const current=db.prepare("SELECT owner FROM crm_conversations WHERE phone=?").get(phone);
 if(!current||!current.owner||!canView(user,current.owner))throw Error("Acceso denegado");
 const last=db.prepare("SELECT body,created FROM crm_messages WHERE phone=? AND direction='in' ORDER BY created DESC,id DESC LIMIT 1").get(phone);
 const age=Date.now()-Date.parse(last?.created);
 if(!Number.isFinite(age)||age<0||age>=86400000)throw Error("Ventana de atención cerrada");
 const optout=db.prepare("SELECT created FROM optouts WHERE phone=?").get(phone);
 if(optout){
 const blocked=["no quiero información","no quiero informacion","no estoy interesado","baja","stop","no me contacten"];
 if(!last||!(Date.parse(last.created)>Date.parse(optout.created))||blocked.includes(last.body.trim().toLowerCase())||last.body.startsWith("[Mensaje no textual:"))throw Error("Contacto excluido");
 }
 }
 check();
 if(!env.WHATSAPP_ACCESS_TOKEN)throw Error("API no configurada");
 const headers={Authorization:"Bearer "+env.WHATSAPP_ACCESS_TOKEN};
 const form=new FormData();form.append("messaging_product","whatsapp");form.append("type",file.mime);
 const filename=file.mime==="audio/ogg"?"audio.ogg":file.mime==="audio/mpeg"?"audio.mp3":file.mime==="application/pdf"?"documento.pdf":file.mime==="image/png"?"imagen.png":"imagen.jpg";
 const original=fs.readFileSync(file.file);
 const payload=file.mime==="audio/ogg"?await require("./crm-audio-convert").convert(original,"ogg"):original;
 form.append("file",new Blob([payload],{type:file.mime}),filename);
 const base="https://graph.facebook.com/v25.0/"+PHONE;
 const upload=await request(base+"/media",{method:"POST",headers,body:form,signal:AbortSignal.timeout(30000)});
 const uploaded=await upload.json();if(!upload.ok||typeof uploaded.id!=="string")throw Error("No se pudo cargar el archivo");
 check();
 const type=file.mime.startsWith("audio/")?"audio":file.mime==="application/pdf"?"document":"image";
 const media={id:uploaded.id,...(caption&&type!=="audio"?{caption}:{}),...(type==="document"?{filename}:{})};
 const attempt=require("node:crypto").randomUUID();
 require("./crm-send-guard").reserve(db,phone,"media",id+"\n"+caption,attempt);
 try{
 const result=await request(base+"/messages",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({messaging_product:"whatsapp",to:phone,type,[type]:media}),signal:AbortSignal.timeout(15000)});
 const data=await result.json(),mid=data.messages?.[0]?.id;
 if(!result.ok||typeof mid!=="string")throw Error("Revisar resultado antes de reenviar");
 const created=new Date().toISOString();
 db.exec("BEGIN IMMEDIATE");
 try{
 db.prepare("INSERT OR IGNORE INTO crm_messages(id,phone,direction,body,actor,created) VALUES (?,?,'out',?,?,?)").run(mid,phone,"[Archivo: "+id+"] "+(type==="audio"?"":caption),user.id,created);
 db.prepare("UPDATE crm_conversations SET updated=? WHERE phone=?").run(created,phone);
 require("./crm-send-guard").finish(db,attempt,"accepted");
 db.exec("COMMIT");
 }catch(e){db.exec("ROLLBACK");throw Error("Revisar resultado antes de reenviar");}
 return {status:"accepted",id:mid};
 }catch(e){require("./crm-send-guard").finish(db,attempt,"review");throw Error("Revisar resultado antes de reenviar");}
 };
}
module.exports={createMediaSender};
