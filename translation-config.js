/* Enable the deployed Worker only on this PR's branch preview; production remains English-only until a separate activation decision. */
window.IT_TRANSLATION_ENDPOINT = location.hostname === "feature-free-translation-liv.ironteal.pages.dev"
  ? "https://ironteal-translation.kelvinkamauk2.workers.dev/"
  : "";
