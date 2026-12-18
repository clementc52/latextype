/* Deployment settings for the page. Both values are public by design (the Supabase project URL and its publishable
 * "anon" key): row level security and the `game` Edge Function protect the data. Never put a service-role key here.
 * Empty values mean no backend: accounts are unavailable and rated modes stay closed; everything else works. */
window.LTX_CONFIG = Object.assign({
  supabaseUrl: 'https://vruywzqztbcuxfnadmro.supabase.co',
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZydXl3enF6dGJjdXhmbmFkbXJvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc1MzkxMjEsImV4cCI6MjExMzExNTEyMX0.aMwimMzE2iDCKA9Ezv_duxNIQTP_B66ksylIET-H02g'
}, window.LTX_CONFIG || {});
