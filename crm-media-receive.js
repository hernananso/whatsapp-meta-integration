"use strict";
const limits={"audio/ogg":16*1024*1024,"audio/mpeg":16*1024*1024,"image/jpeg":5*1024*1024,"image/png":5*1024*1024,"application/pdf":20*1024*1024};
function createReceiver(db,store,env=process.env,request=fetch){
 return async function receive(phone,message,external=false){
 if(env.CRM_MEDIA_ENABLED!=="true")return;
 const media=message.type==="image"?message.image:message.type==="document"?message.document:message.type==="audio"?message.audio:null;
 if(media&&typeof media.mime_type==="string")media.mime_type=media.mime_type.split(";")[0].trim();
 if(!media||!/^\d+$/.test(String(media.id))||!Object.hasOwn(limits,media.mime_type))return;
 const row=db.prepare("SELECT body FROM crm_messages WHERE id=? AND phone=? AND (direction='in' AND ?=0 OR direction='out' AND actor='WhatsApp externo' AND ?=1)").get(message.id,phone,Number(external),Number(external));
 if(!row||row.body.startsWith("[Archivo: "))return;
 const headers={Authorization:"Bearer "+env.WHATSAPP_ACCESS_TOKEN};
 if(!env.WHATSAPP_ACCESS_TOKEN)throw Error("API no configurada");
 const info=await request("https://graph.facebook.com/v25.0/"+media.id+"?phone_number_id=1532349986636523",{headers,redirect:"error",signal:AbortSignal.timeout(15000)});
 if(!info.ok)throw Error("No se pudo consultar archivo");
 const meta=await info.json(),url=new URL(meta.url);
 if(url.protocol!=="https:"||url.username||url.password||url.port||!(url.hostname==="lookaside.fbsbx.com"||url.hostname.endsWith(".fbcdn.net")))throw Error("Origen de archivo inválido");
 if(String(meta.mime_type).split(";")[0].trim()!==media.mime_type||!Number.isFinite(Number(meta.file_size))||Number(meta.file_size)<=0||Number(meta.file_size)>limits[media.mime_type])throw Error("Archivo inválido");
 const res=await request(url,{headers,redirect:"error",signal:AbortSignal.timeout(30000)});
 if(!res.ok||!res.body)throw Error("No se pudo descargar archivo");
 const reader=res.body.getReader(),chunks=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limits[media.mime_type])throw Error("Archivo demasiado grande");chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
 const data=Buffer.concat(chunks);
 if(size!==Number(meta.file_size))throw Error("Archivo incompleto");
 const current=db.prepare("SELECT body FROM crm_messages WHERE id=? AND phone=?").get(message.id,phone);
 if(!current||current.body.startsWith("[Archivo: "))return;
 const saved=store.putIncoming(phone,media.mime_type,data);
 db.prepare("UPDATE crm_messages SET body=? WHERE id=? AND phone=?").run("[Archivo: "+saved.id+"] "+String(media.caption||"").slice(0,1024),message.id,phone);
 };
}
module.exports={createReceiver};
