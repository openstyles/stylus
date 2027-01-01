'use strict';

/**
 * Making exports directly invocable by patching webpack's output:
 * 1. remove (0,export)() in invocations as we don't rely on `this` in general,
 *    except cases where we expect it to be set explicitly e.g. `sender` for messages.
 * 2. set the exported functions directly on the exports object as values because
 *    a function declaration is hoisted and initialized before execution starts in the scope,
 * 3. set the exported consts directly on the exports object as values at the end of the module.
 *
 * Aside from a negligible performance improvement, it restores sane debugging process when
 * stepping line by line via F11 key to step inside the function. Previously, it would make 3+
 * nonsensical jumps which becomes excrutiating when doing it on a line with several exports e.g.
 * mod.foo(mod.const1, mod.const2, mod.const3, mod.const4) with webpack's default implementation
 * would force you to step 15 times (or more if those consts are reexported) instead of 1.
 */

const {rspack} = require('@rspack/core');
const {ReplaceSource} = rspack.sources;

/** Patching __.ABCD and (0,module.export) */
const RX = /\b__\.([$_A-Z][$_A-Z\d]*)\b|\(0,([$\w]+(?:\/\*[^*]+\*\/\s*)?(?:\.[$\w]+|\["[^"]+"]))\)(?=\()|\b__webpack_require__\b/g;
const STAGE = rspack.Compilation.PROCESS_ASSETS_STAGE_OPTIMIZE_COMPATIBILITY;
const NAME = __filename.slice(__dirname.length + 1).replace(/\.\w+$/, '');
const isVendorFile = mod => mod.resource?.includes('node_modules');

class RawEnvPlugin {
  constructor(vars, raws = {}) {
    this.vars = vars;
    this.raws = raws;
  }
  apply(compiler) {
    compiler.hooks.compilation.tap(NAME, compilation => {
      const actor = compilation.options.plugins.find(p => p instanceof this.constructor);
      const map = actor.map ??= {};
      for (const [k, v] of Object.entries(this.vars)) map[k] = JSON.stringify(v);
      for (const [k, v] of Object.entries(this.raws)) map[k] = v;
      if (this !== actor) return;
      compilation.hooks.processAssets.tap({name: NAME, stage: STAGE}, assets => {
        const vendors = new Set();
        for (const chunk of compilation.chunks)
          for (const file of chunk._files)
            if (assets[file] && compilation.chunkGraph.getChunkModules(chunk).every(isVendorFile))
              vendors.add(file);
        for (const name in assets) {
          if (!name.endsWith('.js') || vendors[name])
            continue;
          const src = assets[name];
          const str = src.source() + '';
          let replacer;
          for (let m, val; (m = RX.exec(str));) {
            if ((val = m[1] ? map[m[1]] : m[2] || m[0] && 'REQ') != null) {
              replacer ??= src instanceof ReplaceSource ? src : new ReplaceSource(src);
              replacer.replace(m.index, m.index + m[0].length - 1, val);
            }
          }
          if (replacer) compilation.updateAsset(name, replacer);
        }
      });
    });
  }
}

module.exports = {
  RawEnvPlugin,
};
