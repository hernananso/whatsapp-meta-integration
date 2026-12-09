"use strict";
function init(db,env=process.env,request=fetch){
 db.exec("CREATE TABLE IF NOT EXISTS crm_welcome_attempts(phone TEXT PRIMARY KEY,created TEXT NOT NULL,status TEXT NOT NULL)");
 return async(phone,profileName,body,stamp)=>{
 if(env.CRM_AUTO_WELCOME_ENABLED!=="true"||env.CRM_REPLY_ENABLED!=="true"||!env.WHATSAPP_ACCESS_TOKEN)return;
 if(!/^549\d{10}$/.test(phone)||!Number.isFinite(stamp)||Date.now()-stamp<0||Date.now()-stamp>=86400000)return;
 if(db.prepare("SELECT 1 FROM optouts WHERE phone=?").get(phone)||db.prepare("SELECT 1 FROM contacts WHERE phone=?").get(phone)||/^(baja|stop|no me contacten|no estoy interesado|no quiero información|no quiero informacion)$/i.test(body.trim()))return;
 const name=typeof profileName==="string"?profileName.replace(/[\r\n\x00-\x1f]/g," ").trim().slice(0,100):"";
 const courses=[["auxiliar en enfermería",/auxiliar (?:en|de) enfermer[ií]a/i],["auxiliar en farmacia",/auxiliar (?:en|de) farmacia/i],["Extraccionista",/extraccionista/i],["Electricista en Inmuebles",/electricista en inmuebles/i],["Gasista de Unidades Unifuncionales",/gasista de unidades unifuncionales/i],["Mecánica Dental",/mec[aá]nica dental/i]];
 const hits=courses.filter(x=>x[1].test(body)),course=hits.length===1?hits[0][0]:"";
 const created=new Date().toISOString();
 const reserved=db.prepare("INSERT OR IGNORE INTO crm_welcome_attempts VALUES (?,?,'pending')").run(phone,created);if(!reserved.changes)return;
 db.prepare("INSERT OR IGNORE INTO crm_profiles(phone,name,course,edited_by,edited_at) VALUES (?,?,?,?,?)").run(phone,name,course,"Bienvenida automática",created);
 const message=(name?"¡Hola, "+name+"!":"¡Hola!")+" 😊 Gracias por comunicarte con INEDU Centros Educativos.\n\n"+(course?"Recibimos tu consulta sobre "+course+". 🎓\n\n":"")+"Un asesor te brindará información a la brevedad, dentro de nuestro horario de atención.";
 try{const res=await request("https://graph.facebook.com/v25.0/1532349986636523/messages",{method:"POST",headers:{Authorization:"Bearer "+env.WHATSAPP_ACCESS_TOKEN,"Content-Type":"application/json"},body:JSON.stringify({messaging_product:"whatsapp",to:phone,type:"text",text:{body:message}}),signal:AbortSignal.timeout(15000)});const data=await res.json(),id=data.messages?.[0]?.id;if(!res.ok||typeof id!=="string"||!id)throw Error("Resultado incierto");db.exec("BEGIN IMMEDIATE");try{db.prepare("INSERT OR IGNORE INTO crm_messages(id,phone,direction,body,actor,created) VALUES (?,?,'out',?,?,?)").run(id,phone,message,"Bienvenida automática",created);db.prepare("UPDATE crm_welcome_attempts SET status='accepted' WHERE phone=?").run(phone);db.exec("COMMIT");}catch(e){db.exec("ROLLBACK");throw e;}}catch(e){db.prepare("UPDATE crm_welcome_attempts SET status='review' WHERE phone=?").run(phone);throw e;}
 };
}
module.exports={init};
