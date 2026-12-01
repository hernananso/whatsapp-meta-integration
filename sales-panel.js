"use strict";
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs");
const PHONE = "1532349986636523";
const TEMPLATE = "primer_contacto_comercial";
function openStore(dir="/var/data") {
  if (!fs.existsSync(dir)) throw new Error("Persistent storage unavailable");
  const db = new DatabaseSync(dir+"/sales.sqlite");
  db.exec("PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS contacts (phone TEXT PRIMARY KEY, consent TEXT NOT NULL, created TEXT NOT NULL, status TEXT NOT NULL, message_id TEXT); CREATE TABLE IF NOT EXISTS optouts (phone TEXT PRIMARY KEY, created TEXT NOT NULL);");
  return db;
}
function normalize(s) {
  const n=String(s||"").replace(/[ +()-]/g,"");
  return /^549\d{10}$/.test(n)?n:/^\d{10}$/.test(n)?"549"+n:null;
}
function register(app, db, env=process.env, request=fetch) {
  const origin="https://whatsapp-meta-integration-lzm9.onrender.com";
  const digest=s=>crypto.createHash("sha256").update(s).digest();
  let failures=0, lockedUntil=0;
  function auth(req,res,next) {
    res.set("Cache-Control","no-store");
    if (!env.SALES_PANEL_PASSWORD || env.SALES_PANEL_PASSWORD.length<12) return res.sendStatus(503);
    if(Date.now()<lockedUntil) return res.sendStatus(429);
    const h=req.get("authorization")||"";
    const expected="Basic "+Buffer.from("eliana:"+env.SALES_PANEL_PASSWORD).toString("base64");
    if(!crypto.timingSafeEqual(digest(h),digest(expected))) {
      if(++failures>=10){lockedUntil=Date.now()+60000;failures=0;}
      res.set("WWW-Authenticate",'Basic realm="INEDU Ventas"');return res.sendStatus(401);
    }
    failures=0;next();
  }
  app.get("/asesoramiento",auth,(req,res)=>{
    res.set("Content-Security-Policy","default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'");
    res.type("html").send(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>INEDU Ventas</title><style>body{font:16px system-ui;background:#f1f5f9;color:#172554;max-width:640px;margin:40px auto;padding:20px}main{background:white;padding:24px;border-radius:16px}input,button{font:inherit;padding:12px;margin:8px 0}input:not([type=checkbox]){width:90%}button{background:#123c76;color:white;border:0;border-radius:8px}pre{white-space:pre-wrap}label{display:block;margin:12px 0}input:not([type=checkbox]){display:block;box-sizing:border-box;width:100%}button:disabled{opacity:.5;cursor:not-allowed}table{width:100%;border-collapse:collapse;font-size:14px}td,th{text-align:left;padding:8px;border-bottom:1px solid #ddd}blockquote{background:#eef4ff;padding:12px;margin:12px 0;border-radius:8px}</style><main><h1>INEDU · Asesoramiento</h1><p>Eliana · WhatsApp Ventas 7644</p><form id="f"><label>Teléfono argentino<input id="phone" required placeholder="1133260000"></label><label>Referencia del consentimiento<input id="proof" required maxlength="250" placeholder="Formulario, fecha y referencia"></label><label><input id="consent" type="checkbox" required> Confirmo que autorizó contacto por WhatsApp.</label><details><summary>Ver plantilla comercial</summary><blockquote>¡Hola! 😊 ¿Cómo estás?<p>Mi nombre es Eliana. Te escribo del área de Asesoramiento de <b>Inedu Centros Educativos</b>.</p><p>Recibimos tu solicitud de información sobre nuestros cursos y queremos brindarte asesoramiento personalizado.</p>¿Te gustaría conocer nuestras propuestas de capacitación profesional?<p>Quiero información · No quiero información</p></blockquote></details><button disabled>Enviar mensaje</button></form><pre id="result"></pre><h2>Actividad de hoy</h2><p id="daily"></p><h2>Historial reciente</h2><table><thead><tr><th>Teléfono</th><th>Fecha</th><th>Estado</th></tr></thead><tbody id="history"></tbody></table></main><script>const f=document.getElementById('f'),r=document.getElementById('result');async function history(){const d=await fetch('/asesoramiento/daily');const stats=await d.json();document.getElementById('daily').textContent='Contactos registrados hoy: '+stats.total+' | Envíos habilitados: '+(stats.enabled?'Sí':'No');const a=await fetch('/asesoramiento/history');const rows=await a.json();const h=document.getElementById('history');h.replaceChildren();for(const item of rows){const tr=h.insertRow();for(const v of [item.phone,new Date(item.created).toLocaleString('es-AR',{timeZone:'America/Argentina/Buenos_Aires'}),({accepted:'Aceptado',sent:'Enviado',delivered:'Entregado',read:'Leído',failed:'Fallido',review:'Revisar',pending:'Pendiente'})[item.status]||item.status])tr.insertCell().textContent=v;}f.querySelector('button').disabled=!stats.enabled}f.onsubmit=async e=>{e.preventDefault();const b=f.querySelector('button');b.disabled=true;try{const a=await fetch('/asesoramiento/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({phone:document.getElementById('phone').value,proof:document.getElementById('proof').value,consent:document.getElementById('consent').checked})});const data=await a.json();r.textContent=({'Contacto excluido':'Esta persona solicitó no recibir más información. No se enviará ningún mensaje.','Contacto ya registrado':'Este número ya está registrado. No se enviará otro mensaje.','Teléfono o consentimiento inválido':'Revisá el teléfono y la autorización de contacto.','Envíos deshabilitados':'Los envíos están suspendidos.'})[data.error]||data.error||data.status||'Revisá el historial.';r.style.color=a.ok?'#166534':'#9a3412';await history()}catch(e){r.textContent='Error de conexión. No reintentar sin revisar historial.'}finally{await history().catch(()=>{});}};history();</script></html>`);
  });
  app.get("/asesoramiento/daily",auth,(req,res)=>{const total=db.prepare("SELECT COUNT(*) AS total FROM contacts WHERE date(created, '-3 hours')=date('now', '-3 hours')").get().total;res.json({total,enabled:env.SALES_PANEL_ENABLED==="true"});});
  app.get("/asesoramiento/history",auth,(req,res)=>res.json(db.prepare("SELECT phone,created,status FROM contacts ORDER BY created DESC LIMIT 100").all()));
  app.post("/asesoramiento/send",auth,async(req,res)=>{
    if(req.get("origin")!==origin || !req.is("application/json")) return res.sendStatus(403);
    if(env.SALES_PANEL_ENABLED!=="true") return res.status(503).json({error:"Envíos deshabilitados"});
    const phone=normalize(req.body?.phone),proof=String(req.body?.proof||"").trim();
    if(!phone||req.body?.consent!==true||proof.length<5||proof.length>250) return res.status(400).json({error:"Teléfono o consentimiento inválido"});
    if(db.prepare("SELECT 1 FROM optouts WHERE phone=?").get(phone)) return res.status(409).json({error:"Contacto excluido"});
    if(db.prepare("SELECT 1 FROM contacts WHERE phone=?").get(phone)) return res.status(409).json({error:"Contacto ya registrado"});
    db.prepare("INSERT INTO contacts VALUES (?,?,?,?,NULL)").run(phone,proof,new Date().toISOString(),"pending");
    try {
      const a=await request("https://graph.facebook.com/v25.0/"+PHONE+"/messages",{method:"POST",headers:{Authorization:"Bearer "+env.WHATSAPP_ACCESS_TOKEN,"Content-Type":"application/json"},body:JSON.stringify({messaging_product:"whatsapp",to:phone,type:"template",template:{name:TEMPLATE,language:{code:"es_AR"}}}),signal:AbortSignal.timeout(15000)});
      const j=await a.json();const id=j.messages?.[0]?.id;
      db.prepare("UPDATE contacts SET status=?,message_id=? WHERE phone=?").run(a.ok&&id?"accepted":"review",id||null,phone);
      return res.status(a.ok&&id?200:502).json({status:a.ok&&id?"Aceptado por Meta":"Revisar envío; no reintentar automáticamente"});
    }catch(e){db.prepare("UPDATE contacts SET status='review' WHERE phone=?").run(phone);return res.status(502).json({error:"Resultado incierto; revisar antes de reintentar"});}
  });
}
function handleEvent(db,value) {
  if(String(value?.metadata?.phone_number_id)!==PHONE)return;
  for(const m of value.messages||[]){
    const phone=normalize(m.from);
    const t=String(m.button?.text||m.interactive?.button_reply?.title||m.text?.body||"").trim().toLowerCase();
    if(phone&&["no quiero información","no quiero informacion","no estoy interesado","baja","stop","no me contacten"].includes(t))db.prepare("INSERT OR IGNORE INTO optouts VALUES (?,?)").run(phone,new Date().toISOString());
  }
  for(const s of value.statuses||[])if(["sent","delivered","read","failed"].includes(s.status))db.prepare("UPDATE contacts SET status=? WHERE message_id=?").run(s.status,s.id);
}
module.exports={openStore,register,handleEvent,normalize};
