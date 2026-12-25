'use strict';

const assert = require('node:assert/strict');
const {mock, test} = require('node:test');

test('remote id of installed styles matches the inline search index', () => {
  globalThis.__ ??= {MV3: true};
  globalThis.chrome = {runtime: {id: 'id', getURL: () => 'chrome-extension://id/'}};
  for (const [name, exports] of Object.entries({
    'broadcast': {broadcast() {}},
    'broadcast-injector-config': {default() {}},
    'common': {uuidIndex: {addCustom() {}}},
    'db': {prefsDB: {}},
    'sync-manager': {},
    'style-manager/cache': {updateSections() {}},
  })) mock.module(`../src/background/${name}.js`, {exports});
  const {calcRemoteId} = require('../src/background/style-manager/util.js');
  const usoa = 'https://cdn.jsdelivr.net/gh/uso-archive/data@flomaster/data/usercss/123.user.css';
  const md5Url = 'https://update.userstyles.org/123.md5';
  assert.deepEqual(calcRemoteId({md5Url}), ['uso-123', false]);
  assert.deepEqual(calcRemoteId({updateUrl: usoa}), ['uso-123', false]);
  assert.equal(calcRemoteId({updateUrl: 'https://example.com/123.user.css'}), '');
});
