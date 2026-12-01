"use strict";
const {canView,canAssign}=require("./crm-access");
function init(db){
 db.exec("PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS crm_conversations(phone TEXT PRIMARY KEY, owner TEXT CHECK(owner IN ('asesor1','asesor2')), updated TEXT NOT NULL); CREATE TABLE IF NOT EXISTS crm_messages(id TEXT PRIMARY KEY, phone TEXT NOT NULL REFERENCES crm_conversations(phone), direction TEXT NOT NULL CHECK(direction IN ('in','out')), body TEXT NOT NULL, actor TEXT, created TEXT NOT NULL); CREATE TABLE IF NOT EXISTS crm_assignments(id INTEGER PRIMARY KEY, phone TEXT NOT NULL REFERENCES crm_conversations(phone), previous_owner TEXT, new_owner TEXT NOT NULL, actor TEXT NOT NULL, created TEXT NOT NULL); CREATE INDEX IF NOT EXISTS crm_messages_phone ON crm_messages(phone,created);");
 const now=()=>new Date().toISOString();
 function ensure(phone){if(typeof phone!=="string"||!/^549\d{10}$/.test(phone))throw Error("Invalid phone");db.prepare("INSERT OR IGNORE INTO crm_conversations(phone,updated) VALUES (?,?)").run(phone,now());}
 function assign(user,phone,target){
 if(!canAssign(user,target))throw Error("Forbidden");
 db.exec("BEGIN IMMEDIATE");
 try{ensure(phone);const previous=db.prepare("SELECT owner FROM crm_conversations WHERE phone=?").get(phone).owner;
 if(previous!==target){db.prepare("UPDATE crm_conversations SET owner=?,updated=? WHERE phone=?").run(target,now(),phone);db.prepare("INSERT INTO crm_assignments(phone,previous_owner,new_owner,actor,created) VALUES (?,?,?,?,?)").run(phone,previous,target,user.id,now());}
 db.exec("COMMIT");}catch(e){db.exec("ROLLBACK");throw e;}
 }
 function list(user){if(canView(user,null))return db.prepare("SELECT * FROM crm_conversations ORDER BY updated DESC").all();if(!user||!canView(user,user.id))throw Error("Forbidden");return db.prepare("SELECT * FROM crm_conversations WHERE owner=? ORDER BY updated DESC").all(user.id);}
 function history(user,phone){const c=db.prepare("SELECT owner FROM crm_conversations WHERE phone=?").get(phone);if(!c||!canView(user,c.owner))throw Error("Forbidden");return db.prepare("SELECT * FROM crm_messages WHERE phone=? ORDER BY created,id").all(phone);}
 function recordIncoming(phone,id,body,created=now()){
 if(typeof id!=="string"||!id||typeof body!=="string")throw Error("Invalid message");
 db.exec("BEGIN IMMEDIATE");try{ensure(phone);const r=db.prepare("INSERT OR IGNORE INTO crm_messages(id,phone,direction,body,created) VALUES (?,?,'in',?,?)").run(id,phone,body,created);if(r.changes)db.prepare("UPDATE crm_conversations SET updated=? WHERE phone=?").run(now(),phone);db.exec("COMMIT");}catch(e){db.exec("ROLLBACK");throw e;}
 }
 return {assign,list,history,recordIncoming};
}
module.exports={init};
