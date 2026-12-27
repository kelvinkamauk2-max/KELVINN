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

console.log("Advertiser report generator validation tests passed.");
