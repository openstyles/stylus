'use strict';

const assert = require('node:assert/strict');
const {describe, test} = require('node:test');
const {setTimeout} = require('node:timers/promises');

describe('inline search in popup', () => {
  const entries = (f, cats) => cats.map((c, i) => ({c, f, i: f + '-' + i, n: f, t: -i}));
  const INDEXES = {
    uso: entries('uso', ['last.fm', 'twitch', 'twitter', 'youtube']),
    usw: {
      data: entries('usw',
        ['co.uk', 'example.co.uk', 'foo.bar.net', 'twitch.tv', 'www.twitch.tv', 'youtube.com']),
    },
  };
  /** Stands for any DOM element: all props are writable, callable, chainable */
  const stub = () => new Proxy(() => {}, {
    get: (obj, key) => key === Symbol.toPrimitive ? () => 0
      : key in obj ? obj[key]
        : (obj[key] = stub()),
    apply: stub,
  });

  async function search(url, firstIndex, {mock}, text) {
    const elQuery = stub();
    let shown = [];
    let usoDone, uswDone;
    const styleFinder = {};
    const template = stub();
    template.searchResult.className = 'search-result';
    template.searchResult.cloneNode = () => shown[shown.push(stub()) - 1];
    const indexing = {
      uso: new Promise(resolve => { usoDone = () => resolve(JSON.stringify(INDEXES.uso)); }),
      usw: new Promise(resolve => { uswDone = () => resolve(JSON.stringify(INDEXES.usw)); }),
    };
    for (const [name, exports] of Object.entries({
      '@/js/dom': {$create: stub, $rootCL: stub(), $toggleDataset() {}},
      '@/js/dom-prefs': {setupLivePrefs() {}},
      '@/js/dom-util': {showSpinner() {}},
      '@/js/localization': {breakWord: String, formatDate: String, template},
      '@/js/msg': {onConnect: {}},
      '@/js/msg-api': {
        API: {
          styles: {getRemoteInfo: async () => ({})},
          util: {download: (_, {port}) => indexing[port]},
        },
      },
      '@/js/prefs': {__values: {'popup.findSort': 't'}},
      '@/js/urls': {usoaRaw: []},
      '../src/popup/index.js': {tabUrl: url, tabUrlSupported: true},
      '../src/popup/events.js': {styleFinder},
      '../src/popup/search.css': {},
    })) mock.module(name, {exports});
    Object.assign(globalThis, {
      __: {MV3: true, TEST: true},
      chrome: {i18n: {getMessage: String}},
      $: stub,
      $$: () => [stub(), stub()],
      $id: id => id === 'search-query' ? elQuery : stub(),
      document: stub(),
      window: stub(),
      location: {protocol: 'chrome-extension:'},
    });
    delete require.cache[require.resolve('../src/popup/search.js')];
    require('../src/popup/search.js');
    styleFinder.inline();
    const [first, second] = firstIndex === 'uso' ? [usoDone, uswDone] : [uswDone, usoDone];
    first();
    await setTimeout();
    shown = [];
    second();
    await setTimeout();
    if (text) {
      shown = [];
      elQuery.oninput.call({value: text});
      await setTimeout();
    }
    return shown.map(el => el._result.c);
  }

  for (const [url, expected] of [
    ['https://www.twitch.tv/', ['twitch', 'twitch.tv', 'www.twitch.tv']],
    ['https://www.youtube.com/', ['youtube', 'youtube.com']],
    ['https://music.youtube.com/', ['youtube', 'youtube.com']],
    ['https://foo.bar.net/', ['foo.bar.net']],
    ['https://www.example.co.uk/', ['example.co.uk']],
    ['https://www.last.fm/', ['last.fm']],
  ]) {
    for (const firstIndex of ['uso', 'usw']) {
      test(`${url} when ${firstIndex} index is loaded first`, async ctx => {
        assert.deepEqual(await search(url, firstIndex, ctx), expected);
      });
    }
  }

  test('typed text filters the results by name', async ctx => {
    assert.deepEqual(await search('https://www.twitch.tv/', 'uso', ctx, 'usw'),
      ['twitch.tv', 'www.twitch.tv']);
  });
});
