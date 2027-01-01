'use strict';

const path = require('path');
const {rspack} = require('@rspack/core');
const {BUILD, DEV, MV3, SRC, CM_PACKAGE_PATH, nukeHtmlSpaces, getBrowserlist, getInlinedConsts} =
  require('./util');
const {RawEnvPlugin} = require('./wp-raw-patch-plugin');
const {CSS, DST, JS, SHIM, VARS, RAW_VARS, SEP_ESC, SRC_ESC} = require('./webpack.vars');
const patchCodemirror = require('./wp-patch-codemirror');
const patchLESS = require('./wp-patch-less');
const minimizer = !DEV ? require('./wp-minimizer.js') : [];

const MAX_CHUNKNAME_LEN = 24; // in Windows, path+name is limited to 260 chars
const sharedPlugins = [
  new rspack.DefinePlugin(getInlinedConsts({
    $: 'document.querySelector',
    $$: 'document.querySelectorAll',
    $id: 'document.getElementById',
    $tag: 'document.createElement',
  }, {define: true})),
  (MV3 || BUILD === 'firefox') && new rspack.NormalModuleReplacementPlugin(
    /(scrollbar-chrome-dark|transition-suppressor)\.css$/,
    'data:text/css,'
  ),
];
const patchCJS = {
  loader: './tools/wp-cjs-to-esm-loader.js',
  type: 'javascript/auto',
  test: new RegExp(`/node_modules/(${[
    '@eight04/',
    'db-to-cloud',
    '.*?universal-base64',
    'usercss-meta',
    'webext-launch-web-auth-flow',
  ].join('|')})`.replaceAll('/', SEP_ESC)),
};
const patchLZString = {
  loader: './tools/wp-lzstring-loader.js',
  test: require.resolve('lz-string-unsafe'),
};
/** @type {import('@rspack/core').RuleSetRule[]} */
const moduleRules = [
  {
    test: /\.css$/,
    exclude: /[\\/]node_modules/,
    type: 'css/auto',
    loader: 'postcss-loader',
  },
  {
    test: /[\\/]node_modules.*\.css$/,
    type: 'css/auto',
    loader: 'builtin:lightningcss-loader',
    // ❗ Must be present even if empty to enable automatic syntax downgrade using `targets`
    options: /**@type{import('@rspack/core').LightningcssLoaderOptions}*/({}),
  },
  {
    test: /\.(png|svg|jpe?g|gif|ttf)$/i,
    type: 'asset/resource',
  },
  !MV3 && {
    test: /\.m?js(\?.*)?$/,
    exclude: [CM_PACKAGE_PATH], // speedup: excluding known ES5 or ES6 libraries
    loader: 'builtin:swc-loader',
    options: {jsc: {loose: true}},
    // resolve: {fullySpecified: false},
  },
  {
    loader: 'html-loader',
    // eslint-disable-next-line secure-coding/no-redos-vulnerable-regex
    test: new RegExp(SRC_ESC + String.raw`.*[/\\].*\.html$`),
    options: {
      sources: false, // false = keep the source as-is
      minimize: false, // false = use our preprocessor
      preprocessor: nukeHtmlSpaces,
    },
  },
  patchCJS,
  patchLZString,
  ...patchCodemirror,
  ...patchLESS,
].filter(Boolean);

const getBaseConfig = ({vars} = {}) => /** @type {import('@rspack/core').Configuration} */({
  mode: DEV ? 'development' : 'production',
  target: 'browserslist:' + getBrowserlist(),
  output: {
    path: DST,
    filename: '[name].js',
    publicPath: '/',
    iife: false,
    assetModuleFilename: m => m.filename.split('src/')[1] || m,
    chunkFilename: getChunkFileName.bind([JS, '.js']),
    cssChunkFilename: getChunkFileName.bind([CSS, '.css']),
    cssFilename: CSS + '[name].css',
  },
  module: {
    noParse: /[\\/](stylelint|stylus-lang-bundle|less|parserlib|csslint|jsonlint)(\.min)?\.js$/,
    parser: {
      'javascript/auto': {node: false},
      'javascript/esm': {node: false},
      'css/auto': {url: false},
    },
    rules: moduleRules,
  },
  node: {
    global: false,
  },
  optimization: {
    chunkIds: 'named',
    concatenateModules: true, // makes DEV code run faster
    inlineExports: true, // to match prod in dev
    mangleExports: false,
    minimizer,
  },
  resolve: {
    alias: {
      '@': SRC,
    },
    cache: true,
    fallback: {
      'fs': SHIM + 'null.js',
      'path': SHIM + 'path.js',
      'url': SHIM + 'url.js',
    },
  },
  performance: {
    maxAssetSize: 1e6,
    maxEntrypointSize: 1e6,
  },
  plugins: [
    ...sharedPlugins,
    vars && new RawEnvPlugin(...vars),
  ],
});

function getChunkFileName({chunk}) {
  let res = (chunk.name || chunk.id)
    .replace(/src[-_]|(?<=^|[-_/])(css|js(?=\W)|js_(color|dlg)|vendor.*?_.+?_)|_js$/g, '')
    .replace(/node_modules(.+?node_modules)?/g, '')
    .replace(/^[-_]+|[-_]+$|(?<=[-_])[-_]+/g, '')
    .replace(/[-_](css|js)(?=$|[-_])/g, '');
  if (res.length > MAX_CHUNKNAME_LEN) {
    res = res.slice(0, MAX_CHUNKNAME_LEN).replace(/[-_][a-z]{0,2}$/, '');
  }
  res = this[0] + res.replaceAll('_', '-') + this[1];
  return res;
}

/**
 * @param {import('@rspack/core').Configuration} ovr
 * @param {import('@rspack/core').Configuration} [base]
 * @param {{}} [vars]
 * @return {import('@rspack/core').Configuration}
 */
function augment(ovr, base, vars) {
  if (!ovr) {
    return base;
  }
  if (!base) {
    let {entry} = ovr;
    if (typeof entry === 'string' ? entry = [entry] : Array.isArray(entry)) {
      ovr.entry = Object.fromEntries(entry.map(e => [path.basename(e, '.js'), e]));
    }
    entry = Object.keys(ovr.entry);
    // if (+process.env.REPORT) {
    //   (ovr.plugins || (ovr.plugins = [])).push(
    //     new BundleAnalyzerPlugin({
    //       analyzerMode: 'static',
    //       openAnalyzer: false,
    //       reportFilename: DST + (entry.length > 1 ? '' : '.' + entry[0]) + '.report.html',
    //     })
    //   );
    // }
    const mSrc = /@\/(content)?/.exec(Object.values(ovr.entry));
    if (mSrc)
      vars = [{...VARS, ...vars}, {...RAW_VARS}];
    base = getBaseConfig({entry: entry.join('-'), vars});
    base.devtool = DEV && (mSrc?.[1] ? 'inline-source-map' : 'source-map');
  } else {
    base = {...base};
  }
  for (const k in ovr) {
    const o = ovr[k];
    const b = base[k];
    base[k] = o && typeof o === 'object' && b && typeof b === 'object'
      ? Array.isArray(o) && Array.isArray(b) ? [...b, ...o] : augment(o, b)
      : o;
  }
  return base;
}

module.exports = augment;
