"use strict";
function calculate(db,store,user,now=new Date()){
 if(!["director","supervisor"].includes(user.role))throw Error("Forbidden");
 const day=t=>new Date(Date.parse(t)-10800000).toISOString().slice(0,10);
 const today=day(now.toISOString()),clients=store.list(user);
 const advisors=["asesor1","asesor2"].map(id=>({id,clients:0,repliesToday:0,attendedToday:0,manualToday:0,pending:0,urgent:0,clear:0,averageMinutes:null,responseSamples:0,byStage:{nuevo:0,seguimiento:0,inscripto:0,no_interesado:0,sin_respuesta:0},conversion:null}));
 const map=new Map(advisors.map(a=>[a.id,a])),answered=new Map(advisors.map(a=>[a.id,new Set()])),manual=new Map(advisors.map(a=>[a.id,new Set()])),sums=new Map(advisors.map(a=>[a.id,0]));
 for(const c of clients){const a=map.get(c.owner);if(!a)continue;a.clients++;a.byStage[c.stage]++;a[c.attention==="answered"?"clear":c.attention]++;}
 const rows=db.prepare("SELECT m.*,d.status FROM crm_messages m LEFT JOIN crm_delivery d ON d.id=m.id ORDER BY m.phone,m.created,m.rowid").iterate();
 let phone=null,pending=null;
 for(const m of rows){
 if(m.phone!==phone){phone=m.phone;pending=null;}
 if(m.direction==="in"){if(pending===null)pending=Date.parse(m.created);continue;}
 if(m.status==="failed"||m.actor==="Bienvenida automática")continue;
 const a=map.get(m.actor);
 if(a&&day(m.created)===today){a.repliesToday++;if(pending!==null){answered.get(a.id).add(phone);a.responseSamples++;sums.set(a.id,sums.get(a.id)+Math.max(0,Date.parse(m.created)-pending)/60000);}}
 pending=null;
 }
 for(const r of db.prepare("SELECT actor,phone,created FROM crm_attention_closed").iterate()){if(map.has(r.actor)&&day(r.created)===today)manual.get(r.actor).add(r.phone);}
 for(const a of advisors){a.attendedToday=answered.get(a.id).size;a.manualToday=manual.get(a.id).size;a.averageMinutes=a.responseSamples?Math.round(sums.get(a.id)/a.responseSamples*10)/10:null;a.conversion=a.clients?Math.round(1000*a.byStage.inscripto/a.clients)/10:null;}
 return {unassigned:clients.filter(c=>!c.owner).length,advisors};
}
module.exports={calculate};
