"use strict";
const {spawn}=require("node:child_process");
let active=0;
async function convert(data,format='webm'){
 if(!Buffer.isBuffer(data)||data.length<4||data.length>16*1024*1024||!(format==="ogg"?data.subarray(0,4).toString()==="OggS":format==="webm"&&data.subarray(0,4).equals(Buffer.from([26,69,223,163]))))throw Error("Archivo inválido");
 if(active>=2)throw Error("Conversor ocupado");
 const binary=require("ffmpeg-static");if(!binary)throw Error("Conversor no disponible");
 active++;
 try{return await new Promise((resolve,reject)=>{
 const p=spawn(binary,["-nostdin","-v","error","-protocol_whitelist","pipe","-f",format,"-i","pipe:0","-map","0:a:0","-vn","-t","300","-threads","1","-c:a","libopus","-ac","1","-ar","48000","-application","voip","-b:a","32k","-f","ogg","pipe:1"],{stdio:["pipe","pipe","ignore"]});
 let size=0;const chunks=[];const timer=setTimeout(()=>p.kill("SIGKILL"),20000);
 p.stdout.on("data",b=>{size+=b.length;if(size>16*1024*1024)p.kill("SIGKILL");else chunks.push(b)});
 p.stdin.on("error",()=>{});p.on("error",e=>{clearTimeout(timer);reject(e)});
 p.on("close",code=>{clearTimeout(timer);if(code!==0||!size||size>16*1024*1024)return reject(Error("No se pudo convertir el audio"));resolve(Buffer.concat(chunks));});
 p.stdin.end(data);
 });}finally{active--;}
}
module.exports={convert};
