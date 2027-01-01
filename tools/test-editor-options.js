'use strict';

const assert = require('node:assert/strict');
const {describe, test} = require('node:test');
globalThis.__ ??= {MV3: true};
const {formatEditorOptions, parseEditorOptions} = require('@/edit/advanced-options');
const {deepMerge} = require('@/js/util');

describe('advanced editor options', () => {
  test('shows sorted active options without source text, callbacks or regular expressions', () => {
    const options = {
      value: 'body {}',
      lineNumberFormatter: n => n,
      undoDepth: 1000,
      specialChars: /x/,
      highlightSelectionMatches: {delay: 0, onUpdate() {}, showToken: /x/},
      gutters: ['CodeMirror-linenumbers'],
      lineWiseCopyCut: true,
    };
    const shown = JSON.parse(formatEditorOptions(options));
    assert.deepEqual(Object.keys(shown), [
      'gutters', 'highlightSelectionMatches', 'lineWiseCopyCut', 'undoDepth',
    ]);
    assert.deepEqual(shown.highlightSelectionMatches, {delay: 0});
    assert.equal(options.value, 'body {}');
  });

  test('round trips non-boolean, nested and custom options as data', () => {
    const options = {
      lineWiseCopyCut: false,
      undoDepth: 300,
      allowDropFileTypes: ['text/css'],
      hintOptions: {completeSingle: false},
      lineSeparator: null,
      customOption: '() => true',
    };
    assert.deepEqual(parseEditorOptions(JSON.stringify(options)), options);
    assert.deepEqual(parseEditorOptions('{}'), {});
  });

  test('rejects malformed or non-object JSON and reserved merge keys', () => {
    for (const text of [
      '{', '[]', 'null', 'true', '1', '"hello"', '{"test": () => true}',
      '{"extraKeys":{"__proto__":{}}}', '{"custom":[{"constructor":{}}]}',
    ]) {
      assert.equal(parseEditorOptions(text), undefined, text);
    }
  });

  test('permits object settings in place of boolean defaults and keeps nested defaults', () => {
    const defaults = {matchBrackets: true, styleActiveLine: {nonEmpty: true}};
    const options = {matchBrackets: {strict: true}, styleActiveLine: {custom: 2}};
    deepMerge(options, defaults);
    assert.deepEqual(defaults, {
      matchBrackets: {strict: true},
      styleActiveLine: {nonEmpty: true, custom: 2},
    });
  });
});
