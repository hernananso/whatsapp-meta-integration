"use strict";
const crypto=require("node:crypto");
function init(db){db.exec("CREATE TABLE IF NOT EXISTS crm_send_guard(id TEXT PRIMARY KEY, phone TEXT NOT NULL, fingerprint TEXT NOT NULL, created INTEGER NOT NULL, status TEXT NOT NULL); CREATE INDEX IF NOT EXISTS crm_send_guard_lookup ON crm_send_guard(phone,fingerprint,created)");}
function reserve(db,phone,type,body,id){
 init(db);const now=Date.now(),fingerprint=crypto.createHash("sha256").update(type+"\n"+body).digest("hex");
 db.exec("BEGIN IMMEDIATE");try{
 db.prepare("DELETE FROM crm_send_guard WHERE created<?").run(now-86400000);
 if(db.prepare("SELECT 1 FROM crm_send_guard WHERE phone=? AND fingerprint=? AND (status IN ('pending','review') OR created>?)").get(phone,fingerprint,now-10000))throw Error("Revisar resultado antes de reenviar");
 db.prepare("INSERT INTO crm_send_guard VALUES (?,?,?,?, 'pending')").run(id,phone,fingerprint,now);db.exec("COMMIT");
 }catch(e){db.exec("ROLLBACK");throw e;}
}
function finish(db,id,status){db.prepare("UPDATE crm_send_guard SET status=? WHERE id=?").run(status,id);}
module.exports={reserve,finish};
