#!/usr/bin/env node
// Creates disposable identities for the isolated local Supabase global-conversation tests.
import { appendFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";

const apiUrl=process.env.API_URL,anonKey=process.env.ANON_KEY,serviceKey=process.env.SERVICE_ROLE_KEY;
if(!apiUrl||!anonKey||!serviceKey)throw new Error("Local Supabase API_URL, ANON_KEY and SERVICE_ROLE_KEY are required.");
if(/cdfxfyfaienxromeokxw/.test(apiUrl))throw new Error("Refusing to create test users in IronTeal production.");
const password="Local-Global-Chat-"+randomUUID()+"-Aa9!";
const marker=randomUUID().slice(0,8),users={};
async function call(path,key,token,options={}){
 const response=await fetch(apiUrl+path,{...options,headers:{apikey:key,Authorization:"Bearer "+token,"Content-Type":"application/json",...(options.headers||{})}});
 const body=await response.text();
 if(!response.ok)throw new Error(path+" returned HTTP "+response.status+": "+body.slice(0,500));
 return body?JSON.parse(body):null;
}
const fixtures=[
 ["admin","admin","approved"],
 ["editor","editor","approved"],
 ["member","journalist","approved"],
 ["applicant","applicant","pending"],
 ["rate","journalist","approved"]
];
for(const [key,role,accountStatus] of fixtures){
 const email=key+"-"+marker+"@example.test";
 const created=await call("/auth/v1/admin/users",serviceKey,serviceKey,{method:"POST",body:JSON.stringify({email,password,email_confirm:true,user_metadata:{full_name:"Local "+key+" fixture"}})});
 if(!created.id)throw new Error("Auth did not return an ID for "+key);
 await call("/rest/v1/profiles?id=eq."+created.id,serviceKey,serviceKey,{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({role,account_status:accountStatus,full_name:"Local "+key+" fixture"})});
 const session=await call("/auth/v1/token?grant_type=password",anonKey,anonKey,{method:"POST",body:JSON.stringify({email,password})});
 if(!session.access_token)throw new Error("Auth did not return a JWT for "+key);
 users[key]={id:created.id,jwt:session.access_token};
}
const envFile=process.env.GITHUB_ENV;
if(!envFile)throw new Error("GITHUB_ENV is required.");
const values={
 SUPABASE_PREVIEW_URL:apiUrl,
 SUPABASE_PREVIEW_ANON_KEY:anonKey,
 GLOBAL_CHAT_ADMIN_JWT:users.admin.jwt,
 GLOBAL_CHAT_ADMIN_ID:users.admin.id,
 GLOBAL_CHAT_EDITOR_JWT:users.editor.jwt,
 GLOBAL_CHAT_EDITOR_ID:users.editor.id,
 GLOBAL_CHAT_MEMBER_JWT:users.member.jwt,
 GLOBAL_CHAT_MEMBER_ID:users.member.id,
 GLOBAL_CHAT_APPLICANT_JWT:users.applicant.jwt,
 GLOBAL_CHAT_APPLICANT_ID:users.applicant.id,
 GLOBAL_CHAT_RATE_JWT:users.rate.jwt,
 GLOBAL_CHAT_RATE_ID:users.rate.id,
 CONFIRM_PREVIEW_ONLY:"YES"
};
await appendFile(envFile,Object.entries(values).map(([k,v])=>k+"="+v).join("\n")+"\n");
console.log("Created disposable admin, editor, approved member, applicant and rate-limit test accounts. Credentials were passed to later steps without printing them.");
