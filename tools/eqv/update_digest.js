// Refresh manifest.files / digest / canon after an in-place shard update (build_eqv.js), same formula as build_manifest.js
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const C = require(__dirname + '/../../canon.js'), katex = require('katex'); const DIR = process.argv[2];
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const mp = path.join(DIR, 'manifest.json'), man = JSON.parse(fs.readFileSync(mp));
const files = fs.readdirSync(DIR).filter(f => /^s\d+\.json$/.test(f)).sort().map(f => [f, sha(fs.readFileSync(path.join(DIR, f), 'utf8'))]);
man.files = files; man.canon = C.CANON.version; man.katex = katex.version; man.quarantined = man.eqv ? man.eqv.quarantined : man.quarantined;
man.digest = 'sha256:' + sha([man.schema, man.tmodel, C.CANON.version, katex.version, JSON.stringify(man.takedown), ...files.map(x => x.join(':'))].join('\n')).slice(0, 32);
fs.writeFileSync(mp, JSON.stringify(man)); console.log(DIR, man.digest, man.canon, man.quarantined);
