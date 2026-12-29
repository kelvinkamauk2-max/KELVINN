(function () {
  "use strict";

  var weather = document.getElementById("nairobi-weather");
  if (weather && window.fetch) {
    var endpoint = "https://api.open-meteo.com/v1/forecast?latitude=1.2864&longitude=36.8172&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&timezone=Africa%2FNairobi";
    var conditions = {
      0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Cloudy",
      45: "Fog", 48: "Fog", 51: "Drizzle", 53: "Drizzle", 55: "Drizzle",
      56: "Freezing drizzle", 57: "Freezing drizzle", 61: "Rain", 63: "Rain",
      65: "Heavy rain", 66: "Freezing rain", 67: "Freezing rain",
      71: "Snow", 73: "Snow", 75: "Heavy snow", 77: "Snow grains",
      80: "Showers", 81: "Showers", 82: "Heavy showers",
      85: "Snow showers", 86: "Heavy snow showers", 95: "Thunderstorm",
      96: "Thunderstorm", 99: "Thunderstorm"
    };
    fetch(endpoint, { headers: { Accept: "application/json" } })
      .then(function (response) {
        if (!response.ok) throw new Error("Weather service unavailable");
        return response.json();
      })
      .then(function (data) {
        var current = data && data.current;
        if (!current || typeof current.temperature_2m !== "number") throw new Error("No current weather");
        var label = conditions[current.weather_code] || "Current conditions";
        weather.textContent = "Nairobi · " + Math.round(current.temperature_2m) + "°C · " + label;
        weather.setAttribute("aria-label", "Current Nairobi weather: " + Math.round(current.temperature_2m) + " degrees Celsius, " + label);
      })
      .catch(function () {
        weather.textContent = "Nairobi · Weather unavailable";
        weather.setAttribute("aria-label", "Nairobi weather is temporarily unavailable");
      });
  }

  var language = document.getElementById("it-language");
  if (language) {
    language.addEventListener("change", function () {
      var target = language.value;
      if (!target || target === "en") return;
      var url = "https://translate.google.com/translate?sl=auto&tl=" +
        encodeURIComponent(target) + "&u=" + encodeURIComponent(window.location.href);
      var link = document.createElement("a");
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.hidden = true;
      document.body.appendChild(link);
      link.click();
      link.remove();
      language.value = "en";
    });
  }
})();
