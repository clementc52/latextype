// Coverage inventory, step 3b: dump the curriculum's command map for build_inventory.py.
// node tools/curriculum/dump_cur.js > cur.json   (run from the repository root)
global.window = global; global.self = global;
const Cur = require('../../curriculum.js');
const S = require('../../struct.js');
const Lesson = require('../../lesson.js');
const stage = {}; for (const [id, U] of Object.entries(Lesson.UNITS)) stage[id] = U.stage || Cur.CORE[id] || 1;
const W = {}; for (const c of Object.keys(Lesson.CMD_UNIT)) W[c] = Cur.words(c);
Object.assign(W, Cur.W);
process.stdout.write(JSON.stringify({CMD_UNIT: Lesson.CMD_UNIT, W, stage, core: Cur.CORE, alias: S.CMD_ALIAS}));
