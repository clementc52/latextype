/* Deployment settings for the page. Both values are public by design (the Supabase project URL and its publishable
 * "anon" key): row level security and the `game` Edge Function protect the data. Never put a service-role key here.
 * Empty values mean no backend: accounts are unavailable and rated modes stay closed; everything else works. */
window.LTX_CONFIG = Object.assign({
  supabaseUrl: '',
  supabaseAnonKey: ''
}, window.LTX_CONFIG || {});
