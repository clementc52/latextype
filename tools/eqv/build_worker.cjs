// Bundles MathJax for the equivalence worker: one engine file plus one small file per dynamic font range, loaded
// only when a glyph from that range is drawn. Output: site/eqv/mj/engine.js, site/eqv/mj/font/<name>.js
const esbuild = require('esbuild'), fs = require('fs'), path = require('path');
const OUT = process.argv[2] || __dirname + '/../../eqv/mj';
(async () => {
  fs.rmSync(OUT, {recursive: true, force: true}); fs.mkdirSync(OUT + '/font', {recursive: true});
  await esbuild.build({entryPoints: [__dirname + '/src/mjengine.cjs'], bundle: true, format: 'iife', globalName: 'MJEngine', platform: 'browser', minify: true, outfile: OUT + '/engine.js', legalComments: 'eof', target: 'es2019'});
  const dyn = path.dirname(require.resolve('@mathjax/mathjax-newcm-font/cjs/svg.js')) + '/svg/dynamic';
  // each font file attaches its glyphs to the font class already inside engine.js
  const baseFont = {name: 'base-font', setup(b){ b.onResolve({filter: /\.\.\/\.\.\/svg\.js$/}, () => ({path: 'base', namespace: 'g'})); b.onLoad({filter: /.*/, namespace: 'g'}, () => ({contents: 'module.exports = {MathJaxNewcmFont: self.MJEngine.MathJaxNewcmFont}', loader: 'js'})) }};
  let n = 0; for (const f of fs.readdirSync(dyn).filter(f => /\.js$/.test(f))){
    await esbuild.build({entryPoints: [dyn + '/' + f], bundle: true, format: 'iife', platform: 'browser', minify: true, outfile: OUT + '/font/' + f, plugins: [baseFont], target: 'es2019', legalComments: 'none'});
    n++;
  }
  fs.copyFileSync(require.resolve('@mathjax/src/package.json').replace('package.json', 'LICENSE'), OUT + '/MATHJAX-LICENSE');
  console.log('engine', fs.statSync(OUT + '/engine.js').size, 'font files', n);
})();
