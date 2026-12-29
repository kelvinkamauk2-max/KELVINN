#!/usr/bin/env node
// Rebuild stories/*.html, contributors/*.html, sitemap.xml and feed.xml from
// public metadata and the reviewed public-story RPC. Never read stories.body,
// use the service key, or export an unreviewed working copy.

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const SITE = (process.env.SITE_BASE_URL || "https://ironteal.pages.dev").replace(/\/+$/, "");
const MONTHS = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

function readConfig() {
  const txt = fs.readFileSync(path.join(ROOT, "supabase-config.js"), "utf8");
  const configuredUrl = (txt.match(/SUPABASE_URL\s*=\s*"([^"]+)"/) || [])[1];
  const configuredAnon = (txt.match(/SUPABASE_ANON_KEY\s*=\s*"([^"]+)"/) || [])[1];
  const url = process.env.SUPABASE_EXPORT_URL || configuredUrl;
  const anon = process.env.SUPABASE_EXPORT_ANON_KEY || configuredAnon;
  if (!url || !anon) throw new Error("supabase-config.js or export environment is missing the project URL or anon key");
  if (process.env.SUPABASE_SERVICE_KEY) {
    console.warn("Ignoring SUPABASE_SERVICE_KEY: public exports use only the anon key and reviewed public-story RPC.");
  }
  return { url, key: anon };
}

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function metaDescription(value, fallback) {
  const text = String(value || fallback || "").replace(/\s+/g, " ").trim();
  if (text.length <= 160) return text;
  const clipped = text.slice(0, 157);
  const boundary = clipped.lastIndexOf(" ");
  const safe = boundary >= 120 ? clipped.slice(0, boundary) : clipped;
  return safe.replace(/[.,;:!?-]+$/, "") + "…";
}

function absMedia(u) {
  if (!u) return "";
  if (/^https?:\/\//i.test(u)) return u;
  return SITE + "/" + String(u).replace(/^\/+/, "");
}

function dateLabel(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.getUTCDate() + " " + MONTHS[d.getUTCMonth()] + " " + d.getUTCFullYear();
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

function bodyHtml(text) {
  const parts = String(text || "").trim().split(/\n{2,}/).filter(function (p) { return p.trim(); });
  if (!parts.length) return "";
  return parts.map(function (p) {
    const clean = p.trim();
    if (clean.indexOf("## ") === 0) return "<h2>" + esc(clean.slice(3)) + "</h2>";
    return "<p>" + esc(clean).replace(/\n/g, "<br>") + "</p>";
  }).join("\n");
}

function readMinutes(text) {
  const words = String(text || "").trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 220));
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
    '<meta name="robots" content="index,follow,max-image-preview:large">\n' +
    '<link rel="canonical" href="' + o.canonical + '">\n' +
    '<link rel="alternate" type="application/rss+xml" title="IronTeal published stories" href="' + SITE + '/feed.xml">\n' +
    '<meta property="og:site_name" content="IronTeal">\n' +
    '<meta property="og:type" content="' + (o.ogType || "website") + '">\n' +
    '<meta property="og:url" content="' + o.canonical + '">\n' +
    '<meta property="og:title" content="' + esc(o.title) + '">\n' +
    '<meta property="og:description" content="' + esc(o.description) + '">\n' +
    '<meta property="og:image" content="' + esc(image) + '">\n' +
    '<meta property="og:image:alt" content="' + esc(o.imageAlt || o.title) + '">\n' +
    (o.ogType === "article" ? [
      o.publishedAt ? '<meta property="article:published_time" content="' + esc(o.publishedAt) + '">' : "",
      o.modifiedAt ? '<meta property="article:modified_time" content="' + esc(o.modifiedAt) + '">' : "",
      o.section ? '<meta property="article:section" content="' + esc(o.section) + '">' : "",
      o.author ? '<meta property="article:author" content="' + esc(o.author) + '">' : ""
    ].filter(Boolean).join("\n") + "\n" : "") +
    '<meta name="twitter:card" content="summary_large_image">\n' +
    '<meta name="twitter:title" content="' + esc(o.title) + '">\n' +
    '<meta name="twitter:description" content="' + esc(o.description) + '">\n' +
    '<meta name="twitter:image" content="' + esc(image) + '">\n' +
    '<meta name="twitter:image:alt" content="' + esc(o.imageAlt || o.title) + '">\n' +
    '<link rel="icon" href="../logo.svg" type="image/svg+xml">\n' +
    '<link rel="preconnect" href="https://fonts.googleapis.com">\n' +
    '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n' +
    '<link href="https://fonts.googleapis.com/css2?family=Public+Sans:wght@400;500;700;800&family=Source+Serif+4:wght@400;600;700&display=swap" rel="stylesheet">\n' +
    '<link rel="stylesheet" href="../style.css">\n' +
    '<script src="../theme.js"></script>\n' +
    (o.ld ? jsonLd(o.ld) : "") +
    "\n</head>\n<body>\n";
}

const BAR =
  '<header><div class="wrap"><div class="bar">' +
  '<span class="barbrand"><img class="logo-sm" src="../logo.svg" alt=""> IronTeal</span>' +
  '<nav aria-label="Site"><a href="../">Home</a><a href="../newsroom">Newsroom</a>' +
  ' <a href="../published">Published</a><a href="../community">Community</a><a href="../saved">Saved</a><a href="../notifications">Notifications</a><a href="../write">Write for us</a>' +
  '<a href="../advertise">Advertise</a></nav>' +
  "</div></div></header>\n";

const FOOTER =
  '<footer class="site-footer"><div class="wrap foot">' +
  '<div><strong>IronTeal</strong><p>Independent journalism and media services, worldwide. © 2026 IronTeal.</p></div>' +
  '<div><strong>Read</strong><p><a href="../">Home</a> · <a href="../published">Published stories</a> · ' +
  '<a href="../newsroom">Newsroom</a> · <a href="../newsletter">Newsletter</a></p></div>' +
  '<div><strong>Work with us</strong><p><a href="../write">Write for us</a> · <a href="../advertise">Advertise</a> · ' +
  '<a href="../work.html">Portfolio</a></p></div>' +
  '<div><strong>About</strong><p><a href="../masthead.html">Masthead</a> · <a href="../policies.html">Policies</a> · ' +
  '<a href="../help.html">Help</a></p></div>' +
  "</div></footer>\n";

const SCRIPTS =
  '<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>\n' +
  '<script src="../supabase-config.js"></script>\n' +
  '<script src="../saved.js"></script>\n' +
  '<script src="../comments.js"></script>\n' +
  '<script src="../ads.js" defer></script>\n' +
  '<script src="../subscribe.js" defer></script>\n' +
  '<script src="../consent.js" defer></script>\n' +
  '<script src="../analytics.js" defer></script>\n';

function readerInviteHtml(storyId) {
  const next = encodeURIComponent("/stories/" + storyId);
  return '<section class="reader-invite" data-reader-invite aria-labelledby="reader-invite-title">' +
    '<div class="reader-invite-copy">' +
    '<p class="reader-invite-eyebrow">Stay connected</p>' +
    '<h2 id="reader-invite-title">Enjoying IronTeal?</h2>' +
    '<p>Create a free reader account to save stories, follow your favourite beats and join the community. Every article remains free to read.</p>' +
    '<p class="reader-invite-actions">' +
    '<a class="reader-invite-join" href="../members.html?next=' + next + '">Join IronTeal free</a>' +
    '<a class="reader-invite-login" href="../login.html?next=' + next + '">Already a member? Log in</a>' +
    '</p></div>' +
    '<button class="reader-invite-dismiss" type="button" data-reader-invite-dismiss aria-label="Dismiss account invitation">Maybe later</button>' +
    '</section>' +
    '<script>(function(){var box=document.querySelector("[data-reader-invite]");if(!box)return;' +
    'var key="ironteal-reader-invite-dismissed";try{if(sessionStorage.getItem(key)==="1"){box.hidden=true;return;}}catch(e){}' +
    'var button=box.querySelector("[data-reader-invite-dismiss]");if(button)button.addEventListener("click",function(){box.hidden=true;try{sessionStorage.setItem(key,"1");}catch(e){}});})();</script>\n';
}
function commentInitScript(storyId) {
  return '<script>\n(function(){' +
    'if(!window.supabase||!window.SUPABASE_URL||!window.SUPABASE_ANON_KEY||!window.IronTealComments)return;' +
    'var sb=window.supabase.createClient(window.SUPABASE_URL,window.SUPABASE_ANON_KEY);' +
    'window.IronTealComments.init(sb,' + JSON.stringify(storyId) + ');' +
    '})();\n</script>\n';
}

const COPY_SCRIPT =
  '<script>\n(function(){var b=document.getElementById("copy-link");if(!b)return;' +
  'b.addEventListener("click",function(){var t=location.href;function done(){b.textContent="Link copied";' +
  'setTimeout(function(){b.textContent="Copy link";},2000);}function fb(){var x=document.createElement("textarea");' +
  'x.value=t;x.style.position="absolute";x.style.left="-9999px";document.body.appendChild(x);x.select();' +
  'try{document.execCommand("copy");done();}catch(e){window.prompt("Copy this link:",t);}x.remove();}' +
  'if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(t).then(done,fb);}else{fb();}});})();\n</script>\n';

function loadCovers() {
  try {
    const c = JSON.parse(fs.readFileSync(path.join(ROOT, "covers.json"), "utf8"));
    return Object.keys(c).map(function (k) { return c[k]; });
  } catch (e) {
    return [];
  }
}

function coverEntry(coverUrl, covers) {
  if (!coverUrl) return null;
  return covers.find(function (c) {
    if (!c || !c.url) return false;
    if (c.url === coverUrl) return true;
    const base = c.url.split("?")[0].split("/").pop();
    if (base && coverUrl.split("?")[0].endsWith(base)) return true;
    if (c.file && coverUrl.endsWith(c.file.replace(/^covers\//, ""))) return true;
    return false;
  }) || null;
}

function coverAlt(coverUrl, covers, fallback) {
  const hit = coverEntry(coverUrl, covers);
  const alt = hit && String(hit.alt || "").replace(/\s+/g, " ").trim();
  return alt || fallback || "IronTeal news photograph";
}

function coverCredit(coverUrl, covers) {
  const hit = coverEntry(coverUrl, covers);
  if (!hit) return "";
  const who = hit.creator || hit.provider || "";
  const lic = hit.license || "";
  if (!who && !lic) return "";
  const via = hit.provider && hit.provider !== who ? " via " + hit.provider : "";
  return '<p class="credit">Photo: ' + esc(who) + (lic ? " / " + esc(lic) : "") + esc(via) + "</p>\n";
}

function storyCard(s) {
  const thumbRel = "../thumbs/" + s.id + ".png";
  const hasThumb = fs.existsSync(path.join(ROOT, "thumbs", s.id + ".png"));
  const cover = s.cover_url ? absMedia(s.cover_url) : "";
  const src = cover || (hasThumb ? thumbRel : "");
  let img = "";
  if (src) {
    let onerr = "";
    if (cover && hasThumb) onerr = ' onerror="if(this.getAttribute(\'src\')!==\'' + thumbRel + '\'){this.src=\'' + thumbRel + '\'}else{this.remove()}"';
    else if (cover) onerr = ' onerror="this.remove()"';
    img = '<img class="thumb" loading="lazy" src="' + esc(src) + '" alt=""' + onerr + ">";
  }
  return '<div class="storycard">' + img + sponsorLabel(s) +
    '<p class="kicker">' + esc(s.category) + "</p>" +
    '<h3><a href="../stories/' + s.id + '">' + esc(s.title) + "</a></h3>" +
    (s.dek ? '<p class="muted">' + esc(s.dek) + "</p>" : "") +
    '<p class="muted">' + dateLabel(s.published_at) + "</p></div>";
}

async function api(base, key, pathAndQuery, transform) {
  const headers = { apikey: key };
  // New Supabase secret keys are API keys, not JWTs; never send them as Bearer tokens.
  if (!key.startsWith("sb_secret_")) headers.Authorization = "Bearer " + key;
  let r = await fetch(base + "/rest/v1/" + pathAndQuery, { headers });
  if (!r.ok && transform) {
    r = await fetch(base + "/rest/v1/" + transform(pathAndQuery), { headers });
  }
  if (!r.ok) throw new Error("Supabase " + r.status + " for " + pathAndQuery + ": " + (await r.text()).slice(0, 300));
  return r.json();
}

async function rpc(url, key, functionName, args) {
  const headers = { apikey: key, "Content-Type": "application/json" };
  if (!key.startsWith("sb_secret_")) headers.Authorization = "Bearer " + key;
  const response = await fetch(url + "/rest/v1/rpc/" + functionName, {
    method: "POST",
    headers,
    body: JSON.stringify(args)
  });
  if (!response.ok) {
    throw new Error("Supabase " + response.status + " for reviewed RPC " + functionName + ": " +
      (await response.text()).slice(0, 300));
  }
  return response.json();
}

function sourceUrls(text) {
  return Array.from(new Set(
    String(text || "").match(/https?:\/\/[^\s<>"')\]]+/gi) || []
  ));
}

async function fetchStories(url, key) {
  const briefCols = "id,title,dek,category,author_id,author_name,published_at,cover_url,sponsored,sponsor_name";
  let rows;
  try {
    rows = await api(url, key,
      "published_briefs?select=" + briefCols + "&order=published_at.desc",
      function (q) { return q.replace(",sponsored,sponsor_name", ""); });
  } catch (viewError) {
    rows = await api(url, key,
      "stories?select=" + briefCols + "&status=eq.published&order=published_at.desc",
      function (q) { return q.replace(",sponsored,sponsor_name", ""); });
  }

  const safeRows = [];
  for (const metadata of rows) {
    const results = await Promise.all([
      rpc(url, key, "get_public_story_content", { p_story_id: metadata.id }),
      rpc(url, key, "get_public_story_image_credits", { p_story_id: metadata.id })
    ]);
    const publicRows = results[0];
    const creditRows = results[1];
    const approved = Array.isArray(publicRows) && publicRows.length ? publicRows[0] : null;
    const body = approved && typeof approved.body === "string" ? approved.body : "";
    const publicText = [approved && approved.title || metadata.title,
      approved && approved.dek || metadata.dek, body].filter(Boolean).join("\n");
    const leakedUrls = sourceUrls(publicText);
    if (leakedUrls.length) {
      throw new Error("Refusing to export story " + metadata.id +
        ": reviewed public content still contains " + leakedUrls.length + " URL(s). Source URLs must remain private.");
    }
    const publicImageCredits = Array.isArray(creditRows)
      ? creditRows.map(function (row) { return String(row.credit_text || "").trim(); }).filter(Boolean)
      : [];
    safeRows.push(Object.assign({}, metadata, approved || {}, {
      body: body,
      publicImageCredits: publicImageCredits,
      sourcePrivacyReviewed: !!approved
    }));
  }
  console.log("Loaded " + safeRows.length + " published stories; " +
    safeRows.filter(function (story) { return story.sourcePrivacyReviewed; }).length +
    " have approved reader-safe bodies. Unreviewed stories will receive a safe holding page.");
  return safeRows;
}

async function main() {
  const { url, key } = readConfig();
  const stories = await fetchStories(url, key);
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
  const covers = loadCovers();

  const contributors = profiles.filter(function (p) {
    return ["journalist", "editor", "admin"].indexOf(p.role) >= 0 &&
      stories.some(function (s) { return s.author_id === p.id; });
  });
  const contribIds = new Set(contributors.map(function (p) { return p.id; }));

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
    const canonical = SITE + "/stories/" + s.id;
    const person = people[s.author_id];
    const authorName = s.author_name || (person && person.full_name) || "IronTeal";
    const authorHref = contribIds.has(s.author_id)
      ? "../contributors/" + s.author_id
      : "../contributor.html?id=" + encodeURIComponent(s.author_id || "");
    const description = metaDescription(s.dek, s.title);
    const thumbRel = "../thumbs/" + s.id + ".png";
    const hasThumb = fs.existsSync(path.join(ROOT, "thumbs", s.id + ".png"));
    if (!s.cover_url) {
      const known = covers.find(function (c) { return c && c.file === "covers/story-" + s.id + ".jpg"; });
      if (known) s.cover_url = SITE + "/" + known.file;
    }
    const coverSrc = s.cover_url ? absMedia(s.cover_url) : "";
    const heroSrc = coverSrc || (hasThumb ? thumbRel : "");
    const thumbAbs = hasThumb ? SITE + "/thumbs/" + s.id + ".png" : "";
    const shareImage = coverSrc || thumbAbs || (SITE + "/og/newsroom-card.png");
    const ups = updatesBy[s.id] || [];
    const fullHtml = bodyHtml(s.body);

    const ld = {
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "NewsArticle",
          headline: s.title,
          description: description,
          image: [shareImage].filter(Boolean),
          datePublished: s.published_at || undefined,
          dateModified: (ups.length ? ups[ups.length - 1].created_at : s.published_at) || undefined,
          articleSection: s.category,
          inLanguage: "en",
          author: { "@type": "Person", name: authorName,
            url: contribIds.has(s.author_id)
              ? SITE + "/contributors/" + s.author_id
              : SITE + "/contributor.html?id=" + encodeURIComponent(s.author_id || "") },
          publisher: { "@type": "Organization", name: "IronTeal",
            url: SITE + "/newsroom",
            logo: { "@type": "ImageObject", url: SITE + "/og/logo-512.png", width: 512, height: 512 } },
          mainEntityOfPage: { "@type": "WebPage", "@id": canonical }
        },
        {
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Newsroom", item: SITE + "/newsroom" },
            { "@type": "ListItem", position: 2, name: "Published", item: SITE + "/published" },
            { "@type": "ListItem", position: 3, name: s.title, item: canonical }
          ]
        }
      ]
    };

    const shareText = encodeURIComponent(s.title + " — IronTeal");
    const shareUrl = encodeURIComponent(canonical);
    const shareRow =
      '<p class="share-row"><strong>Share:</strong> ' +
      '<a href="https://twitter.com/intent/tweet?text=' + shareText + "&url=" + shareUrl + '" target="_blank" rel="noopener">X</a> · ' +
      '<a href="https://www.facebook.com/sharer/sharer.php?u=' + shareUrl + '" target="_blank" rel="noopener">Facebook</a> · ' +
      '<a href="https://www.linkedin.com/sharing/share-offsite/?url=' + shareUrl + '" target="_blank" rel="noopener">LinkedIn</a> · ' +
      '<a href="https://t.me/share/url?url=' + shareUrl + "&text=" + shareText + '" target="_blank" rel="noopener">Telegram</a> · ' +
      '<a href="https://wa.me/?text=' + shareText + "%20" + shareUrl + '" target="_blank" rel="noopener">WhatsApp</a> · ' +
      ' <button type="button" class="copy-link" id="copy-link">Copy link</button> · ' +
      '<button type="button" class="copy-link" id="save-story" data-story-id="' + s.id + '" aria-pressed="false">Save for later</button></p>\n';

    let heroHtml = "";
    if (heroSrc) {
      let onerr = "";
      if (coverSrc && hasThumb) onerr = ' onerror="if(this.getAttribute(\'src\')!==\'' + thumbRel + '\'){this.src=\'' + thumbRel + '\'}else{this.remove()}"';
      else if (coverSrc) onerr = ' onerror="this.remove()"';
      heroHtml = '<img class="hero" src="' + esc(heroSrc) + '" alt="' + esc(coverAlt(s.cover_url, covers, s.title)) + '"' + onerr + ">\n";
    }

    const creditHtml = s.publicImageCredits && s.publicImageCredits.length
      ? '<p class="credit">' + s.publicImageCredits.map(esc).join(" · ") + "</p>\n"
      : coverCredit(s.cover_url, covers);

    let authorCardHtml = "";
    if (person || s.author_name) {
      const initials = authorName.split(/\s+/).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join("") || "IT";
      const roles = { journalist: "Journalist", editor: "Editorial board", admin: "Editorial board" };
      const roleLine = (person ? [roles[person.role] || "Contributor", person.beat ? person.beat + " beat" : "", "IronTeal"] : ["Contributor", "IronTeal"])
        .filter(Boolean).join(" · ");
      const mine = stories.filter(function (x) { return x.author_id === s.author_id && x.id !== s.id; }).slice(0, 3);
      authorCardHtml = '<aside class="author-card">' +
        '<div class="avatar" aria-hidden="true">' + esc(initials) + "</div>" +
        '<div><p class="kicker">About the author</p>' +
        '<h3><a href="' + authorHref + '">' + esc(authorName) + "</a></h3>" +
        '<p class="muted">' + esc(roleLine) + "</p>" +
        (person && person.about ? "<p>" + esc(person.about) + "</p>" : "") +
        (mine.length ? '<p class="muted">More by ' + esc(authorName) + ": " + mine.map(function (x) {
          return '<a href="../stories/' + x.id + '">' + esc(x.title) + "</a>";
        }).join(" · ") + "</p>" : "") +
        "</div></aside>\n";
    }

    const bodyBlock = fullHtml
      ? '<div class="storybody">\n' + fullHtml + "\n</div>\n"
      : '<div class="storybody"><p class="muted">This story is awaiting its human source-privacy review. ' +
        'Browse the published archive for other reporting.</p></div>\n';

    const page =
      head({
        title: s.title,
        description: description,
        canonical: canonical,
        image: shareImage,
        imageAlt: coverAlt(s.cover_url, covers, s.title),
        ogType: "article",
        publishedAt: s.published_at,
        modifiedAt: (ups.length ? ups[ups.length - 1].created_at : s.published_at),
        section: s.category,
        author: authorName,
        ld: ld
      }) +
      BAR +
      "<main>\n<article class=\"wrap article\">\n" +
      heroHtml +
      creditHtml +
      sponsorLabel(s) +
      '<p class="kicker">' + esc(s.category) + "</p>\n" +
      "<h1>" + esc(s.title) + "</h1>\n" +
      (s.dek ? '<p class="dek">' + esc(s.dek) + "</p>\n" : "") +
      '<p class="byline">By <a href="' + authorHref + '">' + esc(authorName) + "</a> · " +
      dateLabel(s.published_at) + ' · <span class="read-time">' + readMinutes(s.body) + " min read</span></p>\n" +
      shareRow +
      bodyBlock +
      updatesHtml(ups) +
      '<div class="ad-slot" data-ad-slot></div>\n' +
      authorCardHtml +
      readerInviteHtml(s.id) +
      '<p class="muted" style="margin-top:2rem"><a href="../published">← More published stories</a></p>\n' +
      "</article>\n" +
      "<section class=\"wrap\" style=\"max-width:46rem;margin-top:2rem\">\n" +
      "<h2>Get the daily brief by email</h2>\n" +
      "<p class=\"sub\">The IronTeal Daily, one email each morning with the day's headlines and new newsroom reporting. Free.</p>\n" +
      '<form class="searchbar" data-subscribe data-source="story" novalidate>' +
      '<input type="email" name="email" required autocomplete="email" placeholder="you@example.com" aria-label="Email address">' +
      '<button class="btn" type="submit">Subscribe</button></form>' +
      '<p class="status" data-sub-status role="status"></p>\n' +
      "</section>\n" +
      "</main>\n" + FOOTER + SCRIPTS + COPY_SCRIPT + commentInitScript(s.id) + "</body>\n</html>\n";
    fs.writeFileSync(path.join(storiesDir, file), page);
  }

  for (const f of fs.readdirSync(storiesDir)) {
    if (f.endsWith(".html") && !keep.has(f)) fs.unlinkSync(path.join(storiesDir, f));
  }

  const contribKeep = new Set();
  const contribRows = [];

  for (const p of contributors) {
    const mine = stories.filter(function (s) { return s.author_id === p.id; });
    const file = p.id + ".html";
    contribKeep.add(file);
    contribRows.push(p);
    const name = p.full_name || "IronTeal contributor";
    const initials = name.split(/\s+/).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join("");
    const role = p.role === "journalist" ? "Journalist" : "Editorial board";
    const roleLine = role + (p.beat ? " · " + p.beat + " beat" : "") + " · IronTeal";
    const canonical = SITE + "/contributors/" + p.id;
    const page =
      head({
        title: name,
        description: metaDescription((p.about ? p.about + " " : "") + "Contributor at IronTeal with " + mine.length +
          " published " + (mine.length === 1 ? "story" : "stories") + "."),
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
      "<main><section><div class=\"wrap\">\n" +
      '<div class="profile-head">' +
      '<div class="avatar" aria-hidden="true">' + esc(initials || "IT") + "</div>" +
      "<div><h1>" + esc(name) + '</h1><p class="muted">' + esc(roleLine) + "</p>" +
      (p.role === "journalist" ? '<p><span class="badge">Accredited press</span></p>' : "") +
      (p.about ? "<p>" + esc(p.about) + "</p>" : "") +
      "</div></div>\n" +
      "<h2>Their reporting</h2>\n" +
      '<div class="grid3">' +
      mine.map(storyCard).join("") +
      "</div>\n" +
      '<div class="ad-slot" data-ad-slot></div>\n' +
      '<p class="btns" style="margin-top:2rem"><a class="btn" href="../write">Write for IronTeal</a></p>\n' +
      "</div></section></main>\n" + FOOTER + SCRIPTS + "</body>\n</html>\n";
    fs.writeFileSync(path.join(contributorsDir, file), page);
  }

  for (const f of fs.readdirSync(contributorsDir)) {
    if (f.endsWith(".html") && !contribKeep.has(f)) fs.unlinkSync(path.join(contributorsDir, f));
  }

  const today = new Date().toISOString().slice(0, 10);
  const staticPages = [
    { p: "", priority: "1.0" },
    { p: "newsroom", priority: "0.9" },
    { p: "published", priority: "0.9" },
    { p: "work", priority: "0.7" },
    { p: "advertise", priority: "0.7" },
    { p: "write", priority: "0.6" },
    { p: "newsletter", priority: "0.6" },
    { p: "join", priority: "0.5" },
    { p: "help", priority: "0.4" },
    { p: "masthead", priority: "0.4" },
    { p: "policies", priority: "0.3" }
  ];

  const urls = [];
  staticPages.forEach(function (sp) {
    urls.push({ loc: SITE + "/" + sp.p, lastmod: today, priority: sp.priority });
  });
  storyRows.forEach(function (s) {
    urls.push({
      loc: SITE + "/stories/" + s.id,
      lastmod: (s.published_at || today).slice(0, 10),
      priority: "0.8"
    });
  });
  contribRows.forEach(function (p) {
    urls.push({ loc: SITE + "/contributors/" + p.id, lastmod: today, priority: "0.5" });
  });

  // build-newsletter.py appends digest URLs after this script runs; keep them
  // so a two-hourly refresh does not churn the sitemap back to story-only.
  let existingSitemap = "";
  try { existingSitemap = fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8"); } catch (e) {}
  const seenLoc = new Set(urls.map(function (u) { return u.loc; }));
  const newsletterUrls = [];
  for (const m of existingSitemap.matchAll(/<url><loc>([^<]*\/newsletter\/[^<]*)<\/loc><\/url>/g)) {
    const clean = m[1].replace(/\.html$/, "");
    if (!seenLoc.has(clean)) { seenLoc.add(clean); newsletterUrls.push(clean); }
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
    const link = SITE + "/stories/" + s.id;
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
    "  <link>" + SITE + "/published</link>\n" +
    "  <description>Independent journalism from IronTeal.</description>\n" +
    "  <language>en</language>\n" +
    "  <lastBuildDate>" + buildDate + "</lastBuildDate>\n" +
    storyRows.map(rssItem).join("") +
    "</channel></rss>\n";
  fs.writeFileSync(path.join(ROOT, "feed.xml"), feed);

  console.log("Exported " + storyRows.length + " stories, " + contribRows.length +
    " contributor pages, " + urls.length + " sitemap urls.");
}

if (require.main === module) {
  main().catch(function (err) {
    console.error(err.message || err);
    process.exit(1);
  });
}

module.exports = { metaDescription, coverEntry, coverAlt, head, readerInviteHtml };
