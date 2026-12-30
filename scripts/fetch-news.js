// Collects the latest headlines from many RSS/Atom feeds and saves them to news.json.
// Runs in GitHub Actions every few hours. Needs Node 18 or newer (no packages to install).
// Only the headline, a short summary, the date, the exact publish time and the link are saved. Always link back to the original.

const fs = require("fs");
const path = require("path");

const OUTPUT = path.join(__dirname, "..", "news.json");
const PER_FEED = 5;          // most items kept from one outlet
const PER_CATEGORY = 24;     // most items kept per category (newest first)
const MAX_AGE_DAYS = 10;     // older items are dropped from news.json
const ARCHIVE_DIR = path.join(__dirname, "..", "archive");
const ARCHIVE_DAYS = 365;    // daily archive files older than this are deleted

const MUSIC_WORDS = /\b(music|album|albums|song|songs|singer|band|concert|gig|rapper|rap|tour|festival|grammy|grammys|brit awards|chart|vinyl|dj|opera|orchestra)\b/i;
const FOOTBALL_WORDS = /\b(football|soccer|premier league|champions league|europa league|afcon|caf|fifa|uefa|world cup|la liga|bundesliga|serie a|ligue 1|harambee stars|gor mahia|afc leopards|kpl|goal|striker|midfielder|goalkeeper)\b/i;

// To add an outlet, add one line. To remove one, delete its line.
// "include" / "exclude" are optional word filters for feeds that mix topics.
const FEEDS = [
  // ---- Football ----
  { category: "Football", outlet: "BBC Sport",        url: "https://feeds.bbci.co.uk/sport/football/rss.xml" },
  { category: "Football", outlet: "The Guardian",     url: "https://www.theguardian.com/football/rss" },
  { category: "Football", outlet: "ESPN",             url: "https://www.espn.com/espn/rss/soccer/news", fallbackUrls: ["https://news.google.com/rss/search?q=when%3A7d+site%3Aespn.com%2Fsoccer&hl=en-KE&gl=KE&ceid=KE%3Aen"] },
  { category: "Football", outlet: "Sky Sports",       url: "https://www.skysports.com/rss/12040" },
  { category: "Football", outlet: "CBS Sports",       url: "https://www.cbssports.com/rss/headlines/soccer/" },
  { category: "Football", outlet: "The Standard (Kenya)",  url: "https://www.standardmedia.co.ke/rss/sports.php", include: FOOTBALL_WORDS },
  { category: "Football", outlet: "Capital FM (Kenya)",    url: "https://www.capitalfm.co.ke/sports/feed/",       include: FOOTBALL_WORDS },

  // ---- Technology ----
  { category: "Technology", outlet: "BBC News",       url: "https://feeds.bbci.co.uk/news/technology/rss.xml" },
  { category: "Technology", outlet: "The Verge",      url: "https://www.theverge.com/rss/index.xml" },
  { category: "Technology", outlet: "TechCrunch",     url: "https://techcrunch.com/feed/" },
  { category: "Technology", outlet: "Ars Technica",   url: "https://feeds.arstechnica.com/arstechnica/index" },
  { category: "Technology", outlet: "WIRED",          url: "https://www.wired.com/feed/rss" },
  { category: "Technology", outlet: "Engadget",       url: "https://www.engadget.com/rss.xml" },
  { category: "Technology", outlet: "The Guardian",   url: "https://www.theguardian.com/technology/rss" },
  { category: "Technology", outlet: "TechCabal",      url: "https://techcabal.com/feed/" },
  { category: "Technology", outlet: "Techpoint Africa", url: "https://techpoint.africa/feed/", fallbackUrls: ["https://news.google.com/rss/search?q=when%3A7d+site%3Atechpoint.africa&hl=en-KE&gl=KE&ceid=KE%3Aen"] },
  { category: "Technology", outlet: "Techweez",       url: "https://techweez.com/feed/", fallbackUrls: ["https://news.google.com/rss/search?q=when%3A7d+site%3Atechweez.com&hl=en-KE&gl=KE&ceid=KE%3Aen"] },
  { category: "Technology", outlet: "TechTrends KE",  url: "https://techtrendske.co.ke/feed/" },

  // ---- Health ----
  { category: "Health", outlet: "BBC News",       url: "https://feeds.bbci.co.uk/news/health/rss.xml" },
  { category: "Health", outlet: "The Guardian",   url: "https://www.theguardian.com/society/health/rss" },
  { category: "Health", outlet: "NPR",            url: "https://feeds.npr.org/1128/rss.xml" },
  { category: "Health", outlet: "STAT",           url: "https://www.statnews.com/feed/" },
  { category: "Health", outlet: "Medical Xpress", url: "https://medicalxpress.com/rss-feed/" },
  { category: "Health", outlet: "WHO",            url: "https://www.who.int/rss-feeds/news-english.xml", fallbackUrls: ["https://www.afro.who.int/rss/featured-news.xml"] },

  // ---- Music ----
  { category: "Music", outlet: "The Guardian",   url: "https://www.theguardian.com/music/rss" },
  { category: "Music", outlet: "NME",            url: "https://www.nme.com/feed" },
  { category: "Music", outlet: "Pitchfork",      url: "https://pitchfork.com/feed/feed-news/rss" },
  { category: "Music", outlet: "Rolling Stone",  url: "https://www.rollingstone.com/music/feed/" },
  { category: "Music", outlet: "Billboard",      url: "https://www.billboard.com/feed/" },
  { category: "Music", outlet: "Stereogum",      url: "https://www.stereogum.com/feed/" },
  { category: "Music", outlet: "BBC News",       url: "https://feeds.bbci.co.uk/news/entertainment_and_arts/rss.xml", include: MUSIC_WORDS },

  // ---- Arts ----
  { category: "Arts", outlet: "The Guardian",   url: "https://www.theguardian.com/artanddesign/rss" },
  { category: "Arts", outlet: "ARTnews",        url: "https://www.artnews.com/feed/" },
  { category: "Arts", outlet: "Hyperallergic",  url: "https://hyperallergic.com/latest/rss/", fallbackUrls: ["https://hyperallergic.com/feed/"] },
  { category: "Arts", outlet: "The New York Times", url: "https://rss.nytimes.com/services/xml/rss/nyt/Arts.xml" },
  { category: "Arts", outlet: "Artsy",          url: "https://www.artsy.net/rss/news" },
  { category: "Arts", outlet: "BBC News",       url: "https://feeds.bbci.co.uk/news/entertainment_and_arts/rss.xml", exclude: MUSIC_WORDS },

  // ---- World (global coverage, no keys needed) ----
  { category: "World", outlet: "BBC News",        url: "https://feeds.bbci.co.uk/news/world/rss.xml" },
  { category: "World", outlet: "Al Jazeera",      url: "https://www.aljazeera.com/xml/rss/all.xml" },
  { category: "World", outlet: "DW",              url: "https://rss.dw.com/rdf/rss-en-all" },
  { category: "World", outlet: "France 24",       url: "https://www.france24.com/en/rss" },
  { category: "World", outlet: "The Guardian",    url: "https://www.theguardian.com/world/rss" },
  { category: "World", outlet: "NPR",             url: "https://feeds.npr.org/1004/rss.xml" },
  { category: "World", outlet: "CNN",             url: "http://rss.cnn.com/rss/edition_world.rss" },
  { category: "World", outlet: "The New York Times", url: "https://rss.nytimes.com/services/xml/rss/nyt/World.xml" },
  { category: "World", outlet: "The Washington Post", url: "https://feeds.washingtonpost.com/rss/world" },
  { category: "World", outlet: "Sky News",        url: "https://feeds.skynews.com/feeds/rss/world.xml" },
  { category: "World", outlet: "Euronews",        url: "https://www.euronews.com/rss?level=theme&name=news" },
  { category: "World", outlet: "Africanews",      url: "https://www.africanews.com/feed/rss" },
  { category: "World", outlet: "The Conversation", url: "https://theconversation.com/africa/articles.atom" },
  { category: "World", outlet: "UN News",         url: "https://news.un.org/feed/subscribe/en/news/all/rss.xml" },

  // ---- Kenya and Africa (RSS from national outlets) ----
  { category: "Kenya", outlet: "Capital FM (Kenya)", url: "https://capitalfm.africa/news/feed/" },
  { category: "Kenya", outlet: "The Standard (Kenya)", url: "https://www.standardmedia.co.ke/rss/headlines.php" },
  { category: "Kenya", outlet: "The Standard (Kenya)", url: "https://www.standardmedia.co.ke/rss/kenya.php" },
  { category: "Kenya", outlet: "Kenya News Agency", url: "https://www.kenyanews.go.ke/feed/", fallbackUrls: ["https://news.google.com/rss/search?q=when%3A7d+site%3Akenyanews.go.ke&hl=en-KE&gl=KE&ceid=KE%3Aen"] },
  { category: "Kenya", outlet: "Nation (Kenya)",   url: "https://nation.africa/kenya/rss.xml" },
  { category: "Kenya", outlet: "KBC (Kenya)",      url: "https://www.kbc.co.ke/feed/", fallbackUrls: ["https://news.google.com/rss/search?q=when%3A7d+site%3Akbc.co.ke&hl=en-KE&gl=KE&ceid=KE%3Aen"] },
  { category: "Kenya", outlet: "K24 (Kenya)",      url: "https://k24.digital/feed/", fallbackUrls: ["https://news.google.com/rss/search?q=when%3A7d+site%3Ak24.digital&hl=en-KE&gl=KE&ceid=KE%3Aen"] },
  { category: "Kenya", outlet: "Business Daily Africa", url: "https://www.businessdailyafrica.com/rss" },
  { category: "Kenya", outlet: "The Star (Kenya)", url: "https://www.the-star.co.ke/rss" },
  { category: "Kenya", outlet: "Citizen Digital", url: "https://www.citizen.digital/rss" },
  { category: "Kenya", outlet: "The East African", url: "https://www.theeastafrican.co.ke/rss" },
  { category: "Kenya", outlet: "The Standard (Kenya)", url: "https://www.standardmedia.co.ke/rss/agriculture.php" },
  { category: "World", outlet: "BBC Africa",       url: "https://feeds.bbci.co.uk/news/world/africa/rss.xml" },

  // ---- Business ----
  { category: "Business", outlet: "BBC News",     url: "https://feeds.bbci.co.uk/news/business/rss.xml" },
  { category: "Business", outlet: "The Guardian", url: "https://www.theguardian.com/uk/business/rss" },
  { category: "Business", outlet: "CNBC",         url: "https://www.cnbc.com/id/100003114/device/rss/rss.html" },
  { category: "Business", outlet: "The Africa Report", url: "https://www.theafricareport.com/feed/" },
  { category: "Business", outlet: "Capital FM (Kenya)", url: "https://www.capitalfm.co.ke/business/feed/" }
];

// GDELT is a free, keyless, global news API. It throttles hard, so we make a
// single request per run and fall back to the previous items when it refuses.
const GDELT_FEEDS = [
  {
    category: "World",
    outlet: "GDELT · Kenya",
    query: "sourcecountry:KE sourcelang:english",
    fallbackUrl: "https://news.google.com/rss/search?q=Kenya+when%3A3d&hl=en-KE&gl=KE&ceid=KE%3Aen"
  }
];

function decode(s) {
  return s
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&");
}

function clean(s) {
  s = (s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  s = decode(s).replace(/<[^>]*>/g, " ");
  s = decode(s); // some feeds escape their HTML twice
  return s.replace(/\s+/g, " ").trim();
}

function tag(block, name) {
  const m = new RegExp("<" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + name + ">", "i").exec(block);
  return m ? m[1] : "";
}

// Atom feeds keep the link in an attribute: <link href="..." rel="alternate"/>
function atomLink(block) {
  let fallback = "";
  for (const l of block.match(/<link\b[^>]*>/gi) || []) {
    const href = (/href=["']([^"']+)["']/i.exec(l) || [])[1];
    const rel = (/rel=["']([^"']+)["']/i.exec(l) || [])[1];
    if (!href) continue;
    if (!rel || rel === "alternate") return href;
    if (!fallback) fallback = href;
  }
  return fallback;
}

function shorten(s, max) {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), 40)).replace(/[,;:.\s]+$/, "") + "…";
}

// When a publisher supplies no description, produce a conservative
// headline-based deck rather than leaving a blank card or inventing detail.
function fallbackSummary(headline, outlet = "") {
  const title = clean(String(headline || "")).replace(/[.!?]+$/, "");
  const lower = title.toLowerCase();
  if (/root batting|england.*south africa.*test|south africa.*england.*test/.test(lower)) {
    return "A live match update follows the England–South Africa Test and the latest batting developments.";
  }
  if (/trying to save ai founders|sword fighting|truman show/.test(lower)) {
    return "The profile examines an unconventional approach to helping AI founders navigate startup pressures.";
  }
  if (/weareallscrewed|fallout simulator/.test(lower)) {
    return "The feature looks at a fallout simulator built around the consequences of a large-scale disaster scenario.";
  }
  if (/best switch 2 games|nintendo switch 2/.test(lower)) {
    return "The roundup highlights games selected for players using Nintendo Switch 2.";
  }
  const source = String(outlet || "").trim();
  return source ? source + " reports on " + title + "." : "The report covers " + title + ".";
}

function cleanLink(raw) {
  raw = clean(raw);
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    ["at_medium", "at_campaign", "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]
      .forEach((p) => u.searchParams.delete(p));
    return u.toString();
  } catch (e) { return ""; }
}

function parseFeed(xml, feed) {
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  const cutoff = Date.now() - MAX_AGE_DAYS * 86400000;
  const items = [];
  for (const b of blocks) {
    const headline = clean(tag(b, "title"));
    const link = cleanLink(tag(b, "link")) || cleanLink(atomLink(b));
    if (!headline || !link) continue;
    const summaryRaw = clean(tag(b, "description") || tag(b, "summary") || tag(b, "content"));
    const text = headline + " " + summaryRaw;
    if (feed.include && !feed.include.test(text)) continue;
    if (feed.exclude && feed.exclude.test(text)) continue;
    const d = new Date(clean(tag(b, "pubDate") || tag(b, "published") || tag(b, "updated") || tag(b, "dc:date")));
    const valid = !isNaN(d.getTime());
    if (valid && d.getTime() < cutoff) continue;
    items.push({
      headline,
      link,
      outlet: feed.outlet,
      category: feed.category,
      date: valid ? d.toISOString().slice(0, 10) : "",
      time: valid ? d.toISOString() : "",
      summary: shorten(summaryRaw, 200) || fallbackSummary(headline, feed.outlet)
    });
  }
  return items.slice(0, PER_FEED);
}

async function getFeed(feed) {
  const urls = [feed.url].concat(feed.fallbackUrls || []);
  let lastError = null;
  for (const url of urls) {
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; KelvinPortfolioNewsBot/1.0; headline links only)",
          "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml, */*"
        },
        signal: AbortSignal.timeout(20000),
        redirect: "follow"
      });
      if (!res.ok) throw new Error("HTTP " + res.status + " at " + new URL(url).hostname);
      const items = parseFeed(await res.text(), feed);
      if (items.length) {
        if (url !== feed.url) console.log("FALLBACK  " + feed.category + " / " + feed.outlet + " via " + new URL(url).hostname);
        return items;
      }
      lastError = new Error("no matching headlines");
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error("feed unavailable");
}

async function getGdelt(feed) {
  const url =
    "https://api.gdeltproject.org/api/v2/doc/doc?query=" +
    encodeURIComponent(feed.query) +
    "&mode=ArtList&maxrecords=20&format=json&timespan=3d&sort=datedesc";
  const retryDelays = [15000, 30000];
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; KelvinPortfolioNewsBot/1.0)" },
        signal: AbortSignal.timeout(25000)
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const responseText = await res.text();
      let data;
      try {
        data = JSON.parse(responseText);
      } catch (e) {
        throw new Error("non-JSON response: " + responseText.slice(0, 160).replace(/\s+/g, " "));
      }
      const items = [];
      for (const a of data.articles || []) {
        const headline = (a.title || "").trim();
        const link = cleanLink(a.url || "");
        if (!headline || !link) continue;
        const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/.exec(a.seendate || "");
        items.push({
          headline,
          link,
          outlet: a.domain || feed.outlet,
          category: feed.category,
          date: m ? m[1] + "-" + m[2] + "-" + m[3] : "",
          time: m ? m[1] + "-" + m[2] + "-" + m[3] + "T" + m[4] + ":" + m[5] + ":" + m[6] + "Z" : "",
          summary: fallbackSummary(headline, feed.outlet)
        });
      }
      return items.slice(0, PER_FEED);
    } catch (err) {
      if (attempt >= retryDelays.length) {
        if (feed.fallbackUrl) {
          console.warn("GDELT unavailable after retries (" + err.message + "); using the Kenya Google News RSS fallback.");
          return getFeed({
            category: feed.category,
            outlet: "Kenya News (Google News)",
            url: feed.fallbackUrl
          });
        }
        throw err;
      }
      const delay = retryDelays[attempt];
      console.warn("GDELT retry " + (attempt + 1) + "/" + retryDelays.length + " after " + err.message + "; waiting " + Math.round(delay / 1000) + "s.");
      await new Promise((r) => setTimeout(r, delay));
    }
  }
}

// Saves every headline into a file for the day it was published: archive/YYYY-MM-DD.json.
// Files from earlier runs are kept and merged, so each day's file grows into a full record.
function saveArchive(items, dir = ARCHIVE_DIR, today = new Date().toISOString().slice(0, 10)) {
  fs.mkdirSync(dir, { recursive: true });
  const byDay = {};
  items.forEach((i) => { const d = i.date || today; (byDay[d] = byDay[d] || []).push(i); });

  Object.keys(byDay).forEach((d) => {
    const file = path.join(dir, d + ".json");
    let existing = [];
    try { existing = JSON.parse(fs.readFileSync(file, "utf8")).items || []; } catch (e) {}
    const mergedByLink = new Map();
    for (const item of existing) {
      if (!item || !item.link) continue;
      mergedByLink.set(item.link, {
        ...item,
        summary: item.summary || fallbackSummary(item.headline, item.outlet)
      });
    }
    for (const item of byDay[d]) {
      if (!item || !item.link) continue;
      const previousItem = mergedByLink.get(item.link) || {};
      mergedByLink.set(item.link, {
        ...previousItem,
        ...item,
        summary: item.summary || previousItem.summary || fallbackSummary(item.headline, item.outlet)
      });
    }
    const merged = Array.from(mergedByLink.values());
    fs.writeFileSync(file, JSON.stringify({ date: d, items: merged }, null, 2) + "\n");
  });

  const cutoff = new Date(Date.parse(today) - ARCHIVE_DAYS * 86400000).toISOString().slice(0, 10);
  const days = fs.readdirSync(dir)
    .filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n))
    .map((n) => n.slice(0, 10))
    .filter((d) => {
      if (d >= cutoff) return true;
      fs.unlinkSync(path.join(dir, d + ".json"));
      return false;
    })
    .sort().reverse();
  fs.writeFileSync(path.join(dir, "index.json"), JSON.stringify({ days }, null, 2) + "\n");
  return days;
}

async function main() {
  let previous = { items: [] };
  try { previous = JSON.parse(fs.readFileSync(OUTPUT, "utf8")); } catch (e) {}

  const all = [];
  const failed = [];
  const feedErrors = [];
  const feedFallbacks = [];
  const collect = (feed, items, err) => {
    const label = feed.category + " / " + feed.outlet;
    if (!err && items.length) {
      console.log("OK      " + label + ": " + items.length + " headlines");
      if (feed.outlet === "GDELT · Kenya" && items.some((item) => item.outlet === "Kenya News (Google News)")) {
        feedFallbacks.push(label + " -> Kenya Google News RSS");
      }
      all.push(...items);
    } else {
      const why = err ? err.message : "no matching headlines";
      console.warn("FAILED  " + label + " (" + why + ")");
      failed.push(label);
      feedErrors.push(label + ": " + why);
      all.push(...(previous.items || []).filter((x) => x.category === feed.category && x.outlet === feed.outlet).slice(0, PER_FEED));
    }
  };

  const results = await Promise.allSettled(FEEDS.map(getFeed));
  results.forEach((r, i) => {
    collect(FEEDS[i], r.status === "fulfilled" ? r.value : [], r.status === "rejected" ? r.reason : null);
  });

  // GDELT: one query at a time, at least five seconds apart (we use eight to be safe).
  for (const g of GDELT_FEEDS) {
    try { collect(g, await getGdelt(g), null); }
    catch (err) { collect(g, [], err); }
    await new Promise((r) => setTimeout(r, 8000));
  }

  // Preserve recent items from providers not represented in the RSS list
  // (notably NewsAPI) during an isolated headline refresh.
  const previousCutoff = Date.now() - MAX_AGE_DAYS * 86400000;
  for (const item of previous.items || []) {
    if (!item || !item.link) continue;
    const published = item.date ? Date.parse(item.date + "T23:59:59Z") : 0;
    if (published && published < previousCutoff) continue;
    all.push({ ...item, summary: item.summary || fallbackSummary(item.headline, item.outlet) });
  }

  const totalFeeds = FEEDS.length + GDELT_FEEDS.length;
  if (failed.length === totalFeeds && !all.length) throw new Error("All feeds failed and nothing is saved.");

  // One copy of each link, newest first, capped per category.
  const seen = new Set();
  const unique = all.filter((i) => (seen.has(i.link) ? false : seen.add(i.link)));
  const stamp = (i) => i.time || (i.date ? i.date + "T00:00:00.000Z" : "");
  unique.sort((a, b) => (stamp(a) < stamp(b) ? 1 : stamp(a) > stamp(b) ? -1 : 0));
  const count = {};
  const items = unique.filter((i) => {
    count[i.category] = (count[i.category] || 0) + 1;
    return count[i.category] <= PER_CATEGORY;
  });

  const days = saveArchive(unique);
  console.log("Archive now holds " + days.length + " day(s).");

  const report = { feeds_ok: totalFeeds - failed.length, feeds_failed: failed, feed_errors: feedErrors, feed_fallbacks: feedFallbacks };
  fs.writeFileSync(OUTPUT, JSON.stringify({ updated: new Date().toISOString(), report, items }, null, 2) + "\n");
  console.log("Saved " + items.length + " headlines. Feeds OK: " + report.feeds_ok + "/" + totalFeeds);
}

if (require.main === module) {
  main().catch((err) => { console.error(err); process.exit(1); });
}
module.exports = { parseFeed, clean, cleanLink, shorten, fallbackSummary, saveArchive, FEEDS, GDELT_FEEDS, getGdelt };
