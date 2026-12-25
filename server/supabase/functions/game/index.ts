// Supabase Edge Function `game` (Deno): accounts, official TCR (tcr-3), server-authoritative rated survival, ranked
// sets, ranked duels and tournaments, leaderboards and friends, multiplayer rooms and the three disciplines (mp-1).
// All logic is in ../_shared/handlers.js (tested in Node against real Postgres with the same migration).
// Environment provided by Supabase: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (never sent to the page), plus
// ALLOWED_ORIGIN (set it to the site's origin, e.g. https://clementc52.github.io) and, optionally, ADMIN_KEY (operator
// recompute after confirmed checker corrections; without it that operation is refused).
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';
import katex from 'npm:katex@0.16.11';
import '../_shared/game/tcr.js';
import '../_shared/game/tcr3.js';
import '../_shared/game/rated.js';
import '../_shared/game/canon.js';
import '../_shared/game/eqv.js';
import '../_shared/game/mp.js';
import '../_shared/fairplay.js';
import '../_shared/mp_handlers.js';
import '../_shared/handlers.js';
import V from '../_shared/game/verified.json' with { type: 'json' };

const g = globalThis as any;
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
const ORIGIN = Deno.env.get('ALLOWED_ORIGIN') || 'https://clementc52.github.io';
const H = g.GameHandlers.make({
  rpc: async (name: string, args: Record<string, unknown>) => {
    const { data, error } = await admin.rpc(name, args);
    if (error) { const m = /^[a-z_]+$/.test(error.message) ? error.message : 'db_error'; throw Object.assign(new Error(m), { code: m }); }
    return data;
  },
  // getUser asks Auth about the token, so a signed-out (revoked) or expired session is refused, not just a bad signature
  getUser: async (jwt: string) => { const { data, error } = await admin.auth.getUser(jwt); return error ? null : data.user; },
  deleteUser: async (id: string) => { const { error } = await admin.auth.admin.deleteUser(id); if (error) throw error; },
  game: { TCR: g.TCR, TCR3: g.TCR3, Rated: g.Rated, Eqv: g.Eqv, TexCanon: g.TexCanon, MP: g.MPRules, katex, verified: new Set(V.verified) },
  random: () => crypto.randomUUID(),
  defer: (p: Promise<unknown>) => (globalThis as any).EdgeRuntime?.waitUntil?.(p),
  adminKey: Deno.env.get('ADMIN_KEY') || null,
});
const cors = { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin', 'Cache-Control': 'no-store' };
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return new Response('{"error":"method"}', { status: 405, headers: cors });
  let body: unknown = null;
  try { const t = await req.text(); if (t.length > 600000) throw 0; body = JSON.parse(t); } catch { return new Response('{"error":"bad_request"}', { status: 400, headers: cors }); }
  const r = await H.handle({ headers: { authorization: req.headers.get('authorization') || '', 'x-admin-key': req.headers.get('x-admin-key') || '' }, body });
  return new Response(JSON.stringify(r.body), { status: r.status, headers: { ...cors, 'content-type': 'application/json' } });
});
