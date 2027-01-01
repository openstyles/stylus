'use strict';

const fs = require('fs');
const {rspack} = require('@rspack/core');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const {RawEnvPlugin} = require('./wp-raw-patch-plugin');
const {transESM2var, transSourceMap, DEV, MV3, SRC} = require('./util');
const augment = require('./webpack.base');
const {
  CSS, JS, SHIM, OUTPUT_MODULE, SEP_ESC, THEME_NAMES, THEME_PATH, CM_PATH, DST, VARS,
  GET_CLIENT_DATA,
} = require('./webpack.vars');
const ScriptTagsPlugin = require('./wp-script-tags-plugin');
const ManifestPlugin = require('./wp-manifest-plugin');

const PAGE_BG = MV3 ? 'background/sw' : 'background';
const OFFSCREEN = 'offscreen';
const PAGES = [
  'edit',
  'install-usercss',
  'manage',
  'options',
  'popup',
  'sidepanel',
  !MV3 && PAGE_BG,
].filter(Boolean);
const RESOLVE_VIA_SHIM = {
  alias: {
    // for local build when using "link:../cm5-css-mode-mod"
    codemirror: SRC + '../node_modules/codemirror',
  },
  modules: [
    SHIM,
    'node_modules',
  ],
};
const ALIASES_STR = `;\n`;
const INTRO = `"use strict";(()=>{ const global=this`;
const INTRO_ALIASES = INTRO + ALIASES_STR;
const addWrapper = (banner = INTRO, footer = '})()', test = /\.js$/) => [
  new rspack.BannerPlugin({raw: true, test, banner}),
  new rspack.BannerPlugin({raw: true, test, banner: footer, footer: true}),
];

function makeLibrary(entry, name, vars) {
  return augment({
    entry,
    output: {
      path: DST + JS,
      library: name && {
        type: 'global',
        name: name?.replace(/^\W+/, ''),
        export: name[0] === '*' ? undefined : 'default',
      },
    },
    plugins: addWrapper(INTRO + ',window=this;'),
  }, undefined, vars);
}

function makeContentScript(name) {
  return augment({
    entry: '@/content/' + name,
    output: {path: DST + JS},
    // (!) `global` must be `this` because in Firefox it's not equal to `window` or `self`
    plugins: addWrapper(
      '"use strict";' +
      `this["${name}"]!==1&&(()=>{` +
      `this["${name}"]=1; const global=this` + ALIASES_STR,
      '})();1'/*truthy result for executeScript in reinjectContentScripts*/),
  });
}

function patchStylus(str) {
  const str2 = str.replace(/(?<=segments=)\[new [$\w]+\.Literal\(([$\w]+)\.join\(", "\)\)]/, '$1');
  if (str === str2) throw new Error(patchStylus.name + ' failed!');
  return str2;
}

module.exports = [

  augment({
    entry: Object.fromEntries(PAGES.map(p => [p, `@/${p}`])),
    experiments: {css: true},
    output: {
      filename: JS + '[name].js',
      cssFilename: CSS + '[name].css',
    },
    optimization: {
      splitChunks: {
        chunks: c => !/jsonlint|lazy|cloud/.test(c.name || c.id),
        cacheGroups: {
          codemirror: {
            test: new RegExp([
              '/cm/(?!jsonlint)',
              '/codemirror/(?!mode/javascript)',
              '/vendor-overwrites/codemirror',
              '/cm5-css-mode-mod',
            ].join('|').replaceAll('/', SEP_ESC)),
            name: 'codemirror',
            enforce: true,
          },
          ...Object.fromEntries([
            [2, 'color', `^${SRC}js/color/`],
            [1, 'common', `^${SRC}(css|content|js)/(?!sync-util)|/lz-string(-unsafe)?/`],
          ].map(([
            priority,
            name,
            test,
          ]) => [name, /**@type{import('@rspack/core').OptimizationSplitChunksCacheGroup}*/({
            test: test instanceof RegExp ? test :
              new RegExp(String.raw`(${test.replaceAll(/[/\\]/g, SEP_ESC)}).*\.(css|js|html)$`),
            name,
            priority,
          })])),
        },
      },
    },
    plugins: [
      new RawEnvPlugin({
        ENTRY: true,
        THEMES: THEME_NAMES,
      }, {
        IS_BG: MV3 ? 'false' : '(global._bg === true)',
      }),
      ...addWrapper(INTRO_ALIASES),
      new ManifestPlugin(),
      ...PAGES.map(p => new HtmlWebpackPlugin({
        chunks: [p],
        filename: p + '.html',
        minify: {
          collapseWhitespace: true,
          minifyCSS: true,
          removeAttributeQuotes: true,
          removeComments: true,
          removeOptionalTags: true,
        },
        meta: {viewport: 'width=device-width,initial-scale=1.0'},
        ...fs.existsSync(p = SRC + p + '.html') ? {template: p} : {templateContent: ''},
        templateParameters: {__: VARS},
        scriptLoading: 'blocking',
      })),
      new ScriptTagsPlugin(),
      new rspack.CopyRspackPlugin({
        patterns: [
          {context: SRC, from: 'icon/**', to: DST},
          {context: SRC + CSS, from: 'icons.woff2', to: DST + CSS},
          {context: SRC + 'content', from: 'install*.js', to: DST + JS},
          {context: SRC, from: '_locales/**', to: DST},
          {context: THEME_PATH, from: '*.css', to: DST + CM_PATH},
          ...[
            ['csslint-mod/dist/csslint.js', 'csslint.js', true],
            ['csslint-mod/dist/parserlib.js', 'parserlib.js', true],
            ['stylelint-bundle', 'stylelint.js'],
            ['stylus-lang-bundle/dist/stylus-lang-bundle.min.js', 'stylus-lang.js', 0, patchStylus],
          ].flatMap(([npm, to, mod, patch]) => [{
            transform: mod
              ? transESM2var
              : transSourceMap.bind({map: DEV && `${to}.map`, patch}),
            from: (npm = require.resolve(npm)),
            to: (to = DST + JS + to),
            info: {minimized: !mod},
          }, DEV && !mod && {
            from: npm + '.map',
            to: to + '.map',
          }].filter(Boolean)),
        ],
      }),
    ].filter(Boolean),
    resolve: RESOLVE_VIA_SHIM,
  }),

  MV3 && augment({
    entry: `@/${PAGE_BG}`,
    plugins: [
      new RawEnvPlugin({
        ENTRY: 'sw',
        IS_BG: true,
      }, {
        KEEP_ALIVE: 'global.keepAlive',
      }),
      ...addWrapper(),
    ],
    resolve: RESOLVE_VIA_SHIM,
  }),

  MV3 && augment({
    entry: `@/${OFFSCREEN}`,
    output: {
      filename: JS + '[name].js',
    },
    plugins: [
      new RawEnvPlugin({ENTRY: OFFSCREEN}),
      ...addWrapper(INTRO_ALIASES),
      new rspack.HtmlRspackPlugin({
        chunks: [OFFSCREEN],
        filename: OFFSCREEN + '.html',
        scriptLoading: 'blocking',
        templateContent: '',
        minify: true,
      }),
    ],
    resolve: RESOLVE_VIA_SHIM,
  }),

  MV3 && augment(OUTPUT_MODULE, augment({
    entry: '@/js/' + GET_CLIENT_DATA,
    output: {path: DST + JS},
  })),

  MV3 && makeLibrary('db-to-cloud/lib/drive/webdav', 'webdav'),

  makeContentScript('apply.js'),
  makeContentScript('hook-uso.js'),
  MV3 && makeContentScript('hook-uso-page-mv3.js'),
  makeLibrary('@/js/worker', undefined, {ENTRY: 'worker'}),
  makeLibrary({less: 'less/lib/less-browser/bootstrap'}, 'less'),
].filter(Boolean);
