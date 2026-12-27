const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  parseFeed,
  fallbackSummary,
  saveArchive,
  getGdelt
} = require("../scripts/fetch-news.js");

async function main() {
  const examples = [
    ["Root batting with England four wickets down vs South Africa LIVE!", "A live match update"],
    ["The Man Trying to Save AI Founders With Sword Fighting and a Real-Life ‘Truman Show’ - WSJ", "The profile examines"],
    ["WeAreAllScrewed Is The Fallout Simulator You Wish We Didn’t Need - Hackaday", "The feature looks at"],
    ["The 25 Best Switch 2 Games - Polygon.com", "The roundup highlights"]
  ];
  for (const [headline, prefix] of examples) {
    assert.ok(fallbackSummary(headline).startsWith(prefix), "fallback summary should be grounded in the headline");
  }

  const parsed = parseFeed(
    "<rss><channel><item><title>WeAreAllScrewed Is The Fallout Simulator</title>" +
    "<link>https://example.test/fallout</link><pubDate>Sat, 27 Dec 2026 10:00:00 GMT</pubDate>" +
    "</item></channel></rss>",
    { category: "Technology", outlet: "Hackaday" }
  );
  assert.equal(parsed.length, 1);
  assert.ok(parsed[0].summary, "RSS item without description must get a non-empty fallback summary");

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ironteal-news-"));
  try {
    const dayFile = path.join(temp, "2026-12-27.json");
    fs.writeFileSync(dayFile, JSON.stringify({
      date: "2026-12-27",
      items: [{ headline: "Old headline", link: "https://example.test/archive", summary: "" }]
    }));
    saveArchive([{
      headline: "Old headline revised",
      link: "https://example.test/archive",
      date: "2026-12-27",
      outlet: "Example",
      summary: "A source-provided summary."
    }], temp, "2026-12-27");
    const archived = JSON.parse(fs.readFileSync(dayFile, "utf8")).items[0];
    assert.equal(archived.headline, "Old headline revised");
    assert.equal(archived.summary, "A source-provided summary.");
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }

  const oldFetch = global.fetch;
  const oldSetTimeout = global.setTimeout;
  let attempts = 0;
  global.fetch = async () => {
    attempts += 1;
    if (attempts === 1) return { ok: false, status: 429 };
    return {
      ok: true,
      text: async () => JSON.stringify({
        articles: [{
          title: "Kenya news update",
          url: "https://example.test/kenya",
          seendate: "20261227T100000Z",
          domain: "example.test"
        }]
      })
    };
  };
  global.setTimeout = (callback) => { callback(); return 0; };
  try {
    const result = await getGdelt({ query: "sourcecountry:KE sourcelang:english", category: "World", outlet: "GDELT · Kenya" });
    assert.equal(attempts, 2, "GDELT should retry a transient rate-limit response");
    assert.equal(result.length, 1);
    assert.ok(result[0].summary);
  } finally {
    global.fetch = oldFetch;
    global.setTimeout = oldSetTimeout;
  }

  const fallbackFetch = global.fetch;
  const fallbackTimeout = global.setTimeout;
  let fallbackAttempts = 0;
  global.fetch = async () => {
    fallbackAttempts += 1;
    if (fallbackAttempts <= 3) return { ok: false, status: 503 };
    return {
      ok: true,
      text: async () => (
        "<rss><channel><item><title>Kenya parliament reviews new policy</title>" +
        "<link>https://example.test/kenya-policy</link>" +
        "<description>Kenya lawmakers review a new public policy proposal.</description>" +
        "<pubDate>Sat, 27 Dec 2026 10:00:00 GMT</pubDate>" +
        "</item></channel></rss>"
      )
    };
  };
  global.setTimeout = (callback) => { callback(); return 0; };
  try {
    const fallbackItems = await getGdelt({
      query: "sourcecountry:KE sourcelang:english",
      category: "World",
      outlet: "GDELT · Kenya",
      fallbackUrl: "https://news.google.com/rss/search?q=Kenya"
    });
    assert.equal(fallbackAttempts, 4, "GDELT should use the RSS fallback after bounded retries");
    assert.equal(fallbackItems[0].outlet, "Kenya News (Google News)");
    assert.ok(fallbackItems[0].summary);
  } finally {
    global.fetch = fallbackFetch;
    global.setTimeout = fallbackTimeout;
  }

  console.log("Headline summary, archive refresh and GDELT retry and Kenya RSS fallback tests passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
