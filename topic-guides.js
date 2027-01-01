(function () {
  "use strict";
  var guides = {
    markets: {
      title: "Business & markets: read the signals",
      intro: "Understand the forces behind company performance, household costs and investment conditions. Market prices are shown only when a source and timestamp are available.",
      items: [
        ["Nairobi Securities Exchange", "Learn the difference between an index, a share price, market capitalisation, turnover and trading volume. A rising index does not mean every listed company gained.", "https://www.nse.co.ke/", "Nairobi Securities Exchange"],
        ["Rates, money and inflation", "Track the policy rate, inflation, exchange-rate methodology, banking conditions and public debt separately. Each measure answers a different economic question.", "https://www.centralbank.go.ke/", "Central Bank of Kenya"],
        ["Regulation and economic evidence", "Check issuer disclosures, market conduct, statistical definitions and the reporting period before comparing claims or interpreting a headline.", "https://www.cma.or.ke/", "Capital Markets Authority"],
        ["National statistics", "Use official definitions and publication dates when reading inflation, employment, trade, GDP and household indicators.", "https://www.knbs.or.ke/", "Kenya National Bureau of Statistics"]
      ]
    },
    sports: {
      title: "Sports: competitions, performance and context",
      intro: "Coverage spans football, athletics, rugby, basketball and major international competitions. Competition, season, match status and source are essential context for every statistic.",
      items: [
        ["Fixtures and results", "A scheduled kick-off is not a confirmed result. Postponements, extra time, penalties and abandoned matches must be labelled distinctly.", "https://www.fifa.com/", "FIFA"],
        ["African competitions", "Follow continental club and national-team competitions, qualification pathways and official disciplinary updates from the governing body.", "https://www.cafonline.com/", "Confederation of African Football"],
        ["Athletics and records", "Compare performances only within the correct event, conditions and ratification status. National records, meeting results and world records are not interchangeable.", "https://worldathletics.org/", "World Athletics"],
        ["How we report sport", "Tables and scorer lists should identify the competition, season, provider and update time. Analysis is separated from confirmed team news and official results.", "https://olympics.com/", "International Olympic Committee"]
      ]
    },
    fashion: {
      title: "Fashion & lifestyle: design, culture and everyday choices",
      intro: "Explore designers, clothing and textile industries, beauty, street style, consumer culture, wellness and the environmental and labour questions behind what people buy.",
      items: [
        ["African design and creative enterprise", "Profiles should credit designers, makers, photographers and cultural influences, and distinguish original work from imitation or unverified trend claims.", "https://www.unesco.org/en/creativity", "UNESCO · culture and creativity"],
        ["Materials and sustainability", "Consider fibre choice, durability, repair, reuse, waste, water use and supply-chain transparency rather than treating a product as sustainable based on marketing alone.", "https://www.unep.org/", "UN Environment Programme"],
        ["Standards and consumer information", "Product safety, labelling and quality claims should be checked against applicable standards and the relevant regulator.", "https://www.kebs.org/", "Kenya Bureau of Standards"],
        ["Intellectual property", "Design ownership, trademarks and copyright matter to creators and businesses. A trend or visual similarity alone does not establish infringement.", "https://www.wipo.int/", "World Intellectual Property Organization"]
      ]
    },
    music: {
      title: "Music & entertainment: artists, rights and the business",
      intro: "Coverage includes Kenyan, East African, African and international music, releases, live performance, film, television and the creative economy. Rankings are not inferred when chart data is unavailable.",
      items: [
        ["Copyright and creators", "Understand the difference between composition, lyrics, sound recording, performance and licensing. Rights and royalty claims need precise attribution.", "https://copyright.go.ke/", "Kenya Copyright Board"],
        ["Collective management", "Check current licensing and royalty information with the relevant collecting society and confirm the repertoire and rights covered.", "https://mcsk.or.ke/", "Music Copyright Society of Kenya"],
        ["Culture and heritage", "Music is also a record of language, identity, memory and social change. Cultural context should be researched with artists and knowledgeable communities.", "https://www.unesco.org/en/culture", "UNESCO · culture"],
        ["Industry and audience trends", "Streaming figures, chart positions and sales use different methodologies. Any ranking must name its provider, period and measurement.", "https://www.ifpi.org/", "International Federation of the Phonographic Industry"]
      ]
    },
    technology: {
      title: "Technology, AI & discovery: what changes and why",
      intro: "Follow artificial intelligence, cybersecurity, telecoms, fintech, software, science, space and digital public services. Claims about capability, safety and impact need independent evidence.",
      items: [
        ["Connectivity and telecoms", "Coverage includes spectrum, broadband access, service quality, consumer protection and the economics of digital infrastructure.", "https://www.ca.go.ke/", "Communications Authority of Kenya"],
        ["Cybersecurity", "Report incidents with care: distinguish confirmed compromise from suspicion, explain user impact and never publish exploitable details or private data.", "https://ke-cirt.go.ke/", "National KE-CIRT/CC"],
        ["Digital government and infrastructure", "Assess public digital services through accessibility, privacy, security, reliability and procurement transparency—not launch announcements alone.", "https://icta.go.ke/", "ICT Authority"],
        ["AI and science claims", "Separate peer-reviewed findings, product demonstrations, vendor claims and forecasts. Explain limitations, evaluation methods and who is affected.", "https://www.itu.int/", "International Telecommunication Union"]
      ]
    },
    world: {
      title: "World affairs: understand the institutions and the evidence",
      intro: "Global coverage connects diplomacy, conflict, elections, trade, climate, public health and migration to their human and regional consequences. Developing claims are clearly marked.",
      items: [
        ["United Nations and global policy", "Use original resolutions, reports, datasets and statements to understand what has formally been decided and what remains a proposal.", "https://www.un.org/", "United Nations"],
        ["Africa and regional diplomacy", "Follow the African Union's mandates and decisions, and distinguish continental positions from the policies of individual governments.", "https://au.int/", "African Union"],
        ["East African integration", "Trade, mobility, infrastructure and regional policy should be read against the relevant treaty, protocol and implementation record.", "https://www.eac.int/", "East African Community"],
        ["Health and humanitarian evidence", "Public-health guidance and emergency figures change. Attribute them to the responsible authority, include the date and avoid treating early estimates as final.", "https://www.who.int/", "World Health Organization"]
      ]
    },
    kenya: {
      title: "Kenya in context: institutions, rights and public life",
      intro: "The Kenya Desk connects national decisions to county realities. It covers constitutional rights, Parliament, courts, elections, devolution, budgets, the economy, education, health, security and culture.",
      items: [
        ["The Constitution and the law", "Read the constitutional text and current legislation before describing a legal right, duty or court outcome.", "https://www.kenyalaw.org/", "Kenya Law"],
        ["Parliament and oversight", "Bills, committee reports, Hansard and enacted Acts have different legal and procedural status. Check the record before saying a law has passed.", "https://www.parliament.go.ke/", "Parliament of Kenya"],
        ["Courts and judgments", "A court filing is not a judgment, and an interim order is not necessarily a final determination. Identify the court, date and order.", "https://www.judiciary.go.ke/", "The Judiciary"],
        ["Elections and official statistics", "Use official voter, election and statistical publications with the relevant date, geography and methodology.", "https://www.iebc.or.ke/", "Independent Electoral and Boundaries Commission"]
      ]
    },
    tourism: {
      title: "Tourism & exploration: places, people and conservation",
      intro: "Discover destinations through their ecology, heritage, local communities and visitor realities. Travel details such as access, fees, opening hours and safety notices must be checked before a trip.",
      items: [
        ["National parks and wildlife", "Confirm park boundaries, conservation rules, access arrangements and current visitor notices directly with the responsible authority.", "https://www.kws.go.ke/", "Kenya Wildlife Service"],
        ["Tourism standards and licensing", "Use official guidance when checking licensed tourism enterprises, accommodation categories and sector requirements.", "https://www.tourismauthority.go.ke/", "Tourism Regulatory Authority"],
        ["Heritage and archaeology", "Cultural places have custodians and living communities. Respect access protocols and distinguish World Heritage inscription from other heritage recognition.", "https://whc.unesco.org/", "UNESCO World Heritage Centre"],
        ["Forests and community landscapes", "Conservation reporting should explain the role of local communities, forest managers, biodiversity and responsible visitor conduct.", "https://www.kenyaforestservice.org/", "Kenya Forest Service"]
      ]
    },
    jobs: {
      title: "Jobs & careers: opportunities with checks",
      intro: "This desk provides career information, skills guidance and verified opportunity reporting. It does not invent vacancies, guarantee employment or charge applicants for access to listings.",
      items: [
        ["Public-service vacancies", "Confirm the job title, grade, eligibility, deadline and application route on the recruiting institution's official notice.", "https://www.publicservice.go.ke/", "Public Service Commission"],
        ["Digital skills and training", "Check course providers, eligibility, fees, dates and certification before enrolling. A training opportunity is not a job offer.", "https://ajiradigital.go.ke/", "Ajira Digital"],
        ["Labour standards and rights", "Understand fair recruitment, safe work, contracts, working time and protections through authoritative labour guidance.", "https://www.ilo.org/", "International Labour Organization"],
        ["Avoid recruitment fraud", "Be cautious of requests for upfront payments, unverifiable recruiters, private payment numbers and offers without a traceable employer or application process."]
      ]
    },
    people: {
      title: "People & Personalities: public profiles with accountability",
      intro: "Profiles explore public work, ideas, influence and community contribution. They are reporting—not endorsements, rankings or promotional biographies.",
      items: [
        ["Verify identity and roles", "Confirm names, current titles, appointments and organisational affiliations through the institution or a reliable primary record."],
        ["Substantiate achievements", "Awards, qualifications, business success, public impact and career milestones should be attributed to records or independent sources."],
        ["Use fair and relevant context", "Include material context, distinguish allegation from established fact, seek a response where appropriate and avoid unnecessary private details."],
        ["Make profiles useful", "Explain what the person's work changes for readers, who benefits, what evidence supports the claim and what remains contested."]
      ]
    }
  };
  function node(tag, cls, value) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (value) n.textContent = value;
    return n;
  }
  function link(url, label) {
    var a = node("a", "", label);
    a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer";
    return a;
  }
  function build(key, data) {
    var host = document.querySelector("#" + key + " .wrap");
    if (!host || host.querySelector(".topic-guide")) return;
    var section = node("section", "topic-guide");
    section.setAttribute("aria-labelledby", "guide-" + key);
    var heading = node("h3", "", data.title);
    heading.id = "guide-" + key;
    section.appendChild(heading);
    section.appendChild(node("p", "topic-guide-intro", data.intro));
    var grid = node("div", "topic-guide-grid");
    data.items.forEach(function (item) {
      var card = node("details", "topic-guide-card");
      var summary = node("summary", "", item[0]);
      card.appendChild(summary);
      card.appendChild(node("p", "", item[1]));
      if (item[2] && item[3]) {
        var source = node("p", "topic-guide-source");
        source.appendChild(node("strong", "", "Primary reference: "));
        source.appendChild(link(item[2], item[3]));
        card.appendChild(source);
      }
      grid.appendChild(card);
    });
    section.appendChild(grid);
    host.appendChild(section);
  }
  function start() {
    Object.keys(guides).forEach(function (key) { build(key, guides[key]); });
    var style = document.createElement("style");
    style.textContent = ".topic-guide{margin:1.4rem 0 0;padding:1.2rem 0 0;border-top:1px solid var(--rule)}.topic-guide h3{font:700 1.35rem/1.2 var(--serif);margin:0 0 .5rem}.topic-guide-intro{max-width:850px;color:var(--muted)}.topic-guide-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:.7rem;margin-top:.9rem}.topic-guide-card{align-self:start;border:1px solid var(--rule);border-radius:.5rem;background:var(--panel);padding:.85rem 1rem}.topic-guide-card summary{cursor:pointer;font-weight:800}.topic-guide-card p{font-size:.9rem;color:var(--muted);margin:.65rem 0 .2rem}.topic-guide-source a{color:var(--accent-text);font-weight:700}.topic-guide-card[open]{border-color:var(--mark)}";
    document.head.appendChild(style);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
