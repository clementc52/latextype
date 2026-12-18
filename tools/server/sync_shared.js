// Copy the game modules the backend shares with the page into the Edge Function bundle (Supabase deploys only the
// functions directory). Run before `supabase functions deploy game`; server_unit.js fails if the copies drift.
// node tools/server/sync_shared.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..'), OUT = path.join(ROOT, 'server/supabase/functions/_shared/game');
fs.mkdirSync(OUT, {recursive: true});
const FILES = ['tcr.js', 'tcr3.js', 'rated.js', 'canon.js', 'eqv/eqv.js', 'glicko2.js', 'mp.js'];
for (const f of FILES) fs.copyFileSync(path.join(ROOT, f), path.join(OUT, path.basename(f)));
const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manifest.json')));
fs.writeFileSync(path.join(OUT, 'verified.json'), JSON.stringify({canon: man.canon, katex: man.katex, verified: man.eqv.verified}));
console.log('copied', FILES.join(', '), '+ verified.json (' + man.eqv.verified.length + ' commands)');
