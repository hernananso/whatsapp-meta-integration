"use strict";
const {profiles}=require("./crm-access");
function init(db){
 db.exec("CREATE TABLE IF NOT EXISTS crm_quick_replies(id INTEGER PRIMARY KEY AUTOINCREMENT,course TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL,actor TEXT NOT NULL,updated TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1)");
 if(!db.prepare("PRAGMA table_info(crm_quick_replies)").all().some(c=>c.name==="owner"))db.exec("ALTER TABLE crm_quick_replies ADD COLUMN owner TEXT NOT NULL DEFAULT 'institutional'");
 function role(user){if(!user||!Object.hasOwn(profiles,user.id))throw Error("Forbidden");return profiles[user.id].role;}
 function allowed(user,id){const r=role(user),q=db.prepare("SELECT owner FROM crm_quick_replies WHERE id=?").get(id);if(r==="advisor"&&q?.owner!==user.id)throw Error("Forbidden");}
 function list(user){role(user);return db.prepare("SELECT * FROM crm_quick_replies ORDER BY course COLLATE NOCASE,title COLLATE NOCASE,id").all();}
 function save(user,input){const rrole=role(user);const fields={};for(const [key,max] of Object.entries({course:150,title:150,body:4096})){if(typeof input?.[key]!=="string"||!input[key].trim()||input[key].length>max)throw Error("Respuesta rápida inválida");fields[key]=input[key].trim();}
 const args=[fields.course,fields.title,fields.body,user.id,new Date().toISOString()];
 if(input.id==null){const r=db.prepare("INSERT INTO crm_quick_replies(course,title,body,actor,updated,owner) VALUES (?,?,?,?,?,?)").run(...args,rrole==="advisor"?user.id:"institutional");return {id:Number(r.lastInsertRowid)};}
 if(!Number.isSafeInteger(input.id)||!Number.isSafeInteger(input.revision))throw Error("Respuesta rápida inválida");
 allowed(user,input.id);
 const r=db.prepare("UPDATE crm_quick_replies SET course=?,title=?,body=?,actor=?,updated=?,revision=revision+1 WHERE id=? AND revision=?").run(...args,input.id,input.revision);if(!r.changes)throw Error("Respuesta rápida modificada: actualizar");return {id:input.id};}
 function remove(user,input){role(user);if(!Number.isSafeInteger(input?.id)||!Number.isSafeInteger(input?.revision))throw Error("Respuesta rápida inválida");allowed(user,input.id);const r=db.prepare("DELETE FROM crm_quick_replies WHERE id=? AND revision=?").run(input.id,input.revision);if(!r.changes)throw Error("Respuesta rápida modificada: actualizar");return {ok:true};}
 return {list,save,remove};
}
module.exports={init};
