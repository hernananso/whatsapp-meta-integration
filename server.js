
const express = require("express");
const crypto = require("node:crypto");

const app = express();
const PORT = process.env.PORT || 3000;

const APP_ID = "1578375223661784";
const CONFIG_ID = "1094012923132007";
const VERIFY_TOKEN = process.env.WEBHOOK_VERIFY_TOKEN ||
  "centros-educativos-verify";

const BASE_URL =
  "https://whatsapp-meta-integration-lzm9.onrender.com";

app.use(express.json({
  limit: "1mb",
  verify: (req, res, buf) => {
    req.rawBody = Buffer.from(buf);
  }
}));

const sales = require("./sales-panel");
let salesDb;
try { salesDb = sales.openStore(); sales.register(app, salesDb); } catch (e) { console.warn("Panel comercial no disponible"); }

let crm;
if (salesDb) { try { crm = require("./crm-store").init(salesDb); require("./crm-routes").register(app, salesDb, crm); } catch (e) { console.error("CRM no disponible"); } }

let welcome;if(crm)welcome=require('./crm-welcome').init(salesDb);
let delivery;
if(crm){delivery=require("./crm-delivery").init(salesDb);}
let receiveMedia;
if (crm && process.env.CRM_MEDIA_ENABLED === "true") {
 try { receiveMedia = require("./crm-media-receive").createReceiver(salesDb, require("./crm-media-store").initMedia(salesDb)); } catch (e) { console.error("Recepción multimedia no disponible"); }
}

app.get("/", (req, res) => {
  res.send("WhatsApp Meta Integration - Centros Educativos OK");
});

// Política de privacidad existente
app.get("/privacy", (req, res) => {
  res.type("html").send(`
    <!DOCTYPE html>
    <html lang="es">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport"
            content="width=device-width, initial-scale=1">
      <title>Política de Privacidad - Centros Educativos</title>
    </head>
    <body>
      <h1>Política de Privacidad</h1>
      <p><strong>Centros Educativos</strong></p>
      <p>
        Esta aplicación utiliza la plataforma oficial de
        WhatsApp Business de Meta para gestionar comunicaciones
        entre Centros Educativos y sus alumnos, interesados
        y contactos.
      </p>
      <p>
        Los datos personales y la información de las
        conversaciones se utilizan únicamente para gestionar
        comunicaciones, consultas, avisos administrativos
        y servicios educativos.
      </p>
      <p>
        No vendemos datos personales ni los utilizamos para
        fines distintos de nuestros servicios.
      </p>
      <p>
        Podemos utilizar proveedores de infraestructura
        tecnológica necesarios para el funcionamiento
        de la aplicación y los servicios oficiales de Meta.
      </p>
      <p>
        Los usuarios pueden solicitar información,
        rectificación o eliminación de sus datos
        contactándose con Centros Educativos.
      </p>
      <p>Última actualización: septiembre de 2026.</p>
    </body>
    </html>
  `);
});

// Verificación del webhook
app.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (
    mode === "subscribe" &&
    token === VERIFY_TOKEN &&
    typeof challenge === "string"
  ) {
    return res.status(200).send(challenge);
  }

  return res.sendStatus(403);
});


// Verificación de firma de Meta
function verificarFirmaMeta(req) {
  const secret = process.env.META_APP_SECRET;
  const firma = req.get("x-hub-signature-256");

  if (!secret || !firma || !req.rawBody) {
    return false;
  }

  if (!/^sha256=[a-f0-9]{64}$/i.test(firma)) {
    return false;
  }

  const firmaEsperada = crypto
    .createHmac("sha256", secret)
    .update(req.rawBody)
    .digest();

  const firmaRecibida = Buffer.from(
    firma.slice(7),
    "hex"
  );

  return crypto.timingSafeEqual(
    firmaEsperada,
    firmaRecibida
  );
}

// Recepción segura de eventos de WhatsApp
app.post("/webhook", async (req, res) => {
  if (!verificarFirmaMeta(req)) {
    console.warn("Webhook rechazado: firma inválida");
    return res.sendStatus(403);
  }

  if (req.body?.object !== "whatsapp_business_account") {
    return res.sendStatus(200);
  }

  const entradas = req.body.entry || [];

  for (const entrada of entradas) {
    for (const cambio of entrada.changes || []) {
      if(cambio.field==="smb_message_echoes" && crm && String(entrada.id)==="1108334868507254" && String(cambio.value?.metadata?.phone_number_id)==="1532349986636523"){
        try{
          for(const m of cambio.value.message_echoes || []){
            if(!/^549\d{10}$/.test(String(m.to))||String(m.from)!=="5491133267644")continue;
            const stamp=Number(m.timestamp)*1000;
            if(!Number.isFinite(stamp)||stamp<=0||stamp>=8640000000000000)continue;
            const body=m.text?.body || m.image?.caption || m.document?.caption || "[Mensaje externo: "+String(m.type||"desconocido")+"]";
            crm.recordEcho(m.to,m.id,body,new Date(stamp).toISOString());
            if(receiveMedia && ["image","document","audio"].includes(m.type)) await receiveMedia(m.to,m,true).catch(()=>console.error("Archivo externo no disponible; mensaje conservado"));
          }
          console.log("Evento de coexistencia comercial verificado");
        }catch(e){console.error("Error registrando respuesta externa CRM");return res.sendStatus(503);}
      }
      if (cambio.field === "messages") {
        if (salesDb) {
          try { sales.handleEvent(salesDb, cambio.value); } catch (e) { console.error("Error registrando evento comercial"); return res.sendStatus(503); }
        }
        if (crm && String(cambio.value?.metadata?.phone_number_id) === "1532349986636523") {
          try {
            for (const m of cambio.value.messages || []) {
              if (!/^549\d{10}$/.test(String(m.from))) continue;
              const body = m.text?.body || m.button?.text || m.interactive?.button_reply?.title || "[Mensaje no textual: " + String(m.type || "desconocido") + "]";
              const stamp = Number(m.timestamp) * 1000;
              const fresh=!salesDb.prepare("SELECT 1 FROM crm_conversations WHERE phone=?").get(m.from);
              crm.recordIncoming(m.from, m.id, body, Number.isFinite(stamp) && stamp > 0 && stamp < 8640000000000000 ? new Date(stamp).toISOString() : new Date().toISOString());
              if(fresh&&welcome&&String(entrada.id)==="1108334868507254"){const contact=(cambio.value.contacts||[]).find(x=>x.wa_id===m.from);await welcome(m.from,contact?.profile?.name,body,stamp).catch(()=>console.error("Bienvenida automática no confirmada"));}
              if (receiveMedia && ["image","document","audio"].includes(m.type)) await receiveMedia(m.from,m);
            }
          } catch (e) { console.error("Error registrando mensaje CRM"); return res.sendStatus(503); }
        }
        const mensajes = cambio.value?.messages || [];
        const estados = cambio.value?.statuses || [];
        if(delivery && String(cambio.value?.metadata?.phone_number_id)==="1532349986636523"){try{for(const status of estados)delivery.record(status);}catch(e){console.error("Error registrando entrega CRM");return res.sendStatus(503);}}

        console.log(
          "Evento WhatsApp verificado",
          JSON.stringify({
            mensajes: mensajes.length,
            estados: estados.length
          })
        );
      }
    }
  }

  return res.sendStatus(200);
});


// Página informativa de Embedded Signup
app.get("/embedded-signup", (req, res) => {
  res.type("html").send(`
    <!DOCTYPE html>
    <html lang="es">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport"
            content="width=device-width, initial-scale=1">
      <title>WhatsApp - Centros Educativos</title>
      <style>
        body {
          font-family: Arial, sans-serif;
          max-width: 680px;
          margin: 70px auto;
          padding: 20px;
          line-height: 1.6;
        }
        h1 { color: #123c76; }
        .notice {
          padding: 18px;
          border: 1px solid #ccc;
          border-radius: 8px;
        }
      </style>
    </head>
    <body>
      <h1>Centros Educativos</h1>
      <h2>Integración de WhatsApp Business</h2>
      <div class="notice">
        <p>Servidor de integración disponible.</p>
        <p>Aplicación Meta: ${APP_ID}</p>
        <p>Configuración: ${CONFIG_ID}</p>
        <p>
          La vinculación de WhatsApp Business
          todavía no está habilitada desde esta página.
        </p>
        <p>
          Primero debemos verificar los requisitos
          de coexistencia y completar la autorización segura.
        </p>
      </div>
    </body>
    </html>
  `);
});

// Ruta de retorno reservada para OAuth
app.get("/auth/meta/callback", (req, res) => {
  res.status(503).type("text").send(
    "La autorización de Meta todavía no está habilitada. " +
    "No se ha conectado ni modificado ningún número."
  );
});

// Comprobación de configuración sin exponer secretos
app.get("/integration/status", (req, res) => {
  res.json({
    service: "Centros Educativos WhatsApp",
    server: "online",
    app_id: APP_ID,
    configuration_id: CONFIG_ID,
    access_token_configured:
      Boolean(process.env.WHATSAPP_ACCESS_TOKEN),
    embedded_signup_enabled: false,
    coexistence_enabled: false
  });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Servidor iniciado en puerto ${PORT}`);
});

