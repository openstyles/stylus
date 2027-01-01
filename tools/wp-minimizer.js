'use strict';

const fs = require('node:fs');
const {rspack} = require('@rspack/core');
const jsBeautify = require('js-beautify');
const {MV3, SRC} = require('./util');

const rxContent = /apply/;
const rxVendors = /beautify|codemirror|csslint|jsonlint|less|stylelint|stylus-lang|parserlib|webdav/;
const rxMinified = RegExp(rxVendors.source + '|' + rxContent.source);
const rxStrip = /\/\*[^*]*(?:\*(?!\/)[^*]*)*(?:\*\/|$)|'[^'\\]*(?:\\.[^\\']*)*('|$)|"[^"\\]*(?:\\.[^\\"]*)*("|$)|(\bfunction |\.)[$\w]+|\/\/.*/g;
const rxId = /\b[$_a-z][$\w]*/gi;
const reserved = [...new Set(
  fs.globSync(SRC + '**/*.js', {exclude: ['{.*,_locales,content,css,icon,tools,vendor*}/']})
    .flatMap(p => fs.readFileSync(p, 'utf8').replace(rxStrip, '').match(rxId) || [])
)];
const get = (own, opts, mangle = !own) => new rspack.SwcJsMinimizerRspackPlugin({
  ...opts,
  extractComments: false,
  minimizerOptions: {
    ecma: MV3 ? 2024 : 2017,
    compress: {
      /** Used in own code but also in cm/*.js that goes into codemirror.js */
      join_vars: mangle,
      pure_getters: true,
      reduce_funcs: false,
      sequences: mangle,
      unsafe_arrows: own,
    },
    format: {
      ascii_only: false,
      beautify: !mangle, // line numbers in bug reports + no delay in devtools to auto-prettify
      indent_level: 2,
      wrap_func_args: false,
    },
    mangle: {
      keepClassNames: true,
      ...own && !mangle && {
        keepFnNames: true,
        reserved,
      },
    },
  },
});

module.exports = [
  new rspack.LightningCssMinimizerRspackPlugin(),
  get(true, {exclude: rxMinified}),
  get(true, {include: rxContent}, true),
  get(false, {include: rxVendors}),
  new class BeautifyPlugin {
    apply(compiler) {
      const {RawSource} = rspack.sources;
      compiler.hooks.compilation.tap(this.constructor.name, compilation =>
        compilation.hooks.processAssets.tap({
          name: this.constructor.name,
          stage: rspack.Compilation.PROCESS_ASSETS_STAGE_OPTIMIZE_SIZE + 1,
        }, assets => Object.keys(assets).forEach(name =>
          name.endsWith('.js') &&
          !rxMinified.test(name) &&
          compilation.updateAsset(name, new RawSource(
            jsBeautify.js(assets[name].source() + '', {
              indent_size: 2,
              preserve_newlines: false,
            })
          ))
        ))
      );
    }
  }(),
];
