"use strict";
function init(db){
 db.exec("CREATE TABLE IF NOT EXISTS crm_delivery(id TEXT PRIMARY KEY,status TEXT NOT NULL,stamp INTEGER NOT NULL,error_code TEXT)");
 const up=db.prepare("INSERT INTO crm_delivery VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,stamp=excluded.stamp,error_code=excluded.error_code WHERE excluded.stamp>=crm_delivery.stamp AND (crm_delivery.status NOT IN ('read','delivered') OR excluded.status='read')");
 function record(s){if(typeof s?.id!=="string"||s.id.length>512||!["sent","delivered","read","failed"].includes(s.status))return;const stamp=Number(s.timestamp);if(!Number.isSafeInteger(stamp)||stamp<=0)return;const code=String(s.errors?.[0]?.code||"");up.run(s.id,s.status,stamp,/^\d{1,12}$/.test(code)?code:null);}
 return {record};
}
module.exports={init};
