// canonical-structure key for dedup only (never for labels): canon-4 KaTeX hash, as stored in the banks' row[4]
const fs = require('fs'); const C = require('/home/user/latextype/canon.js'); const katex = require('/home/user/eqv/node_modules/katex');
const xs = fs.readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
const out = fs.createWriteStream(process.argv[3]);
for (const s of xs){ let h = ''; try { const c = C.canon(s, katex); h = c.ok ? c.hash : '' } catch (e) {} out.write(JSON.stringify(h) + '\n') }
out.end();
