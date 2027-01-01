'use strict';

const {getBrowserTargets, getBrowserlist, MV3} = require('./tools/util');
const targets = Object.fromEntries(getBrowserTargets());
/** Inverted condition to ignore NaN target when building for a specific target */
const nesting = !(targets.chrome < 120 || targets.firefox < 117);
const kPostcssNested = 'postcss-nested';
const plugins = [
  'postcss-import',
  'postcss-simple-vars',
  kPostcssNested, // see 'nesting-rules' comment
  !MV3 && ['postcss-preset-env', /**@type import('postcss-preset-env').pluginOptions*/({
    browsers: getBrowserlist(),
    features: {
      'clamp': false, // used intentionally with a fallback
      'is-pseudo-class': {
        specificityMatchingName: 'Z',
      },
      /** disabling the built-in postcss-nesting plugin because is uses :is() for correctness,
       * but it requires postcss-is-pseudo-class plugin which emits warnings about our css,
       * so we use a different postcss-nested plugin that seemingly works just fine. */
      'nesting-rules': false,
      'prefers-color-scheme-query': false, // we manually handle it via cssRules
    },
  })],
].filter(Boolean);
const cfgUnnest = {plugins};
let cfgNest;

module.exports = !nesting ? cfgUnnest
  // ::-webkit-scrollbar can't be nested
  : ctx => ctx.file.endsWith('scrollbar-chrome-dark.css') ? cfgUnnest
    : (cfgNest ||= {plugins: plugins.filter(p => p !== kPostcssNested)});
