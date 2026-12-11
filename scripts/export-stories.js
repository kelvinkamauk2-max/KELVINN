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

function bodyHtml(text) {
  return String(text || "").split(/\n{2,}/).map(function (p) {
    const part = esc(p).replace(/\n/g, "<br>");
    if (part.indexOf("## ") === 0) return "<h2>" + part.slice(3) + "</h2>";
    return "<p>" + part + "</p>";
  }).join("");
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
  return '<!DOCTYPE html>\n<html lang="en">\n<head>\n' +
    '<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n' +
    '<meta name="theme-color" content="#071A18">\n' +
    "<title>" + esc(o.title) + " | IronTeal</title>\n" +
    '<meta name="description" content="' + esc(o.description) + '">\n' +
    '<link rel="canonical" href="' + o.canonical + '">\n' +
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
  const stories = await api(url, key,
    "stories?select=id,title,dek,body,category,author_id,author_name,published_at,cover_url,sponsored,sponsor_name" +
    "&status=eq.published&order=published_at.desc",
    function (q) { return q.replace(",sponsored,sponsor_name", ""); });
  const profiles = await api(url, key,
    "profiles?select=id,full_name,role,beat,about&role=in.(journalist,editor,admin)",
    function (q) { return q.replace(/,beat(?=[,&])/, ""); });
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
          image: [thumbUrl || s.cover_url].filter(Boolean),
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
        image: thumbUrl || s.cover_url || "",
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
      '<div class="storybody">' + bodyHtml(s.body) + "</div>\n" +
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
  const staticPages = [
    "", "newsroom.html", "published.html", "write.html", "join.html", "policies.html", "masthead.html",
    "advertise.html", "newsletter/"
  ];
  const articlesDir = path.join(ROOT, "articles");
  const articles = fs.existsSync(articlesDir)
    ? fs.readdirSync(articlesDir).filter(function (f) { return /^\d{4}-\d{2}-\d{2}.*\.html$/.test(f); })
    : [];

  const urls = [];
  staticPages.forEach(function (p) {
    urls.push({ loc: SITE + "/" + p, lastmod: today, priority: p === "" ? "1.0" : p === "write.html" ? "0.9" : "0.7" });
  });
  articles.sort().reverse().forEach(function (f) {
    urls.push({
      loc: SITE + "/articles/" + encodeURIComponent(f),
      lastmod: f.slice(0, 10),
      priority: "0.6"
    });
  });
  storyRows.forEach(function (s) {
    urls.push({
      loc: SITE + "/stories/" + s.id + ".html",
      lastmod: dateOnly(s.published_at, today),
      priority: "0.8"
    });
  });
  contribRows.forEach(function (p) {
    urls.push({ loc: SITE + "/contributors/" + p.id + ".html", lastmod: today, priority: "0.5" });
  });

  const sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map(function (u) {
      return "  <url><loc>" + esc(u.loc) + "</loc>" +
        (u.lastmod ? "<lastmod>" + u.lastmod + "</lastmod>" : "") +
        "<priority>" + u.priority + "</priority></url>";
    }).join("\n") +
    "\n</urlset>\n";
  fs.writeFileSync(path.join(ROOT, "sitemap.xml"), sitemap);

  const feedItems = storyRows.slice(0, 30).map(function (s) {
    const author = people[s.author_id];
    const authorName = s.author_name || (author && author.full_name) || "IronTeal";
    const link = SITE + "/stories/" + s.id + ".html";
    const desc = s.dek || String(s.body || "").slice(0, 280);
    return "  <item>\n" +
      "    <title>" + esc(s.title) + "</title>\n" +
      "    <link>" + esc(link) + "</link>\n" +
      '    <guid isPermaLink="true">' + esc(link) + "</guid>\n" +
      "    <pubDate>" + (s.published_at ? new Date(s.published_at).toUTCString() : new Date().toUTCString()) + "</pubDate>\n" +
      "    <category>" + esc(s.category) + "</category>\n" +
      (s.sponsored ? "    <category>Sponsored</category>\n" : "") +
      "    <dc:creator>" + esc(authorName) + "</dc:creator>\n" +
      "    <description>" + esc(desc) + "</description>\n" +
      "  </item>";
  }).join("\n");

  const feed = '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">\n' +
    "<channel>\n" +
    "  <title>IronTeal — Published stories</title>\n" +
    "  <link>" + SITE + "/published.html</link>\n" +
    "  <description>Reporting published by the IronTeal newsroom — reviewed, edited and written by approved contributors.</description>\n" +
    "  <language>en</language>\n" +
    "  <lastBuildDate>" + new Date().toUTCString() + "</lastBuildDate>\n" +
    '  <atom:link href="' + SITE + '/feed.xml" rel="self" type="application/rss+xml"/>\n' +
    (feedItems ? feedItems + "\n" : "") +
    "</channel>\n</rss>\n";
  fs.writeFileSync(path.join(ROOT, "feed.xml"), feed);

  console.log("Exported " + storyRows.length + " stories, " + contribRows.length +
    " contributor pages, " + urls.length + " sitemap urls, " + storyRows.slice(0, 30).length + " feed items.");
}

main().catch(function (err) {
  console.error(err.message || err);
  process.exit(1);
});
