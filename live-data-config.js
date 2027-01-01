/* Public configuration only. Provider credentials are server-side Supabase secrets. */
window.IT_LIVE_DATA_CONFIG=Object.freeze({
 endpoint:(window.SUPABASE_URL||"").replace(/\/$/,"")+"/functions/v1/live-data",
 modules:["markets","sports","fashion","music","technology","world","tourism","jobs"],
 refresh:{markets:60000,sports:300000,fashion:600000,music:600000,technology:600000,world:600000,tourism:900000,jobs:900000}
});