'use strict';

const fs = require('node:fs');
const {rspack} = require('@rspack/core');
const {FLAVOR, SRC, MANIFEST, MV3, BUILD, DEV, HMR} = require('./util');
const {DEBUG} = require('./webpack.vars');

function makeManifest(files) {
  let [base, ...mods] = files;
  base = JSON.parse(MV3 ? base.replace('"browser_action"', '"action"') : base);
  for (let ovr of mods) {
    ovr = JSON.parse(ovr);
    for (const [key, val] of Object.entries(ovr)) {
      const old = base[key];
      if (Array.isArray(old)) old.push(...val);
      else if (old && typeof old === 'object') Object.assign(old, val);
      else base[key] = val;
    }
  }
  const ver = base.version;
  if (BUILD === 'firefox') {
    delete base.key;
  }
  if (MV3 && (DEBUG || DEV)) {
    base.permissions.push('declarativeNetRequestFeedback');
  }
  if (process.env.PUBLISH === 'CWS') {
    const isStable = ver.endsWith('.0');
    const extId = isStable
      ? 'clngdbkpkpeebahjckkjfobafhncgmne'
      : 'apmmpaebfobifelkijhaljbmpcgbjbdo';
    if (!isStable) {
      base.name += ` (beta)`;
      base.version = ver.replace(/^2\./, '3.');
    }
    fs.appendFileSync(process.env.GITHUB_ENV, `EXTENSION_ID=${extId}\n`, 'utf8');
  }
  if (process.env.GITHUB_ACTIONS) {
    delete base.key;
  }
  if (HMR) {
    const csp = "script-src 'self' http://localhost:8080; connect-src 'self' *";
    base.content_security_policy = MV3 ? {extension_pages: csp} : csp;
  }
  return JSON.stringify(base, null, 2);
}

module.exports = class ManifestPlugin {
  apply(compiler) {
    compiler.hooks.compilation.tap(this.constructor.name, compilation => {
      const paths = fs.globSync(SRC + MANIFEST.replace('.', `{,-${FLAVOR}*}.`));
      compilation.contextDependencies.addAll(paths);
      compilation.hooks.processAssets.tapPromise({
        name: this.constructor.name,
        stage: rspack.Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL,
      }, async () => {
        const jobs = paths.map(p => fs.promises.readFile(p, 'utf8'));
        const files = await Promise.all(jobs);
        const mf = makeManifest(files);
        compilation.emitAsset(MANIFEST, new rspack.sources.RawSource(mf));
      });
    });
  }
};
