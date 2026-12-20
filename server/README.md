# Backend (accounts and official TCR)

Status: **deployed 2026-12-18** to the Supabase project `vruywzqztbcuxfnadmro` (region ca-central-1, free tier).
`config.js` points at it. What exists and what does not:

- Schema: the migration below, applied as is. `rated_items` holds 278,807 expressions (every bank row with a hash, not
  quarantined, not taken down), the same count `tools/server/load_items.js` gives locally. It was loaded by a one-time
  Edge Function that read the public shards from the Pages site (`load-items`, now a stub that answers 410).
- Edge Function `game` (verify_jwt off; it checks sessions itself). The deployed entry point is
  `supabase/functions/game/index.ts` with its shared imports pointing at this repository at a pinned commit
  (raw.githubusercontent.com), so it runs exactly the tested handlers. Redeploy after changing `_shared/`.
- End-to-end check against the real project with real Supabase Auth (a temporary function, `e2e-check`, now a stub):
  signed-out requests refused (401); anonymous REST read of `rated_items` refused; unverified email cannot sign in;
  username required before rated play; one live attempt at a time; wrong answer keeps the item open; correct answer
  solved by the database clock; replayed answer refused (409); early timeout refused; finish applies one rating event
  and a second finish does not; export holds no sequence and no email; direct writes to `ratings` and calling
  `apply_rating` as a user refused; global sign-out revokes the session; delete needs the username and removes every
  row. Test accounts were deleted afterwards.
- Email: custom SMTP is set and the templates send the 6-digit code.
- Later deploys: TCR-3 (migration `20261218100000_tcr3`, ranked set, duels, tournaments, leaderboards) and multiplayer
  mp-1 (migrations `20261219000000_mp`, `20261219000100_mp_search_path`; Speed, Endurance, Arena, ranked queues,
  discipline ratings), and ux-2 (migration `20261220000000_user_search`: friend search over public profiles;
  the global leaderboards can be read signed out), and surv-2 (migration `20261221000000_surv2`: rated survival without a round cap, its sequence extended on
  the server; records per timing rules). The `game` function's imports are pinned to the commit named in `functions/game/index.ts`.

## What is here

| Path | What it is |
|---|---|
| `supabase/migrations/20261218000000_accounts_rated.sql` | Tables, row level security, grants and the only functions that can change a rating |
| `supabase/functions/game/index.ts` | The Edge Function (Deno) that the page calls; wires Supabase into the handlers |
| `supabase/functions/_shared/handlers.js` | All request logic, shared with the tests |
| `supabase/functions/_shared/game/` | Copies of `tcr.js`, `rated.js`, `canon.js`, `eqv/eqv.js`, `glicko2.js` and the checker's verified-command list (`node tools/server/sync_shared.js`) |
| `supabase/config.toml` | Auth settings the code relies on (email OTP, 10-minute codes, refresh-token rotation) |
| `test/server_unit.js` | 120 checks: real PostgreSQL 17 (PGlite) running the migration; Supabase Auth emulated |
| `test/t30_accounts.js` | 38 browser checks: the page with no backend (real), and with the emulated backend |
| `test/emu.js` | The local emulation used by the browser checks |

## Design

* **Sign-in**: Supabase Auth, passwordless email one-time codes (6 digits). The same flow registers and verifies.
  Messages never reveal whether an address has an account.
* **Emails** live only in `auth.users`. No public table has an email column; clients cannot read `auth.users`.
* **Usernames** are public, unique ignoring case, 3 to 20 of `A-Z a-z 0-9 _`.
* **No client writes**: anon and authenticated roles can read usernames, public ratings, and their own events,
  settings and learning progress. Every write goes through the `game` function (service role, server side only).
* **Rated survival is run by the server**: the server builds the sequence from its own bank (`rated_items`) with a
  secret seed, reveals one expression at a time, times it with the database clock, checks the answer with the same
  answer checker as the page (eqv-1, fast tier; anything it cannot decide is not accepted), and applies the rating.
* **Ratings** change only in `apply_rating()`: row lock, optimistic version check, and an append-only
  `rating_events` row whose `(user_id, source)` is unique (replay protection). The stored rating replays from events.
* **Attempts**: one live attempt per user, 5 per UTC day, abandoned runs finalized (as in the page's engine:
  the expression on screen and every remaining life count as misses), stale runs reaped before the next start.
* **Guest results are never imported.** There is no function that accepts a local result.
* **Fail closed**: any database or auth failure answers 503; the page then keeps rated modes closed.
* **Rate limits** per user in the database (`rl_hit`), on top of Supabase Auth's own limits.
* **Multiplayer (mp-1)**: rooms, lobbies, ranked queues and matches are run by the database (`mp_*` functions);
  the page polls one read-only call, `mp_view`, and sends every action through the `game` function.

## Deploying (needs the owner's Supabase project)

1. Create a Supabase project (free tier works for testing; it pauses after 7 days without activity).
2. Auth settings: enable email sign-in with OTP; set the "Magic link" and "Confirm signup" email templates to show
   `{{ .Token }}` (the 6-digit code) instead of a link; set up custom SMTP (the built-in sender only reaches project
   members, about 2 emails an hour); turn on CAPTCHA protection if sign-up abuse appears.
3. `supabase link --project-ref <ref>` then `supabase db push` (applies the migration).
4. Load the rated bank: `node tools/server/load_items.js rated_items.tsv` then
   `psql "$DB_URL" -c "\copy public.rated_items (sid, src, t, d, h, st) from 'rated_items.tsv'"`.
5. `node tools/server/sync_shared.js && supabase functions deploy game --no-verify-jwt`, and set the secret
   `ALLOWED_ORIGIN=https://clementc52.github.io`.
6. Put the project URL and its publishable (anon) key in `config.js`. Never put the service-role key in the site.
7. Rerun `server/test/t30_accounts.js` part B against the real project (remove the request interception) before
   announcing rated play.

## Running the tests

```
cd /path/to/a/folder && npm i @electric-sql/pglite@0.3 puppeteer-core
NODE_PATH=/path/to/a/folder/node_modules node server/test/server_unit.js
python3 -m http.server 8766 &   # from the repository root
NODE_PATH=/path/to/a/folder/node_modules node server/test/t30_accounts.js
```
