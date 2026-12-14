#!/usr/bin/env node
// Rebuild stories/*.html, contributors/*.html and sitemap.xml from the
// published stories in Supabase. Runs in the daily GitHub Action (and by hand:
// `node scripts/export-stories.js`). Uses only the public anon key.

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const SITE = "https://kelvinkamauk2-max.github.io/KELVINN";
const MONTHS = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

function readConfig() {
  const txt = fs.readFileSync(path.join(ROOT, "supabase-config.js"), "utf8");
  const url = (txt.match(/SUPABASE_URL\s*=\s*"([^"]+)"/) || [])[1];
  const key = (txt.match(/SUPABASE_ANON_KEY\s*=\s*"([^"]+)"/) || [])[1];
  if (!url || !key) throw new Error("supabase-config.js is missing the project URL or anon key");
  return { url, key };
}

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function dateLabel(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.getUTCDate() + " " + MONTHS[d.getUTCMonth()] + " " + d.getUTCFullYear();
}

function dateOnly(iso, fallback) {
  const d = iso ? new Date(iso) : null;
  if (!d || isNaN(d.getTime())) return fallback;
  return d.toISOString().slice(0, 10);
}

function sponsorLabel(s) {
  if (!s.sponsored) return "";
  return '<p class="sponsor-label">Sponsored' + (s.sponsor_name ? " · " + esc(s.sponsor_name) : "") + "</p>\n";
}

function kindLabel(k) {
  return k === "update" ? "Update" : k === "clarification" ? "Clarification" : "Correction";
}

function updatesHtml(ups) {
  if (!ups.length) return "";
  return '<div class="corrections"><h2>Corrections and updates</h2>' +
    ups.map(function (u) {
      return "<p><strong>" + kindLabel(u.kind) + " · " + dateLabel(u.created_at) + "</strong> — " + esc(u.note) + "</p>";
    }).join("") + "</div>\n";
}

function jsonLd(obj) {
  return '<script type="application/ld+json">' +
    JSON.stringify(obj).replace(/</g, "\\u003c") + "</script>";
}

function head(o) {
  const image = o.image || (SITE + "/og/newsroom-card.png");
  return '<!DOCTYPE html>\n<html lang="en" class="it-pending">\n<head>\n' +
    '<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n' +
    '<meta name="theme-color" content="#071A18">\n' +
    "<title>" + esc(o.title) + " | IronTeal</title>\n" +
    '<meta name="description" content="' + esc(o.description) + '">\n' +
    '<link rel="canonical" href="' + o.canonical + '">\n' +
    '<link rel="alternate" type="application/rss+xml" title="IronTeal published stories" href="' + SITE + '/feed.xml">\n' +
    '<meta property="og:site_name" content="IronTeal">\n' +
    '<meta property="og:type" content="' + (o.ogType || "website") + '">\n' +
    '<meta property="og:url" content="' + o.canonical + '">\n' +
    '<meta property="og:title" content="' + esc(o.title) + '">\n' +
    '<meta property="og:description" content="' + esc(o.description) + '">\n' +
    '<meta property="og:image" content="' + esc(image) + '">\n' +
    '<meta name="twitter:card" content="summary_large_image">\n' +
    '<link rel="icon" href="../logo.svg" type="image/svg+xml">\n' +
    '<link rel="preconnect" href="https://fonts.googleapis.com">\n' +
    '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n' +
    '<link href="https://fonts.googleapis.com/css2?family=Public+Sans:wght@400;500;700;800&family=Source+Serif+4:wght@400;600;700&display=swap" rel="stylesheet">\n' +
    '<link rel="stylesheet" href="../style.css">\n' +
    '<script src="../supabase-config.js"></script>\n' +
    '<script src="../gate.js"></script>\n' +
    (o.ld ? jsonLd(o.ld) : "") +
    "\n</head>\n<body>\n";
}

const BAR =
  '<div class="wrap"><div class="bar">' +
  '<span class="barbrand"><img class="logo-sm" src="../logo.svg" alt=""> IronTeal · Newsroom</span>' +
  '<nav aria-label="Newsroom"><a href="../newsroom.html">← Newsroom</a>' +
  '<a href="../published.html">Published</a><a href="../write.html">Write for us</a></nav>' +
  "</div></div>\n";

const FOOTER =
  '<footer class="site-footer"><div class="wrap">© 2026 IronTeal · ' +
  '<a href="../published.html">Published</a> · <a href="../masthead.html">Masthead</a> · <a href="../policies.html">Policies</a></div></footer>\n';

async function api(base, key, pathAndQuery, transform) {
  const headers = { apikey: key, Authorization: "Bearer " + key };
  let r = await fetch(base + "/rest/v1/" + pathAndQuery, { headers });
  if (!r.ok && transform) {
    r = await fetch(base + "/rest/v1/" + transform(pathAndQuery), { headers });
  }
  if (!r.ok) throw new Error("Supabase " + r.status + " for " + pathAndQuery + ": " + (await r.text()).slice(0, 300));
  return r.json();
}

async function main() {
  const { url, key } = readConfig();
  let stories;
  try {
    stories = await api(url, key,
      "published_briefs?select=id,title,dek,category,author_id,author_name,published_at,cover_url,sponsored,sponsor_name" +
      "&order=published_at.desc");
  } catch (err) {
    // Before migration 11 runs the view does not exist; never fetch body text.
    stories = await api(url, key,
      "stories?select=id,title,dek,category,author_id,author_name,published_at,cover_url,sponsored,sponsor_name" +
      "&status=eq.published&order=published_at.desc",
      function (q) { return q.replace(",sponsored,sponsor_name", ""); });
  }
  let profiles = [];
  try {
    profiles = await api(url, key, "public_contributors?select=id,full_name,role,beat,about");
  } catch (err) {
    profiles = [];
  }
  let updates = [];
  try {
    updates = await api(url, key, "story_updates?select=story_id,kind,note,created_at&order=created_at.asc");
  } catch (err) {
    updates = [];
  }
  const updatesBy = {};
  updates.forEach(function (u) {
    (updatesBy[u.story_id] = updatesBy[u.story_id] || []).push(u);
  });
  const people = {};
  profiles.forEach(function (p) { people[p.id] = p; });

  const storiesDir = path.join(ROOT, "stories");
  const contributorsDir = path.join(ROOT, "contributors");
  fs.mkdirSync(storiesDir, { recursive: true });
  fs.mkdirSync(contributorsDir, { recursive: true });

  const keep = new Set();
  const storyRows = [];

  for (const s of stories) {
    const file = s.id + ".html";
    keep.add(file);
    storyRows.push(s);
    const canonical = SITE + "/stories/" + file;
    const person = people[s.author_id];
    const authorName = s.author_name || (person && person.full_name) || "IronTeal";
    const description = s.dek || s.title;
    const thumb = path.join(ROOT, "thumbs", s.id + ".png");
    const thumbUrl = fs.existsSync(thumb) ? SITE + "/thumbs/" + s.id + ".png" : "";
    const ups = updatesBy[s.id] || [];
    const ld = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "NewsArticle",
          headline: s.title,
          description: description,
          image: [(s.cover_url || thumbUrl)].filter(Boolean),
          datePublished: s.published_at || undefined,
          dateModified: (ups.length ? ups[ups.length - 1].created_at : s.published_at) || undefined,
          articleSection: s.category,
          inLanguage: "en",
          author: { "@type": "Person", name: authorName,
            url: SITE + "/contributors/" + s.author_id + ".html" },
          publisher: { "@type": "Organization", name: "IronTeal",
            url: SITE + "/newsroom.html",
            logo: { "@type": "ImageObject", url: SITE + "/og/logo-512.png", width: 512, height: 512 } },
          mainEntityOfPage: { "@type": "WebPage", "@id": canonical }
        },
        {
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Newsroom", item: SITE + "/newsroom.html" },
            { "@type": "ListItem", position: 2, name: "Published", item: SITE + "/published.html" },
            { "@type": "ListItem", position: 3, name: s.title, item: canonical }
          ]
        }
      ]
    };
    const page =
      head({
        title: s.title,
        description: description,
        canonical: canonical,
        image: s.cover_url || thumbUrl || "",
        ogType: "article",
        ld: ld
      }) +
      BAR +
      '<main><article class="wrap article">\n' +
      (s.cover_url ? '<img class="hero" src="' + esc(s.cover_url) + '" alt="">\n' : "") +
      sponsorLabel(s) +
      '<p class="kicker">' + esc(s.category) + "</p>\n" +
      "<h1>" + esc(s.title) + "</h1>\n" +
      (s.dek ? '<p class="dek">' + esc(s.dek) + "</p>\n" : "") +
      '<p class="byline">By <a href="../contributor.html?id=' + s.author_id + '">' + esc(authorName) +
      "</a> · " + dateLabel(s.published_at) + "</p>\n" +
      '<div class="paywall"><p>IronTeal is free — create an account to read this story.</p>' +
      '<p><a class="btn" href="../story.html?id=' + encodeURIComponent(s.id) + '">Read the full story</a></p></div>\n' +
      updatesHtml(ups) +
      '<p class="muted" style="margin-top:2rem"><a href="../published.html">← More published stories</a></p>\n' +
      "</article></main>\n" + FOOTER + "</body>\n</html>\n";
    fs.writeFileSync(path.join(storiesDir, file), page);
  }

  for (const f of fs.readdirSync(storiesDir)) {
    if (f.endsWith(".html") && !keep.has(f)) fs.unlinkSync(path.join(storiesDir, f));
  }

  const contributors = profiles.filter(function (p) {
    return ["journalist", "editor", "admin"].indexOf(p.role) >= 0;
  });
  const contribKeep = new Set();
  const contribRows = [];

  for (const p of contributors) {
    const mine = stories.filter(function (s) { return s.author_id === p.id; });
    if (!mine.length) continue;
    const file = p.id + ".html";
    contribKeep.add(file);
    contribRows.push(p);
    const name = p.full_name || "IronTeal contributor";
    const initials = name.split(/\s+/).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join("");
    const role = p.role === "journalist" ? "Journalist" : "Editorial board";
    const roleLine = role + (p.beat ? " · " + p.beat + " beat" : "") + " · IronTeal";
    const canonical = SITE + "/contributors/" + file;
    const page =
      head({
        title: name,
        description: (p.about ? p.about + " " : "") + "Contributor at IronTeal with " + mine.length +
          " published " + (mine.length === 1 ? "story" : "stories") + ".",
        canonical: canonical,
        ogType: "profile",
        ld: {
          "@context": "https://schema.org",
          "@type": "Person",
          name: name,
          jobTitle: role,
          description: p.about || undefined,
          worksFor: { "@type": "Organization", name: "IronTeal" },
          url: canonical
        }
      }) +
      BAR +
      '<main><section><div class="wrap">\n' +
      '<div class="profile-head">' +
      '<div class="avatar" aria-hidden="true">' + esc(initials || "IT") + "</div>" +
      "<div><h1>" + esc(name) + '</h1><p class="muted">' + esc(roleLine) + "</p>" +
      (p.role === "journalist" ? '<p><span class="badge">Accredited press</span></p>' : "") +
      (p.about ? "<p>" + esc(p.about) + "</p>" : "") +
      "</div></div>\n" +
      "<h2>Their reporting</h2>\n" +
      '<div class="grid3">' +
      mine.map(function (s) {
        return '<div class="storycard">' +
          (s.cover_url ? '<img class="thumb" src="' + esc(s.cover_url) + '" alt="">' : "") +
          sponsorLabel(s) +
          '<p class="kicker">' + esc(s.category) + "</p>" +
          '<h3><a href="../stories/' + s.id + '.html">' + esc(s.title) + "</a></h3>" +
          (s.dek ? '<p class="muted">' + esc(s.dek) + "</p>" : "") +
          '<p class="muted">' + dateLabel(s.published_at) + "</p></div>";
      }).join("") +
      "</div>\n" +
      '<p class="btns" style="margin-top:2rem"><a class="btn" href="../write.html">Write for IronTeal</a></p>\n' +
      "</div></section></main>\n" + FOOTER + "</body>\n</html>\n";
    fs.writeFileSync(path.join(contributorsDir, file), page);
  }

  for (const f of fs.readdirSync(contributorsDir)) {
    if (f.endsWith(".html") && !contribKeep.has(f)) fs.unlinkSync(path.join(contributorsDir, f));
  }

  const today = new Date().toISOString().slice(0, 10);
  const staticPages = ["home.html", "published.html", "newsletter.html", "policies.html",
    "help.html", "advertise.html", "masthead.html"];

  const urls = [];
  staticPages.forEach(function (p) {
    urls.push({ loc: SITE + "/" + p, lastmod: today,
      priority: p === "home.html" ? "1.0" : /^(published|masthead)/.test(p) ? "0.3" : "0.4" });
  });
  storyRows.forEach(function (s) {
    urls.push({
      loc: SITE + "/stories/" + s.id + ".html",
      lastmod: (s.published_at || today).slice(0, 10),
      priority: "0.8"
    });
  });
  contribRows.forEach(function (p) {
    urls.push({ loc: SITE + "/contributors/" + p.id + ".html", lastmod: today, priority: "0.5" });
  });

  // build-newsletter.py appends digest URLs after this script runs; keep them
  // so a two-hourly refresh does not churn the sitemap back to story-only.
  let existingSitemap = "";
  try { existingSitemap = fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8"); } catch (e) {}
  const seenLoc = new Set(urls.map(function (u) { return u.loc; }));
  const newsletterUrls = [];
  for (const m of existingSitemap.matchAll(/<url><loc>([^<]*\/newsletter\/[^<]*)<\/loc><\/url>/g)) {
    if (!seenLoc.has(m[1])) { seenLoc.add(m[1]); newsletterUrls.push(m[1]); }
  }

  const sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map(function (u) {
      return "  <url><loc>" + esc(u.loc) + "</loc>" +
        (u.lastmod ? "<lastmod>" + u.lastmod + "</lastmod>" : "") +
        "<priority>" + u.priority + "</priority></url>";
    }).join("\n") +
    newsletterUrls.map(function (loc) { return "\n  <url><loc>" + esc(loc) + "</loc></url>"; }).join("") +
    "\n</urlset>\n";
  fs.writeFileSync(path.join(ROOT, "sitemap.xml"), sitemap);

  const rssItem = function (s) {
    const link = SITE + "/stories/" + s.id + ".html";
    const pub = s.published_at && !isNaN(new Date(s.published_at))
      ? new Date(s.published_at).toUTCString() : new Date().toUTCString();
    return "    <item>\n" +
      "      <title>" + esc(s.title) + "</title>\n" +
      "      <link>" + link + "</link>\n" +
      "      <guid isPermaLink=\"true\">" + link + "</guid>\n" +
      "      <pubDate>" + pub + "</pubDate>\n" +
      "      <category>" + esc(s.category) + "</category>\n" +
      "      <description>" + esc(s.dek || s.title) + "</description>\n" +
      "    </item>\n";
  };
  const newest = storyRows.map(function (s) { return s.published_at; })
    .filter(Boolean).sort().pop();
  const buildDate = newest && !isNaN(new Date(newest))
    ? new Date(newest).toUTCString() : "Thu, 01 Jan 2026 00:00:00 GMT";
  const feed = '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<rss version="2.0"><channel>\n' +
    "  <title>IronTeal</title>\n" +
    "  <link>" + SITE + "/published.html</link>\n" +
    "  <description>Independent journalism from IronTeal.</description>\n" +
    "  <language>en</language>\n" +
    "  <lastBuildDate>" + buildDate + "</lastBuildDate>\n" +
    storyRows.map(rssItem).join("") +
    "</channel></rss>\n";
  fs.writeFileSync(path.join(ROOT, "feed.xml"), feed);

  console.log("Exported " + storyRows.length + " stories, " + contribRows.length +
    " contributor pages, " + urls.length + " sitemap urls.");
}

main().catch(function (err) {
  console.error(err.message || err);
  process.exit(1);
});
