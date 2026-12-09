"use strict";
const {profiles}=require("./crm-access");
const {normalize}=require("./sales-panel");
function createFirstContact(db,env=process.env,request=fetch){
 return async function first(user,input){
 if(!user||profiles[user.id]?.role!=="advisor")throw Error("Acceso denegado");
 if(env.CRM_FIRST_CONTACT_ENABLED!=="true"||env.SALES_PANEL_ENABLED!=="true")throw Error("Envíos suspendidos");
 const template=env["CRM_TEMPLATE_"+user.id.toUpperCase()];
 if(!template||!env.WHATSAPP_ACCESS_TOKEN)throw Error("Plantilla no configurada");
 const phone=normalize(input?.phone),proof=typeof input?.proof==="string"?input.proof.trim():"";
 if(!phone||input?.consent!==true||proof.length<5||proof.length>250)throw Error("Teléfono o consentimiento inválido");
 const created=new Date().toISOString();
 db.exec("BEGIN IMMEDIATE");
 try{
 if(db.prepare("SELECT 1 FROM optouts WHERE phone=?").get(phone))throw Error("Contacto excluido");
 if(db.prepare("SELECT 1 FROM contacts WHERE phone=?").get(phone))throw Error("Contacto ya registrado");
 const existing=db.prepare("SELECT owner FROM crm_conversations WHERE phone=?").get(phone);
 if(existing&&(input.imported!==true||existing.owner!==user.id||!db.prepare("SELECT 1 FROM crm_imported WHERE phone=?").get(phone)||db.prepare("SELECT 1 FROM crm_messages WHERE phone=?").get(phone)))throw Error("Conversación existente: solicitar asignación");
 if(!existing&&input.imported===true)throw Error("Acceso denegado");
 db.prepare("INSERT INTO contacts VALUES (?,?,?,?,NULL)").run(phone,proof,created,"pending");
 if(!existing){db.prepare("INSERT INTO crm_conversations(phone,owner,updated) VALUES (?,?,?)").run(phone,user.id,created);
 db.prepare("INSERT INTO crm_assignments(phone,previous_owner,new_owner,actor,created) VALUES (?,NULL,?,?,?)").run(phone,user.id,user.id,created);}
 db.exec("COMMIT");
 }catch(e){db.exec("ROLLBACK");throw e;}
 try{
 const response=await request("https://graph.facebook.com/v25.0/1532349986636523/messages",{method:"POST",headers:{Authorization:"Bearer "+env.WHATSAPP_ACCESS_TOKEN,"Content-Type":"application/json"},body:JSON.stringify({messaging_product:"whatsapp",to:phone,type:"template",template:{name:template,language:{code:"es_AR"}}}),signal:AbortSignal.timeout(15000)});
 const data=await response.json(),id=data.messages?.[0]?.id;
 if(!response.ok||typeof id!=="string"||!id)throw Error("Resultado incierto");
 db.exec("BEGIN IMMEDIATE");
 try{
 db.prepare("UPDATE contacts SET status='accepted',message_id=? WHERE phone=?").run(id,phone);
 db.prepare("INSERT OR IGNORE INTO crm_messages(id,phone,direction,body,actor,created) VALUES (?,?,'out',?,?,?)").run(id,phone,"[Plantilla comercial: "+template+"]",user.id,created);
 db.exec("COMMIT");
 }catch(e){db.exec("ROLLBACK");throw e;}
 return {status:"accepted",phone};
 }catch(e){db.prepare("UPDATE contacts SET status='review' WHERE phone=?").run(phone);throw Error("Revisar resultado antes de reenviar");}
 };
}
module.exports={createFirstContact};
