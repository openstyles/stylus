'use strict';

const assert = require('node:assert/strict');
const {describe, test} = require('node:test');
globalThis.__ ??= {MV3: true};
const {editorOptions, updateEditorOptions} = require('@/edit/advanced-options');

describe('advanced editor options', () => {
  const other = {undoDepth: 500, hintOptions: {completeSingle: false}};
  const before = {...other, spellcheck: true};
  test('keeps the CodeMirror default until the user opts in', () => {
    assert.deepEqual(editorOptions({}), {});
    assert.deepEqual(editorOptions(before), {spellcheck: true});
  });
  test('edits several options together and preserves other overrides', () => {
    const values = {lineWiseCopyCut: false, pasteLinesPerSelection: false, dragDrop: true};
    const updated = updateEditorOptions(before, JSON.stringify(values));
    assert.deepEqual(updated, {...other, ...values});
    assert.deepEqual(editorOptions(updated), values);
    assert.deepEqual(updateEditorOptions(updated, '{}'), other);
    assert.deepEqual(before, {...other, spellcheck: true});
  });
  test('rejects invalid input as a whole without changing any settings', () => {
    for (const text of [
      '{', '[]', 'null', 'true', '1', '"hello"', '{"lineWiseCopyCut":"false"}',
      '{"lineWiseCopyCut":false,"dragDrop":null}', '{"spellcheck":0}',
      '{"unknown":true}', '{"lineWrapping":true}', '{"readOnly":true}',
    ]) {
      assert.equal(updateEditorOptions(before, text), undefined, text);
      assert.deepEqual(before, {...other, spellcheck: true});
    }
  });
});
