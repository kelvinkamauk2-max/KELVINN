#!/usr/bin/env node
// Exercises Living Globe discussion RLS and moderation RPC against disposable local Supabase only.
const required=["SUPABASE_PREVIEW_URL","SUPABASE_PREVIEW_ANON_KEY","PREVIEW_EDITOR_JWT","PREVIEW_READER_JWT","PREVIEW_ADMIN_JWT","CONFIRM_PREVIEW_ONLY"];
const missing=required.filter((x)=>!process.env[x]);
if(missing.length)throw new Error("Missing local moderation test variables: "+missing.join(", "));
const base=process.env.SUPABASE_PREVIEW_URL.replace(/\/$/,"");
if(process.env.CONFIRM_PREVIEW_ONLY!=="YES")throw new Error("Refusing to run without the disposable-local confirmation.");
if(/cdfxfyfaienxromeokxw|supabase\.co/i.test(base))throw new Error("Refusing to run moderation API tests outside a local disposable Supabase instance.");
const anon=process.env.SUPABASE_PREVIEW_ANON_KEY;
const tokens={anon,editor:process.env.PREVIEW_EDITOR_JWT,reader:process.env.PREVIEW_READER_JWT,admin:process.env.PREVIEW_ADMIN_JWT};
const userId=(token)=>JSON.parse(Buffer.from(token.split(".")[1],"base64url").toString("utf8")).sub;
const editorId=userId(tokens.editor),readerId=userId(tokens.reader);
const marker="globe-moderation-"+crypto.randomUUID();
let discussionId=null;
let reportIds=[];
let failures=0;
function check(name,pass,detail=""){console.log((pass?"PASS ":"FAIL ")+name+(detail?" — "+detail:""));if(!pass)failures++;}
async function request(resource,role,options={}){
 return fetch(base+"/rest/v1/"+resource,{...options,headers:{apikey:anon,Authorization:"Bearer "+tokens[role],"Content-Type":"application/json",Accept:"application/json",...(options.method==="POST"?{Prefer:"return=representation"}:{}),...(options.headers||{})}});
}
async function rpc(name,role,args){
 return request("rpc/"+name,role,{method:"POST",body:JSON.stringify(args)});
}
async function rows(resource,role){
 const r=await request(resource,role);return {response:r,data:r.ok?await r.json():null};
}
async function moderate(action,role,reportId){
 return rpc("moderate_living_globe_discussion",role,{p_discussion_id:discussionId,p_report_id:reportId,p_action:action,p_note:"Disposable local moderation test "+marker});
}
try{
 const created=await request("living_globe_discussions?select=id","reader",{method:"POST",body:JSON.stringify({region_key:"world",region_label:"Global",topic:"General",body:"Disposable moderation fixture "+marker})});
 if(!created.ok)throw new Error("Could not create discussion fixture HTTP "+created.status+": "+(await created.text()).slice(0,400));
 discussionId=(await created.json())?.[0]?.id;
 if(!discussionId)throw new Error("Discussion fixture returned no id.");

 const visible=await rows("living_globe_discussions?select=id,status&id=eq."+discussionId,"reader");
 check("eligible reader can read visible public discussion",visible.response.ok&&visible.data.length===1,"HTTP "+visible.response.status);

 const report=await request("living_globe_discussion_reports?select=id","reader",{method:"POST",body:JSON.stringify({discussion_id:discussionId,reporter_id:readerId,reason:"other",details:"Disposable report "+marker})});
 if(!report.ok)throw new Error("Could not create reader report fixture HTTP "+report.status+": "+(await report.text()).slice(0,400));
 const reportId=(await report.json())?.[0]?.id;reportIds.push(reportId);
 if(!reportId)throw new Error("Report fixture returned no id.");

 const readerAudit=await rows("living_globe_discussion_moderation_actions?select=id&limit=10","reader");
 check("ordinary reader cannot read moderator audit trail",readerAudit.response.ok&&readerAudit.data.length===0,"HTTP "+readerAudit.response.status+", rows "+(readerAudit.data||[]).length);
 const readerHidden=await moderate("hide_post","reader",reportId);
 check("ordinary reader cannot invoke moderator actions",!readerHidden.ok,"HTTP "+readerHidden.status);

 const queue=await rows("living_globe_discussion_reports?select=id,discussion_id,status&id=eq."+reportId,"editor");
 check("editor can read private report queue",queue.response.ok&&queue.data.length===1,"HTTP "+queue.response.status);
 const hidden=await moderate("hide_post","editor",reportId);
 check("editor can hide reported discussion through audited RPC",hidden.ok,"HTTP "+hidden.status);
 const readerAfterHide=await rows("living_globe_discussions?select=id&id=eq."+discussionId,"reader");
 check("hidden discussion is no longer visible to readers",readerAfterHide.response.ok&&readerAfterHide.data.length===0,"HTTP "+readerAfterHide.response.status);
 const editorHidden=await rows("living_globe_discussions?select=id,status&id=eq."+discussionId,"editor");
 check("moderator can inspect hidden discussion",editorHidden.response.ok&&editorHidden.data.length===1&&editorHidden.data[0].status==="hidden","HTTP "+editorHidden.response.status);
 const moderatorDelete=await request("living_globe_discussions?id=eq."+discussionId,"editor",{method:"DELETE",headers:{Prefer:"return=representation"}});
 check("moderators must use audited removal instead of hard delete",[401,403].includes(moderatorDelete.status)||moderatorDelete.ok&&((await moderatorDelete.json()).length===0),"HTTP "+moderatorDelete.status);

 const readerPatch=await request("living_globe_discussions?id=eq."+discussionId,"reader",{method:"PATCH",headers:{Prefer:"return=representation"},body:JSON.stringify({status:"visible"})});
 check("ordinary reader cannot directly change discussion status",[401,403].includes(readerPatch.status)||readerPatch.ok&&((await readerPatch.json()).length===0),"HTTP "+readerPatch.status);
 const readerReportPatch=await request("living_globe_discussion_reports?id=eq."+reportId,"reader",{method:"PATCH",headers:{Prefer:"return=representation"},body:JSON.stringify({status:"resolved"})});
 check("ordinary reader cannot directly change report status",[401,403].includes(readerReportPatch.status)||readerReportPatch.ok&&((await readerReportPatch.json()).length===0),"HTTP "+readerReportPatch.status);

 const audit=await rows("living_globe_discussion_moderation_actions?select=id,action,moderator_id&discussion_id=eq."+discussionId,"editor");
 check("moderator audit trail records the hide action",audit.response.ok&&audit.data.some((x)=>x.action==="hide_post"&&x.moderator_id===editorId),"HTTP "+audit.response.status);
 const forgedAudit=await request("living_globe_discussion_moderation_actions","editor",{method:"POST",body:JSON.stringify({discussion_id:discussionId,moderator_id:editorId,action:"hide_post",note:"forged"})});
 check("clients cannot forge moderation audit rows",!forgedAudit.ok,"HTTP "+forgedAudit.status);

 const restored=await moderate("restore_post","editor",reportId);
 check("editor can restore hidden discussion",restored.ok,"HTTP "+restored.status);
 const readerRestored=await rows("living_globe_discussions?select=id&id=eq."+discussionId,"reader");
 check("restored discussion returns to public feed",readerRestored.response.ok&&readerRestored.data.length===1,"HTTP "+readerRestored.response.status);

 const resolved=await moderate("resolve_report","editor",reportId);
 check("editor can resolve report",resolved.ok,"HTTP "+resolved.status);
 const reportResolved=await rows("living_globe_discussion_reports?select=status&id=eq."+reportId,"editor");
 check("resolved report status is saved",reportResolved.response.ok&&reportResolved.data[0]?.status==="resolved","HTTP "+reportResolved.response.status);

 const removed=await moderate("remove_post","editor",reportId);
 check("editor can remove a post through the audited workflow",removed.ok,"HTTP "+removed.status);
 const readerRemoved=await rows("living_globe_discussions?select=id&id=eq."+discussionId,"reader");
 check("removed discussion is hidden from readers",readerRemoved.response.ok&&readerRemoved.data.length===0,"HTTP "+readerRemoved.response.status);
 const restoreRemoved=await moderate("restore_post","editor",reportId);
 check("editor can restore a removed post",restoreRemoved.ok,"HTTP "+restoreRemoved.status);

 const second=await request("living_globe_discussion_reports?select=id","reader",{method:"POST",body:JSON.stringify({discussion_id:discussionId,reporter_id:readerId,reason:"spam",details:"Second disposable report "+marker})});
 if(!second.ok)throw new Error("Could not create second report fixture HTTP "+second.status);
 const secondId=(await second.json())?.[0]?.id;reportIds.push(secondId);
 const dismissed=await moderate("dismiss_report","admin",secondId);
 check("admin can dismiss report",dismissed.ok,"HTTP "+dismissed.status);
 const adminAudit=await rows("living_globe_discussion_moderation_actions?select=id,action&discussion_id=eq."+discussionId,"admin");
 check("admin can inspect moderation audit trail",adminAudit.response.ok&&adminAudit.data.some((x)=>x.action==="dismiss_report"),"HTTP "+adminAudit.response.status);
}finally{
 if(discussionId){
  const cleanup=await request("living_globe_discussions?id=eq."+discussionId,"reader",{method:"DELETE"});
  if(!cleanup.ok)console.error("WARN could not remove disposable discussion fixture: HTTP "+cleanup.status);
 }
}
if(failures){console.error(failures+" Living Globe moderation assertion(s) failed.");process.exitCode=1;}
else console.log("All Living Globe discussion and moderator role-matrix checks passed. Disposable records cleaned up.");
