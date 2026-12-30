const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  parseFeed,
  fallbackSummary,
  saveArchive,
  getGdelt,
  FEEDS
} = require("../scripts/fetch-news.js");
const KenyaNews = require("../kenya-news.js");

async function main() {
  const kenyaFeedNames = FEEDS.filter((feed) => feed.category === "Kenya").map((feed) => feed.outlet);
  for (const outlet of ["Kenya News Agency", "Nation (Kenya)", "The Standard (Kenya)", "KBC (Kenya)", "Business Daily Africa", "The Star (Kenya)", "Citizen Digital"]) {
    assert.ok(kenyaFeedNames.includes(outlet), "dedicated Kenya category should include " + outlet);
  }
  assert.ok(!FEEDS.some((feed) => feed.outlet === "GDELT · Kenya" && feed.category === "Kenya"),
    "broad GDELT discovery must not be treated as a verified Kenya publisher feed");

  const trustedKenya = {
    headline: "Kenya records a new innovation milestone",
    link: "https://nation.africa/kenya/news/innovation-milestone",
    outlet: "Nation (Kenya)",
    summary: "Researchers in Nairobi reported a new breakthrough."
  };
  assert.equal(KenyaNews.isTrustedKenyaStory(trustedKenya), true,
    "a Kenya-relevant story from a trusted publisher domain should be included");
  assert.equal(KenyaNews.isTrustedKenyaStory({
    ...trustedKenya, link: "https://kenyastar.com/news/innovation-milestone"
  }), false, "unapproved lookalike domains must be excluded");
  assert.equal(KenyaNews.isTrustedKenyaStory({
    ...trustedKenya, link: "https://news.google.com/rss/articles/example"
  }), false, "aggregator links must not be presented as verified publisher links");
  assert.equal(KenyaNews.isTrustedKenyaStory({
    ...trustedKenya, headline: "Global technology company announces new product",
    summary: "The launch took place in London."
  }), false, "stories without Kenya relevance must be excluded");
  const selectedKenya = KenyaNews.select([trustedKenya, trustedKenya]);
  assert.equal(selectedKenya.latest.length, 1, "Kenya stream should deduplicate direct publisher links");
  assert.equal(selectedKenya.achievements.length, 1, "achievement signals should be surfaced separately");
  const falsePositive = {
    headline: "Marsden Madoka, Kenya's first Kenyatta Aide-de-Camp, dies at 83",
    link: "https://nation.africa/kenya/news/madoka-obituary",
    outlet: "Nation (Kenya)",
    summary: "A former public official has died."
  };
  const preciseSelection = KenyaNews.select([trustedKenya, falsePositive]);
  assert.equal(preciseSelection.achievements.length, 1,
    "a biographical use of 'first' in an obituary must not be mislabelled as an achievement");

  const newsroomHtml = fs.readFileSync(path.join(__dirname, "..", "newsroom.html"), "utf8");
  const newsroomJs = fs.readFileSync(path.join(__dirname, "..", "newsroom.js"), "utf8");
  assert.ok(newsroomHtml.includes('id="kenya-focus"') && newsroomHtml.includes('id="kenya-latest"'),
    "newsroom should contain a dedicated Kenya focus section and live headline container");
  assert.ok(newsroomHtml.includes('src="kenya-news.js"') && newsroomJs.includes("renderKenya(d)"),
    "newsroom should load and render the Kenya source-screening helper");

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
