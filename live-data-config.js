/* Public configuration only. Provider credentials are server-side Supabase secrets. */
window.IT_LIVE_DATA_CONFIG=Object.freeze({
 endpoint:(window.SUPABASE_URL||"").replace(/\/$/,"")+"/functions/v1/live-data",
 modules:["markets","sports","fashion","music","technology","world","tourism","jobs"],
 refresh:{markets:120000,sports:300000,fashion:900000,music:900000,technology:900000,world:900000,tourism:1200000,jobs:1200000}
});