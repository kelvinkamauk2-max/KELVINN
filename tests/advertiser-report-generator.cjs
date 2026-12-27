"use strict";
const assert = require("node:assert/strict");
const {validate, render} = require("../scripts/generate-advertiser-report");

const base = {
  campaign: {advertiser:"Example Ltd", reference:"IT-001", reporting_period:"1–7 Jan 2027"},
  deliverables: [
    {name:"Sponsored story", status:"Delivered", evidence:"Published URL and dated screenshot", url:"https://ironteal.pages.dev/story.html"}
  ],
  metrics: {
    page_views:{value:42, source:"Analytics export", period:"1–7 Jan 2027"},
    newsletter_clicks:{value:null}
  },
  evidence_links:[{label:"Live article",url:"https://ironteal.pages.dev/story.html"}]
};

const checked = validate(base);
const report = render(checked);
assert.match(report, /Example Ltd/);
assert.match(report, /42/);
assert.match(report, /Not measured for this campaign/);
assert.match(report, /Published URL and dated screenshot/);

assert.throws(() => validate({...base, deliverables:[{name:"Sponsored story",status:"Delivered"}]}), /evidence reference/);
assert.throws(() => validate({...base, metrics:{page_views:{value:42}}}), /requires a named source/);
assert.throws(() => validate({...base, metrics:{page_views:{value:-1,source:"Analytics"}}}), /non-negative number/);
assert.throws(() => validate({...base, evidence_links:[{label:"Unsafe",url:"javascript:alert(1)"}]}), /http or https/);
assert.throws(() => validate({...base, deliverables:[{name:"Ad",status:"Unknown"}]}), /status must be/);


const fs = require("node:fs");
const path = require("node:path");
const {validate: validateRegister} = require("../scripts/validate-advertiser-evidence");
const registerPath = path.join(__dirname, "../commercial/operations/examples/advertiser-campaign-evidence.example.json");
const register = JSON.parse(fs.readFileSync(registerPath, "utf8"));
assert.deepEqual(validateRegister(register), [], "evidence-register example should validate");
const invalidRegister = structuredClone(register);
invalidRegister.deliverables[0].status = "delivered";
assert.throws(() => validate(invalidRegister), /Evidence register is invalid/);
const completedRegister = structuredClone(register);
completedRegister.deliverables[0].status = "delivered";
completedRegister.deliverables[0].approval = {
  decision: "approved", date: "2026-12-01", evidence_ref: "approval-log-001"
};
completedRegister.deliverables[0].publication = {
  url: "https://example.com/sponsored-story", published_at: "2026-12-02T10:00:00Z"
};
completedRegister.deliverables[0].delivery_evidence = [{
  kind: "screenshot_reference", reference: "evidence/story-capture-001.png",
  recorded_at: "2026-12-02T10:05:00Z"
}];
completedRegister.deliverables[0].metrics = [{
  name: "page_views", value: 128, source_ref: "analytics-export-001",
  measured_at: "2026-12-08T10:00:00Z"
}, {
  name: "engaged reads", value: 76, source_ref: "analytics-export-001",
  measured_at: "2026-12-08T10:00:00Z"
}];
const registerReport = render(validate(completedRegister));
assert.match(registerReport, /Example Organisation/);
assert.match(registerReport, /approval-log-001/);
assert.match(registerReport, /screenshot_reference: evidence\/story-capture-001.png/);
assert.match(registerReport, /https:\/\/example.com\/sponsored-story/);
assert.match(registerReport, /128/);
assert.match(registerReport, /engaged reads/);
assert.match(registerReport, /Not measured for this campaign/);

console.log("Advertiser report generator validation tests passed.");
