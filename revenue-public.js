/* Public dynamic rate card and booking selector. Prices are read from the public active rate list. */
(function () {
  var sb = window.RMS && RMS.init();
  var grid = document.getElementById("ad-rate-grid");
  var select = document.querySelector('#ad-form select[name="package"]');
  if (!grid || !select || !sb) return;
  function money(cents,currency){return currency+" "+(Number(cents||0)/100).toFixed(2).replace(/\.00$/,"");}
  function contactEmail(){var c=window.CONTACT||{};return String(c.email||"").trim()||"the contact email on our site";}
  function refreshContactLinks(){
    var email=contactEmail();
    document.querySelectorAll("[data-contact-email]").forEach(function(a){
      var c=window.CONTACT||{};
      if(c.email){a.textContent=c.email;a.href="mailto:"+c.email+a.search;}
    });
  }
  function el(tag,text,cls){var n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;}
  var ready=(window.IronSettings&&IronSettings.ready)?IronSettings.ready:Promise.resolve();
  ready.then(function(){refreshContactLinks();});
  ready.then(function(){
  return sb.from("ad_packages").select("id,code,title,description,amount_cents,currency,billing_label").eq("active",true).order("sort_order").order("title");
  }).then(function(r){
    if(r.error||!r.data||!r.data.length){grid.textContent="Advertising rates are currently available on request. Contact us using "+contactEmail()+". ";select.innerHTML='<option value="0">Request a quote</option>';select.disabled=true;return;}
    grid.textContent=""; select.textContent=""; select.disabled=false;
    r.data.forEach(function(p){
      var card=el("article",null,"storycard");card.appendChild(el("p",p.billing_label,"kicker"));card.appendChild(el("h3",money(p.amount_cents,p.currency)));card.appendChild(el("h4",p.title));card.appendChild(el("p",p.description,"muted"));grid.appendChild(card);
      var option=el("option",p.title+" — "+money(p.amount_cents,p.currency)+" "+p.billing_label);
      option.value=String(p.amount_cents);option.dataset.packageId=p.id;option.dataset.currency=p.currency;option.dataset.packageTitle=p.title;select.appendChild(option);
    });
  });
  window.addEventListener("ironteal:content-ready",refreshContactLinks);
})();
