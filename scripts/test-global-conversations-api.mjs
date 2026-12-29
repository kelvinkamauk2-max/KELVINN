#!/usr/bin/env node
// Exercises global conversation RLS and moderation against disposable local Supabase only.
import { randomUUID } from "node:crypto";
const required=["SUPABASE_PREVIEW_URL","SUPABASE_PREVIEW_ANON_KEY","GLOBAL_CHAT_ADMIN_JWT","GLOBAL_CHAT_ADMIN_ID","GLOBAL_CHAT_EDITOR_JWT","GLOBAL_CHAT_EDITOR_ID","GLOBAL_CHAT_MEMBER_JWT","GLOBAL_CHAT_MEMBER_ID","GLOBAL_CHAT_APPLICANT_JWT","GLOBAL_CHAT_APPLICANT_ID","GLOBAL_CHAT_RATE_JWT","GLOBAL_CHAT_RATE_ID","CONFIRM_PREVIEW_ONLY"];
const missing=required.filter((key)=>!process.env[key]);
if(missing.length)throw new Error("Global conversation API test requires: "+missing.join(", "));
const base=process.env.SUPABASE_PREVIEW_URL.replace(/\/$/,"");
if(process.env.CONFIRM_PREVIEW_ONLY!=="YES")throw new Error("Set CONFIRM_PREVIEW_ONLY=YES only for a disposable local database.");
if(/cdfxfyfaienxromeokxw/.test(base))throw new Error("Refusing to run global conversation tests against IronTeal production.");
const anonKey=process.env.SUPABASE_PREVIEW_ANON_KEY;
const tokens={admin:process.env.GLOBAL_CHAT_ADMIN_JWT,editor:process.env.GLOBAL_CHAT_EDITOR_JWT,member:process.env.GLOBAL_CHAT_MEMBER_JWT,applicant:process.env.GLOBAL_CHAT_APPLICANT_JWT,rate:process.env.GLOBAL_CHAT_RATE_JWT};
const ids={admin:process.env.GLOBAL_CHAT_ADMIN_ID,editor:process.env.GLOBAL_CHAT_EDITOR_ID,member:process.env.GLOBAL_CHAT_MEMBER_ID,applicant:process.env.GLOBAL_CHAT_APPLICANT_ID,rate:process.env.GLOBAL_CHAT_RATE_ID};
const insertedMessages=[],insertedReports=[];
let failures=0;
function report(name,pass,detail=""){console.log((pass?"PASS ":"FAIL ")+name+(detail?" — "+detail:""));if(!pass)failures++;}
async function request(resource,role,options={}){
 const response=await fetch(base+"/rest/v1/"+resource,{...options,headers:{apikey:anonKey,Authorization:"Bearer "+(role==="anon"?anonKey:tokens[role]),"Content-Type":"application/json",Accept:"application/json",...(options.method==="POST"?{Prefer:"return=representation"}:{}),...(options.headers||{})}});
 return response;
}
async function rpc(name,role,args={}){
 return request("rpc/"+name,role,{method:"POST",body:JSON.stringify(args)});
}
async function createMessage(role,roomId,body){
 const response=await request("global_conversation_messages?select=id,room_id,author_id,body,status",role,{method:"POST",body:JSON.stringify({room_id:roomId,author_id:ids[role],body})});
 if(!response.ok)throw new Error("Could not create local "+role+" message (HTTP "+response.status+"): "+(await response.text()).slice(0,500));
 const rows=await response.json(),id=rows?.[0]?.id;if(!id)throw new Error("Message insert returned no ID.");
 insertedMessages.push(id);return id;
}
async function expectEmpty(resource,role,label){
 const response=await request(resource,role);
 const rows=response.ok?await response.json():null;
 report(label,response.ok&&Array.isArray(rows)&&rows.length===0,response.ok?rows.length+" row(s)":"HTTP "+response.status);
}
async function cleanup(){
 const serviceKey=process.env.SERVICE_ROLE_KEY;
 if(serviceKey){
  const auth={apikey:serviceKey,Authorization:"Bearer "+serviceKey,"Content-Type":"application/json",Prefer:"return=minimal"};
  if(insertedReports.length)await fetch(base+"/rest/v1/global_conversation_reports?id=in.("+insertedReports.join(",")+")",{method:"DELETE",headers:auth});
  if(insertedMessages.length)await fetch(base+"/rest/v1/global_conversation_messages?id=in.("+insertedMessages.join(",")+")",{method:"DELETE",headers:auth});
  for(const id of Object.values(ids))await fetch(base+"/auth/v1/admin/users/"+id,{method:"DELETE",headers:auth});
 }
}
try{
 const roomsResponse=await request("global_conversation_rooms?select=id,slug,name&is_active=eq.true&order=sort_order.asc","member");
 if(!roomsResponse.ok)throw new Error("Approved member cannot load rooms (HTTP "+roomsResponse.status+"): "+(await roomsResponse.text()).slice(0,500));
 const rooms=await roomsResponse.json(),world=rooms.find((r)=>r.slug==="world");
 report("Approved member can read curated global rooms",rooms.length>=10&&!!world,rooms.length+" rooms");
 await expectEmpty("global_conversation_rooms?select=id","applicant","Pending applicant cannot read member rooms");
 const anonRooms=await request("global_conversation_rooms?select=id","anon");
 report("Anonymous visitor cannot read member rooms",[401,403].includes(anonRooms.status),"HTTP "+anonRooms.status);
 if(!world)throw new Error("World room was not seeded.");

 const memberMessage=await createMessage("member",world.id,"Local global conversation member test "+randomUUID());
 const memberRead=await request("global_conversation_messages?select=id,body&id=eq."+memberMessage,"member");
 const memberRows=memberRead.ok?await memberRead.json():null;
 report("Approved member can post and read a real message",memberRead.ok&&memberRows?.length===1&&memberRows[0].id===memberMessage,memberRead.ok?"1 message":"HTTP "+memberRead.status);
 await expectEmpty("global_conversation_messages?select=id&id=eq."+memberMessage,"applicant","Pending applicant cannot read messages");
 const anonMessages=await request("global_conversation_messages?select=id&id=eq."+memberMessage,"anon");
 report("Anonymous visitor cannot read member messages",[401,403].includes(anonMessages.status),"HTTP "+anonMessages.status);

 const deniedInsert=await request("global_conversation_messages","applicant",{method:"POST",body:JSON.stringify({room_id:world.id,author_id:ids.applicant,body:"This must not be posted."})});
 report("Pending applicant cannot post messages",!deniedInsert.ok,"HTTP "+deniedInsert.status);
 const memberCanModerate=await rpc("global_conversation_can_moderate","member");
 const memberModerateValue=memberCanModerate.ok?await memberCanModerate.json():null;
 report("Ordinary member is not a moderator",memberCanModerate.ok&&memberModerateValue===false,memberCanModerate.ok?String(memberModerateValue):"HTTP "+memberCanModerate.status);
 const editorCanModerate=await rpc("global_conversation_can_moderate","editor");
 const editorModerateValue=editorCanModerate.ok?await editorCanModerate.json():null;
 report("Approved editor has moderation access",editorCanModerate.ok&&editorModerateValue===true,editorCanModerate.ok?String(editorModerateValue):"HTTP "+editorCanModerate.status);

 const adminMessage=await createMessage("admin",world.id,"Local moderator review fixture "+randomUUID());
 const submitted=await request("global_conversation_reports?select=id,message_id,reporter_id,status","member",{method:"POST",body:JSON.stringify({message_id:adminMessage,reporter_id:ids.member,reason:"misleading_content",details:"Disposable local moderation test."})});
 if(!submitted.ok)throw new Error("Approved member could not submit a report (HTTP "+submitted.status+"): "+(await submitted.text()).slice(0,500));
 const reportRows=await submitted.json(),reportId=reportRows?.[0]?.id;
 if(!reportId)throw new Error("Report insert returned no ID.");insertedReports.push(reportId);
 const memberReports=await request("global_conversation_reports?select=id&id=eq."+reportId,"member");
 const memberReportRows=memberReports.ok?await memberReports.json():null;
 report("Reporter can read their own report",memberReports.ok&&memberReportRows?.length===1,"HTTP "+memberReports.status);
 await expectEmpty("global_conversation_reports?select=id&id=eq."+reportId,"applicant","Pending applicant cannot read reports");
 const readerModeration=await rpc("global_moderate_conversation_message","member",{p_message_id:adminMessage,p_action:"hide",p_reason:"Member must not moderate"});
 report("Ordinary member cannot moderate messages",!readerModeration.ok,"HTTP "+readerModeration.status);

 const hidden=await rpc("global_moderate_conversation_message","editor",{p_message_id:adminMessage,p_action:"hide",p_reason:"Local test: reported content hidden"});
 report("Editor can hide a reported message",hidden.ok,"HTTP "+hidden.status);
 await expectEmpty("global_conversation_messages?select=id&id=eq."+adminMessage,"member","Hidden message is removed from member view");
 const moderatorRead=await request("global_conversation_messages?select=id,status&id=eq."+adminMessage,"editor");
 const moderatorRows=moderatorRead.ok?await moderatorRead.json():null;
 report("Moderator can inspect hidden messages",moderatorRead.ok&&moderatorRows?.length===1&&moderatorRows[0].status==="hidden","HTTP "+moderatorRead.status);
 const events=await request("global_conversation_moderation_events?select=id,message_id&message_id=eq."+adminMessage,"editor");
 const eventRows=events.ok?await events.json():null;
 report("Moderation action creates an audit event",events.ok&&eventRows?.length===1,"HTTP "+events.status);
 const restored=await rpc("global_moderate_conversation_message","editor",{p_message_id:adminMessage,p_action:"restore",p_reason:"Local test restore"});
 report("Moderator can restore a hidden message",restored.ok,"HTTP "+restored.status);
 const reviewed=await rpc("global_review_conversation_report","editor",{p_report_id:reportId,p_status:"actioned"});
 report("Moderator can resolve a report through the protected RPC",reviewed.ok,"HTTP "+reviewed.status);

 const editResponse=await request("global_conversation_messages?id=eq."+memberMessage,"member",{method:"PATCH",body:JSON.stringify({body:"Edited local member message "+randomUUID()}),headers:{Prefer:"return=representation"}});
 report("Author can edit their own recent message",editResponse.ok,"HTTP "+editResponse.status);
 const forbiddenStatus=await request("global_conversation_messages?id=eq."+memberMessage,"member",{method:"PATCH",body:JSON.stringify({status:"hidden"}),headers:{Prefer:"return=representation"}});
 report("Member cannot change moderation status directly",!forbiddenStatus.ok,"HTTP "+forbiddenStatus.status);

 const blockMessage=await createMessage("admin",world.id,"Local block fixture "+randomUUID());
 const blocked=await request("member_blocks","member",{method:"POST",body:JSON.stringify({blocker_id:ids.member,blocked_id:ids.admin})});
 report("Member can block another account using existing block controls",blocked.ok,"HTTP "+blocked.status);
 await expectEmpty("global_conversation_messages?select=id&id=eq."+blockMessage,"member","Blocked member messages are hidden from the blocker");

 const rateBodies=[];
 for(let i=0;i<8;i++){
  const id=await createMessage("rate",world.id,"Rate fixture "+i+" "+randomUUID());rateBodies.push(id);
 }
 const overLimit=await request("global_conversation_messages","rate",{method:"POST",body:JSON.stringify({room_id:world.id,author_id:ids.rate,body:"Ninth rate fixture "+randomUUID()})});
 report("Database rate limit blocks a ninth post in one minute",!overLimit.ok,"HTTP "+overLimit.status);
 const duplicateBody="Duplicate fixture "+randomUUID();
 await createMessage("rate",world.id,duplicateBody);
 const duplicate=await request("global_conversation_messages","rate",{method:"POST",body:JSON.stringify({room_id:world.id,author_id:ids.rate,body:duplicateBody})});
 report("Database rejects duplicate rapid posts",!duplicate.ok,"HTTP "+duplicate.status);
}finally{
 await cleanup();
}
if(failures){console.error(failures+" global conversation access-control assertion(s) failed.");process.exitCode=1;}
else console.log("All global conversation RLS, rate-limit, reporting, block and moderation checks passed on disposable local Supabase.");
