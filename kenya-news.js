(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.IronTealKenyaNews = api;
})(typeof window !== "undefined" ? window : null, function () {
  "use strict";

  // A source-domain allowlist keeps aggregators, scraped mirrors and unrelated
  // "Kenya" keyword matches out of the dedicated country stream.
  var TRUSTED_DOMAINS = [
    "capitalfm.africa", "capitalfm.co.ke", "standardmedia.co.ke",
    "kenyanews.go.ke", "nation.africa", "kbc.co.ke", "k24.digital",
    "businessdailyafrica.com", "the-star.co.ke", "citizen.digital",
    "theeastafrican.co.ke", "techtrendske.co.ke", "techweez.com",
    "bbc.com", "bbc.co.uk", "reuters.com", "apnews.com", "dw.com",
    "aljazeera.com", "africanews.com", "france24.com", "theguardian.com"
  ];
  var KENYA_CONTEXT = /\b(kenya|kenyan|nairobi|mombasa|kisumu|nakuru|eldoret|kakamega|kisii|garissa|turkana|machakos|kiambu|kericho|nandi|narok|kajiado|murang'?a|laikipia|lamu|kwale|kilifi|nyeri|embu|meru|isiolo|marsabit|mandera|wajir|bungoma|busia|vihiga|homa bay|migori|siaya|trans nzoia|uasin gishu|baringo|samburu|west pokot|tharaka nithi|kirinyaga|nyandarua|makueni|kitui|tana river)\b/i;
  var ACHIEVEMENT_SIGNAL = /\b(record(?:ed|s)?|milestone|award(?:ed)?|wins?|won|champion(?:ship)?|medals?|growth|investment|renewable|geothermal|exports?|tourism|innovation|patents?|research|breakthrough|expansion|manufactur(?:e|ing|ed)|infrastructure|capacity|production|recognition|rank(?:ed|ing)?|victory|largest|conservation|wildlife|athletics|qualification|development|commissioned|commercialis(?:e|ed|ation)|biofuel|ethanol|sugarcane|rolled out|new digital hub|digital skills|new facility|new plant|new factory|new route|new market|new service|new technology|profits? (?:rise|rose|growth)|bonus payments)\b/i;

  function hostAllowed(host) {
    return TRUSTED_DOMAINS.some(function (domain) {
      return host === domain || host.slice(-(domain.length + 1)) === "." + domain;
    });
  }

  function isTrustedKenyaStory(item) {
    if (!item || !item.link || !item.headline) return false;
    var url;
    try { url = new URL(item.link); } catch (e) { return false; }
    if (url.protocol !== "https:") return false;
    var host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (!hostAllowed(host)) return false;
    if (/gdelt|google news|kenyastar/i.test(String(item.outlet || "") + " " + host)) return false;
    return KENYA_CONTEXT.test([item.headline, item.summary].join(" "));
  }

  function select(items) {
    var trusted = (Array.isArray(items) ? items : []).filter(isTrustedKenyaStory);
    var seen = Object.create(null);
    trusted = trusted.filter(function (item) {
      if (seen[item.link]) return false;
      seen[item.link] = true;
      return true;
    });
    return {
      latest: trusted.slice(0, 8),
      achievements: trusted.filter(function (item) {
        return ACHIEVEMENT_SIGNAL.test(item.headline + " " + (item.summary || ""));
      }).slice(0, 4)
    };
  }

  return {
    trustedDomains: TRUSTED_DOMAINS.slice(),
    isTrustedKenyaStory: isTrustedKenyaStory,
    select: select
  };
});
