'use strict';

const assert = require('node:assert/strict');
const {describe, test} = require('node:test');

describe('import backup', () => {
  const make = (id, name) => ({id, name, _id: 'uuid-' + name, sections: [{code: name}]});

  /** @returns {Promise<string[]>} names of the resulting styles, the index is the style id */
  async function importInto(oldStyles, backup, {mock}) {
    const db = [];
    for (const s of oldStyles) db[s.id] = s;
    const el = {on() {}, dataset: {}};
    const done = Promise.withResolvers();
    for (const [name, exports] of Object.entries({
      '@/js/chrome-sync': {getLZValues: async () => ({})},
      '@/js/dom': {$create() {}, $toggleDataset() {}},
      '@/js/dom-util': {
        animateElement() {},
        messageBox: {alert: done.reject, show: async () => done.resolve() || {}},
      },
      '@/js/msg-api': {
        API: {
          styles: {
            getAll: async () => oldStyles.slice(),
            getOrder: async () => ({}),
            // same as IndexedDB's `put` with autoIncrement
            importMany: async items => items.map(s => ({style: (db[s.id ??= db.length] = s)})),
            setOrder() {},
          },
        },
      },
      '@/js/prefs': {__defaults: {}, __values: {}},
      '@/js/ua': {MOBILE: false},
      '../src/manage/util.js': {queue: {styles: new Map()}},
    })) mock.module(name, {exports});
    Object.assign(globalThis, {
      __: {MV3: true},
      $: () => null,
      $id: () => el,
      $tag: () => ({append() {}, remove() {}}),
      chrome: {i18n: {getMessage: String}},
      document: {body: {}},
      scrollTo() {},
      FileReader: class {
        readAsText(file) {
          this.result = file.text;
          this.onloadend();
        }
      },
    });
    delete require.cache[require.resolve('../src/manage/import-export.js')];
    require('../src/manage/import-export.js');
    globalThis.document.body.ondrop({
      dataTransfer: {files: [{text: JSON.stringify(backup)}]},
      preventDefault() {},
    });
    await done.promise;
    return Array.from(db, s => s?.name);
  }

  test('new id does not clash with ids in the backup', async ctx => {
    assert.deepEqual(
      await importInto([make(1, 'own')], [make(1, 'a'), make(2, 'b')], ctx),
      [undefined, 'own', 'b', 'a']);
  });

  test('style known by UUID keeps its local id', async ctx => {
    assert.deepEqual(
      await importInto([make(1, 'own'), make(2, 'a')], [{...make(1, 'a'), url: 'new'}], ctx),
      [undefined, 'own', 'a']);
  });
});
