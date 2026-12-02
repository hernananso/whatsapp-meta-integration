"use strict";
const fs=require("node:fs");
const path=require("node:path");
const crypto=require("node:crypto");
const {canView}=require("./crm-access");
const types={"audio/ogg":{ext:"ogg",limit:16*1024*1024},"audio/mpeg":{ext:"mp3",limit:16*1024*1024},"image/jpeg":{ext:"jpg",limit:5*1024*1024},"image/png":{ext:"png",limit:5*1024*1024},"application/pdf":{ext:"pdf",limit:20*1024*1024}};
function initMedia(db,dir="/var/data/crm-media"){
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 db.exec("CREATE TABLE IF NOT EXISTS crm_media(id TEXT PRIMARY KEY,phone TEXT NOT NULL REFERENCES crm_conversations(phone),mime TEXT NOT NULL,bytes INTEGER NOT NULL,created TEXT NOT NULL)");
 function authorize(user,phone){const c=db.prepare("SELECT owner FROM crm_conversations WHERE phone=?").get(phone);if(!c||!canView(user,c.owner))throw Error("Acceso denegado");}
 function put(user,phone,mime,data){
 authorize(user,phone);
 return putIncoming(phone,mime,data);
 }
 function putIncoming(phone,mime,data){
 if(!db.prepare('SELECT 1 FROM crm_conversations WHERE phone=?').get(phone))throw Error('Conversación inexistente');
 const spec=Object.hasOwn(types,mime)?types[mime]:null;
 if(!spec||!Buffer.isBuffer(data)||!data.length||data.length>spec.limit)throw Error("Archivo inválido");
 const valid=mime==="audio/ogg"?data.subarray(0,4).toString()==="OggS":mime==="audio/mpeg"?(data.subarray(0,3).toString()==="ID3"||(data[0]===255&&(data[1]&224)===224)):mime==="image/jpeg"?data.subarray(0,3).equals(Buffer.from([255,216,255])):mime==="image/png"?data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):data.subarray(0,5).toString()==="%PDF-";
 if(!valid)throw Error("Archivo inválido");
 const total=db.prepare("SELECT COALESCE(SUM(bytes),0) AS total FROM crm_media").get().total;
 if(total+data.length>10*1024*1024*1024)throw Error("Capacidad multimedia alcanzada");
 const id=crypto.randomUUID(),file=path.join(dir,id+"."+spec.ext);
 fs.writeFileSync(file,data,{flag:"wx",mode:0o600});
 try{db.prepare("INSERT INTO crm_media VALUES (?,?,?,?,?)").run(id,phone,mime,data.length,new Date().toISOString());}catch(e){fs.unlinkSync(file);throw e;}
 return {id,mime,bytes:data.length};
 }
 function get(user,id){
 if(typeof id!=="string"||! /^[a-f0-9-]{36}$/.test(id))throw Error("Archivo no disponible");
 const row=db.prepare("SELECT * FROM crm_media WHERE id=?").get(id);
 if(!row)throw Error("Archivo no disponible");
 authorize(user,row.phone);
 return {...row,file:path.join(dir,id+"."+types[row.mime].ext)};
 }
 return {put,get,putIncoming};
}
module.exports={initMedia};
