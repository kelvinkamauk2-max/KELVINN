import assert from "node:assert/strict";
import worker from "../workers/translation/src/index.mjs";
const kv = new Map();
const cache = { async get(k) { return kv.get(k) || null; }, async put(k,v) { kv.set(k,v); } };
const usage = {
  count: 0,
  prepare() {
    const self = this;
    return { bind(day,count,chars,maxRequests,maxChars) { return { async all() {
      if (self.count+count>maxRequests || chars>maxChars) return {results:[]};
      self.count+=count; return {results:[{request_count:self.count}]};
    } }; } };
  }
};
let calls=0;
const env={AI:{async run(model,args){calls++;return {translated_text:"["+args.target_lang+"] "+args.text};}},CACHE:cache,USAGE:usage,ALLOWED_ORIGIN:"https://ironteal.pages.dev"};
function req(body,origin="https://ironteal.pages.dev") {
  return new Request("https://translation.test/",{method:"POST",headers:{Origin:origin,"Content-Type":"application/json","CF-Connecting-IP":"203.0.113.8"},body:JSON.stringify(body)});
}
const first=await worker.fetch(req({targetLang:"sw",segments:[{id:"a",text:"Hello world"}]}),env);
assert.equal(first.status,200);
assert.equal((await first.json()).translations[0].text,"[swahili] Hello world");
assert.equal(calls,1);
const cached=await worker.fetch(req({targetLang:"sw",segments:[{id:"b",text:"Hello world"}]}),env);
assert.equal(cached.status,200);
assert.equal(calls,1,"Cache hit must not invoke AI");
const preflight = await worker.fetch(new Request("https://translation.test/", { method: "OPTIONS", headers: { Origin: "https://ironteal.pages.dev" } }), env);
assert.equal(preflight.status, 200, "CORS preflight must return a valid response");
assert.equal((await worker.fetch(req({targetLang:"xx",segments:[{id:"a",text:"Hello"}]}),env)).status,400);
for (const [lang,label] of [["fr","french"],["ar","arabic"]]) {
  const response = await worker.fetch(req({targetLang:lang,segments:[{id:"x-"+lang,text:"A distinct phrase "+lang}]}),env);
  assert.equal(response.status,200);
  assert.equal((await response.json()).translations[0].text,"["+label+"] A distinct phrase "+lang);
}
usage.count = 60;
const callsBeforeExhaustion = calls;
const exhausted = await worker.fetch(req({targetLang:"fr",segments:[{id:"limit",text:"A never cached phrase"}]}),env);
assert.equal(exhausted.status,429,"Daily service cap must stop new inference work");
assert.equal((await exhausted.json()).code,"DAILY_LIMIT");
assert.equal(calls,callsBeforeExhaustion,"Quota exhaustion must not call the AI provider");
const failingEnv = { ...env, AI: { async run(){ throw new Error("provider quota"); } }, USAGE: { prepare(){ return { bind(){ return { async all(){ return {results:[{request_count:1}]}; } }; } }; } } };
const failedInference = await worker.fetch(req({targetLang:"ar",segments:[{id:"fail",text:"A failure-path phrase"}]}),failingEnv);
assert.equal(failedInference.status,503,"Provider quota failures must return a graceful service error");
const failureBody = await failedInference.json();
assert.equal(failureBody.code,"INFERENCE_UNAVAILABLE");
assert.equal(failureBody.translated?.length || 0,0,"A provider failure must not expose partial translated content");
assert.equal(kv.has("translation:v1:ar:" + await (async () => {
  const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode("A failure-path phrase"));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
})()),false,"A provider failure must not cache an empty or failed result");
assert.equal((await worker.fetch(req({targetLang:"fr",segments:[{id:"a",text:"Hello"}]},"https://evil.example"),env)).status,403);
console.log("IronTeal translation Worker unit checks passed.");
