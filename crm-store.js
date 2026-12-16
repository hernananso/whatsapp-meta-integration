"use strict";
const {canView,canAssign}=require("./crm-access");
function normalizeImportedPhone(value){
 if(typeof value!=="string")return null;
 let n=value.trim().replace(/^['’]\s*/,"").replace(/^p:\s*/i,"").replace(/[\s+()-]/g,"");
 if(/^00549\d{10}$/.test(n))n=n.slice(2);
 if(/^0054\d{10}$/.test(n))n=n.slice(2);
 if(n.startsWith("549"))return /^549\d{10}$/.test(n)?n:null;
 if(/^54\d{10}$/.test(n))n="549"+n.slice(2);
 if(/^0\d{10}$/.test(n))n=n.slice(1);
 return /^549\d{10}$/.test(n)?n:/^\d{10}$/.test(n)?"549"+n:null;
}
function init(db,env=process.env){
 db.exec("PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS crm_conversations(phone TEXT PRIMARY KEY, owner TEXT CHECK(owner IN ('asesor1','asesor2')), updated TEXT NOT NULL); CREATE TABLE IF NOT EXISTS crm_messages(id TEXT PRIMARY KEY, phone TEXT NOT NULL REFERENCES crm_conversations(phone), direction TEXT NOT NULL CHECK(direction IN ('in','out')), body TEXT NOT NULL, actor TEXT, created TEXT NOT NULL); CREATE TABLE IF NOT EXISTS crm_assignments(id INTEGER PRIMARY KEY, phone TEXT NOT NULL REFERENCES crm_conversations(phone), previous_owner TEXT, new_owner TEXT NOT NULL, actor TEXT NOT NULL, created TEXT NOT NULL); CREATE INDEX IF NOT EXISTS crm_messages_phone ON crm_messages(phone,created);");
 db.exec("CREATE TABLE IF NOT EXISTS crm_profiles(phone TEXT PRIMARY KEY REFERENCES crm_conversations(phone), name TEXT NOT NULL DEFAULT '', course TEXT NOT NULL DEFAULT '', stage TEXT NOT NULL DEFAULT 'nuevo' CHECK(stage IN ('nuevo','seguimiento','inscripto','no_interesado','sin_respuesta')), notes TEXT NOT NULL DEFAULT '', edited_by TEXT NOT NULL, edited_at TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1);");
 db.exec("CREATE TABLE IF NOT EXISTS crm_read_messages(user_id TEXT NOT NULL,message_id TEXT NOT NULL REFERENCES crm_messages(id),PRIMARY KEY(user_id,message_id))");
 db.exec("CREATE TABLE IF NOT EXISTS crm_attention_closed(phone TEXT NOT NULL REFERENCES crm_conversations(phone),message_id TEXT NOT NULL REFERENCES crm_messages(id),actor TEXT NOT NULL,created TEXT NOT NULL,PRIMARY KEY(phone,message_id))");
 db.exec("CREATE TABLE IF NOT EXISTS crm_followups(phone TEXT PRIMARY KEY REFERENCES crm_conversations(phone), due TEXT NOT NULL, reason TEXT NOT NULL, actor TEXT NOT NULL, revision INTEGER NOT NULL)");
 require("./crm-delivery").init(db);
 db.exec("CREATE TABLE IF NOT EXISTS crm_imported(phone TEXT PRIMARY KEY REFERENCES crm_conversations(phone),email TEXT NOT NULL,locality TEXT NOT NULL,lead_date TEXT NOT NULL,source TEXT NOT NULL,actor TEXT NOT NULL)");
 const now=()=>new Date().toISOString();
 function ensure(phone){if(typeof phone!=="string"||!/^549\d{10}$/.test(phone))throw Error("Invalid phone");db.prepare("INSERT OR IGNORE INTO crm_conversations(phone,updated) VALUES (?,?)").run(phone,now());}
 function setOwner(phone,target,actor){db.prepare("UPDATE crm_conversations SET owner=?,updated=? WHERE phone=?").run(target,now(),phone);db.prepare("INSERT INTO crm_assignments(phone,previous_owner,new_owner,actor,created) VALUES (?,NULL,?,?,?)").run(phone,target,actor,now());}
 function autoAssign(phone){if(env.CRM_AUTO_ASSIGN_ENABLED!=="true")return;const c=db.prepare("SELECT owner FROM crm_conversations WHERE phone=?").get(phone);if(c.owner)return;const last=db.prepare("SELECT new_owner FROM crm_assignments WHERE actor='Asignación automática' ORDER BY id DESC LIMIT 1").get();const active=env.CRM_AUTO_ASSIGN_ADVISORS==="asesor1,asesor2"?["asesor1","asesor2"]:["asesor1"];const next=active[(active.indexOf(last?.new_owner)+1)%active.length];setOwner(phone,next,"Asignación automática");}
 function addExisting(user,input){
 const {profiles}=require("./crm-access");if(profiles[user?.id]?.role!=="advisor")throw Error("Forbidden");
 const phone=require("./sales-panel").normalize(input?.phone),name=input?.name,course=input?.course;
 if(!phone||typeof name!=="string"||typeof course!=="string"||name.length>150||course.length>150)throw Error("Ficha inválida");
 db.exec("BEGIN IMMEDIATE");try{ensure(phone);const c=db.prepare("SELECT owner FROM crm_conversations WHERE phone=?").get(phone);if(c.owner&&c.owner!==user.id)throw Error("Contacto asignado a otro asesor");if(!c.owner)setOwner(phone,user.id,user.id);
 db.prepare("INSERT OR IGNORE INTO crm_profiles(phone,name,course,edited_by,edited_at) VALUES (?,?,?,?,?)").run(phone,name.trim(),course.trim(),user.id,now());db.exec("COMMIT");return {phone};}catch(e){db.exec("ROLLBACK");throw e;}
 }
 function importContacts(user,rows,commit=false){
 if(!require("./crm-access").profiles[user?.id]||!Array.isArray(rows)||rows.length>500||!rows.length)throw Error("Importación inválida");
 const seen=new Set(),result=[];if(commit)db.exec("BEGIN IMMEDIATE");
 try{for(const [i,row] of rows.entries()){const x={};let valid=true;for(const [key,max] of Object.entries({phone:40,name:150,course:150,email:254,locality:150,lead_date:80})){if(typeof row?.[key]!=="string"||row[key].length>max){valid=false;break;}x[key]=row[key].trim();}
 const phone=normalizeImportedPhone(x.phone);let status="nuevo",reason="";
 if(!valid||!phone||!x.name||!x.course||!Number.isFinite(Date.parse(x.lead_date))){status="inválido";reason=!valid?"Campo demasiado largo o inválido":!phone?"Teléfono con formato o cantidad de dígitos inválidos":!x.name?"Falta nombre":!x.course?"Falta curso":"Fecha inválida";}else if(seen.has(phone)||db.prepare("SELECT 1 FROM crm_conversations WHERE phone=?").get(phone)){status="duplicado";reason="El teléfono ya está registrado o repetido en el lote";}
 if(status==="nuevo")seen.add(phone);result.push({row:i+1,phone:phone||"",name:x.name||"",course:x.course||"",status,reason});
 if(commit&&status==="nuevo"){ensure(phone);setOwner(phone,"asesor1",user.id);db.prepare("INSERT INTO crm_profiles(phone,name,course,edited_by,edited_at) VALUES (?,?,?,?,?)").run(phone,x.name,x.course,user.id,now());db.prepare("INSERT INTO crm_imported VALUES (?,?,?,?,?,?)").run(phone,x.email,x.locality,new Date(x.lead_date).toISOString(),"Formulario Meta",user.id);}}
 if(commit)db.exec("COMMIT");return result;}catch(e){if(commit)db.exec("ROLLBACK");throw e;}
 }
 function assign(user,phone,target){
 if(!canAssign(user,target))throw Error("Forbidden");
 db.exec("BEGIN IMMEDIATE");
 try{ensure(phone);const previous=db.prepare("SELECT owner FROM crm_conversations WHERE phone=?").get(phone).owner;
 if(previous!==target){db.prepare("UPDATE crm_conversations SET owner=?,updated=? WHERE phone=?").run(target,now(),phone);db.prepare("INSERT INTO crm_assignments(phone,previous_owner,new_owner,actor,created) VALUES (?,?,?,?,?)").run(phone,previous,target,user.id,now());}
 db.exec("COMMIT");}catch(e){db.exec("ROLLBACK");throw e;}
 }
 function baseList(user){if(canView(user,null))return db.prepare("SELECT c.*,COALESCE(p.name,'') AS name,COALESCE(p.course,'') AS course,COALESCE(p.stage,'nuevo') AS stage FROM crm_conversations c LEFT JOIN crm_profiles p ON p.phone=c.phone ORDER BY c.updated DESC").all();if(!user||!canView(user,user.id))throw Error("Forbidden");return db.prepare("SELECT c.*,COALESCE(p.name,'') AS name,COALESCE(p.course,'') AS course,COALESCE(p.stage,'nuevo') AS stage FROM crm_conversations c LEFT JOIN crm_profiles p ON p.phone=c.phone WHERE c.owner=? ORDER BY c.updated DESC").all(user.id);}
 function list(user){return baseList(user).map(c=>({...c,...attention(c.phone),uncontacted:!!db.prepare("SELECT 1 FROM crm_imported i WHERE i.phone=? AND NOT EXISTS(SELECT 1 FROM crm_messages m WHERE m.phone=i.phone AND m.direction='out' AND NOT EXISTS(SELECT 1 FROM crm_delivery d WHERE d.id=m.id AND d.status='failed'))").get(c.phone),followup:followup(c.phone),unread:db.prepare("SELECT COUNT(*) AS n FROM crm_messages m WHERE m.phone=? AND m.direction='in' AND NOT EXISTS(SELECT 1 FROM crm_read_messages r WHERE r.user_id=? AND r.message_id=m.id)").get(c.phone,user.id).n}));}
 function attention(phone){
 const row=db.prepare("SELECT MIN(m.created) AS pending_since FROM crm_messages m WHERE m.phone=? AND m.direction='in' AND NOT EXISTS(SELECT 1 FROM crm_attention_closed a WHERE a.phone=m.phone AND a.message_id=m.id) AND m.created>COALESCE((SELECT MAX(o.created) FROM crm_messages o WHERE o.phone=m.phone AND o.direction='out' AND COALESCE(o.actor,'')<>'Bienvenida automática' AND NOT EXISTS(SELECT 1 FROM crm_delivery d WHERE d.id=o.id AND d.status='failed')),'')").get(phone);
 const since=row.pending_since;
 const minutes=since?Math.max(0,Math.floor((Date.now()-Date.parse(since))/60000)):null;
 return {pending_since:since,wait_minutes:minutes,attention:since?(minutes>=30?"urgent":"pending"):"answered"};
 }
 function markAttended(user,phone,ids){
 history(user,phone);
 if(!Array.isArray(ids)||!ids.length||ids.length>10000||ids.some(id=>typeof id!=="string"))throw Error("Mensaje inválido");
 const stmt=db.prepare("INSERT OR IGNORE INTO crm_attention_closed SELECT phone,id,?,? FROM crm_messages WHERE phone=? AND id=? AND direction='in'");
 db.exec("BEGIN IMMEDIATE");try{for(const id of ids)stmt.run(user.id,now(),phone,id);db.exec("COMMIT");}catch(e){db.exec("ROLLBACK");throw e;}return attention(phone);
 }
 function markRead(user,phone,ids){history(user,phone);if(!Array.isArray(ids)||ids.length>10000||ids.some(id=>typeof id!=="string"))throw Error("Mensaje inválido");const stmt=db.prepare("INSERT OR IGNORE INTO crm_read_messages SELECT ?,id FROM crm_messages WHERE phone=? AND direction='in' AND id=?");db.exec("BEGIN IMMEDIATE");try{for(const id of ids)stmt.run(user.id,phone,id);db.exec("COMMIT");}catch(e){db.exec("ROLLBACK");throw e;}return {ok:true};}
 function history(user,phone){const c=db.prepare("SELECT owner FROM crm_conversations WHERE phone=?").get(phone);if(!c||!canView(user,c.owner))throw Error("Forbidden");return db.prepare("SELECT * FROM crm_messages WHERE phone=? ORDER BY created,id").all(phone);}
 function recordIncoming(phone,id,body,created=now()){
 if(typeof id!=="string"||!id||typeof body!=="string")throw Error("Invalid message");
 db.exec("BEGIN IMMEDIATE");try{ensure(phone);const r=db.prepare("INSERT OR IGNORE INTO crm_messages(id,phone,direction,body,created) VALUES (?,?,'in',?,?)").run(id,phone,body,created);if(r.changes){autoAssign(phone);db.prepare("UPDATE crm_conversations SET updated=? WHERE phone=?").run(now(),phone);}db.exec("COMMIT");}catch(e){db.exec("ROLLBACK");throw e;}
 }
 function recordEcho(phone,id,body,created){
 if(typeof id!=="string"||!id||id.length>512||typeof body!=="string"||!Number.isFinite(Date.parse(created)))throw Error("Invalid echo");
 db.exec("BEGIN IMMEDIATE");try{ensure(phone);const r=db.prepare("INSERT OR IGNORE INTO crm_messages(id,phone,direction,body,actor,created) VALUES (?,?,'out',?,'WhatsApp externo',?)").run(id,phone,body,created);if(r.changes)db.prepare("UPDATE crm_conversations SET updated=MAX(updated,?) WHERE phone=?").run(created,phone);db.exec("COMMIT");}catch(e){db.exec("ROLLBACK");throw e;}
 }
 function followup(phone){
 const f=db.prepare("SELECT * FROM crm_followups WHERE phone=?").get(phone);
 if(!f||!f.due)return {due:"",reason:"",revision:f?.revision||0,status:"none"};
 const today=new Date(Date.now()-10800000).toISOString().slice(0,10);
 return {...f,status:Date.parse(f.due)<=Date.now()?"overdue":new Date(Date.parse(f.due)-10800000).toISOString().slice(0,10)===today?"today":"future"};
 }
 function saveFollowup(user,phone,input){
 const c=db.prepare("SELECT owner FROM crm_conversations WHERE phone=?").get(phone);
 if(!c||!c.owner||!canView(user,c.owner))throw Error("Forbidden");
 const old=followup(phone);
 if(!input||input.revision!==old.revision)throw Error("Seguimiento modificado: actualizar");
 if(typeof input.due!=="string"||typeof input.reason!=="string"||input.reason.length>500|| (input.due&&(!Number.isFinite(Date.parse(input.due))||!input.reason.trim())))throw Error("Seguimiento inválido");
 const due=input.due?new Date(input.due).toISOString():"";
 db.prepare("INSERT INTO crm_followups(phone,due,reason,actor,revision) VALUES (?,?,?,?,1) ON CONFLICT(phone) DO UPDATE SET due=excluded.due,reason=excluded.reason,actor=excluded.actor,revision=crm_followups.revision+1").run(phone,due,due?input.reason.trim():"",user.id);
 return followup(phone);
 }
 function profile(user,phone){
 const c=db.prepare("SELECT owner FROM crm_conversations WHERE phone=?").get(phone);
 if(!c||!canView(user,c.owner))throw Error("Forbidden");
 return {...(db.prepare("SELECT * FROM crm_profiles WHERE phone=?").get(phone)||{phone,name:"",course:"",stage:"nuevo",notes:"",revision:0}),...(db.prepare("SELECT email,locality,lead_date,source FROM crm_imported WHERE phone=?").get(phone)||{})};
 }
 function saveProfile(user,phone,input){
 const old=profile(user,phone);
 if(!input||!Number.isInteger(input.revision)||input.revision!==old.revision)throw Error("Ficha modificada: actualizar antes de guardar");
 const limits={name:150,course:150,notes:2000};
 const fields={};
 for(const [key,max] of Object.entries(limits)){
 if(typeof input[key]!=="string"||input[key].length>max)throw Error("Ficha inválida");
 fields[key]=input[key].trim();
 }
 if(!["nuevo","seguimiento","inscripto","no_interesado","sin_respuesta"].includes(input.stage))throw Error("Ficha inválida");
 db.prepare("INSERT INTO crm_profiles(phone,name,course,stage,notes,edited_by,edited_at,revision) VALUES (?,?,?,?,?,?,?,1) ON CONFLICT(phone) DO UPDATE SET name=excluded.name,course=excluded.course,stage=excluded.stage,notes=excluded.notes,edited_by=excluded.edited_by,edited_at=excluded.edited_at,revision=crm_profiles.revision+1").run(phone,fields.name,fields.course,input.stage,fields.notes,user.id,now());
 return profile(user,phone);
 }
 return {assign,addExisting,importContacts,list,saveFollowup,markAttended,markRead,history,recordIncoming,recordEcho,profile,saveProfile};
}
module.exports={init};
