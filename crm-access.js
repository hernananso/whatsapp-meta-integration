"use strict";
const crypto=require("node:crypto");
const profiles=Object.freeze({
 director:{role:"director",label:"Director"},
 vicedirectora:{role:"supervisor",label:"Vicedirectora"},
 asesor1:{role:"advisor",label:"Asesor 1"},
 asesor2:{role:"advisor",label:"Asesor 2"}
});
function authenticate(username,password,env=process.env){
 if(typeof username!=="string"||typeof password!=="string"||!Object.hasOwn(profiles,username))return null;
 const expected=env["CRM_PASSWORD_"+username.toUpperCase()];
 if(!expected||expected.length<12)return null;
 const hash=x=>crypto.createHash("sha256").update(x).digest();
 if(!crypto.timingSafeEqual(hash(password),hash(expected)))return null;
 return {id:username,...profiles[username]};
}
function canView(user,owner){
 if(!user||!Object.hasOwn(profiles,user.id))return false;
 const role=profiles[user.id].role;
 return role==="director"||role==="supervisor"||(role==="advisor"&&owner===user.id);
}
function canAssign(user,target){
 return !!user&&Object.hasOwn(profiles,user.id)&&["director","supervisor"].includes(profiles[user.id].role)&&Object.hasOwn(profiles,target)&&profiles[target].role==="advisor";
}
module.exports={profiles,authenticate,canView,canAssign};
