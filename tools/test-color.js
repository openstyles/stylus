'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {test} = require('node:test');

(async () => {
  const src = path.join(__dirname, '../src/js');
  const source = fs.readFileSync(path.join(src, 'color/color-converter.js'), 'utf8')
    .replace("'@/js/consts'", JSON.stringify(pathToFileURL(path.join(src, 'consts.js')).href));
  const {default: Color} = await import(
    `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

  test('modern hsl/hwb accept plain numbers for saturation/lightness', () => {
    for (const [input, expected] of [
      ['hsl(200 50 50)', 'hsl(200 50 50)'],
      ['hsl(200 50% 50 / .5)', 'hsl(200 50% 50 / 0.5)'],
      ['hwb(200 10 20)', 'hwb(200 10 20)'],
    ]) {
      const color = Color.parse(input);
      assert.ok(color, input);
      assert.equal(color.toString(), expected);
    }
    const rgb = str => {
      const {x, y, z} = Color.parse(str).to(2/*COLOR_RGB*/);
      return [x, y, z].map(Math.round);
    };
    assert.deepEqual(rgb('hsl(200 50 50)'), rgb('hsl(200 50% 50%)'));
    assert.deepEqual(rgb('hwb(200 10 20)'), rgb('hwb(200 10% 20%)'));
  });

  test('legacy comma-separated hsl still requires percentages', () => {
    assert.equal(Color.parse('hsl(200, 50, 50)'), undefined);
    assert.equal(Color.parse('hsl(200, 50%, 50%)').toString(), 'hsl(200, 50%, 50%)');
  });

  test('hue units', () => {
    for (const [input, expected] of [
      ['hsl(200deg 50% 50%)', 'hsl(200 50% 50%)'],
      ['hsl(200deg, 50%, 50%)', 'hsl(200, 50%, 50%)'],
      ['hsl(100grad 50% 50%)', 'hsl(90 50% 50%)'],
      ['hsl(.5turn 50% 50%)', 'hsl(180 50% 50%)'],
    ]) {
      const color = Color.parse(input);
      assert.ok(color, input);
      assert.equal(color.toString(), expected);
    }
  });

  test('none stays in its own component', () => {
    assert.equal(Color.parse('hsl(0 none 50%)').toString(), 'hsl(0 none 50%)');
    assert.equal(Color.parse('hsl(10 20% none)').toString(), 'hsl(10 20% none)');
    assert.equal(Color.parse('hwb(none 10% 20%)').toString(), 'hwb(none 10% 20%)');
  });

  test('converting to another format writes valid css', () => {
    const conv = (str, type) => Color.parse(str).toString(type, {round: true});
    assert.equal(conv('hsl(200, 50%, 50%)', 2), 'rgb(64, 149, 191)');
    assert.equal(conv('hsl(200 50% 50%)', 2), 'rgb(64 149 191)');
    assert.equal(conv('rgb(64, 149, 191)', 3), 'hsl(200, 50%, 50%)');
    assert.equal(conv('rgb(25%, 50%, 75%)', 3), 'hsl(210, 50%, 50%)');
    assert.equal(conv('rgb(64, 149, 191)', 4), 'hwb(200, 25%, 25%)');
    assert.equal(conv('#4095bf', 3), 'hsl(200 50% 50%)');
    assert.equal(conv('hsl(none 50% 50%)', 2), 'rgb(191 64 64)');
    // same format keeps the original flags
    assert.equal(conv('rgb(25%, 50%, 75%)', 2), 'rgb(25%, 50%, 75%)');
  });

  test('picker round trip through HSV', () => {
    const pick = (str, type) => Color.parse(str).toHSV().to(type).toString(type, {round: true});
    assert.equal(pick('hsl(200, 50%, 50%)', 2), 'rgb(64, 149, 191)');
    assert.equal(pick('hsl(200, 50%, 50%)', 3), 'hsl(200, 50%, 50%)');
    assert.equal(pick('rgb(25%, 50%, 75%)', 2), 'rgb(25%, 50%, 75%)');
    assert.equal(pick('rgb(64, 149, 191)', 3), 'hsl(200, 50%, 50%)');
  });

  const asDataUrl = js => `data:text/javascript;base64,${Buffer.from(js).toString('base64')}`;
  const cmStub = asDataUrl(
    'export const CodeMirror = {' +
    ' defineOption(_, __, fn) { globalThis.__cmColorInit = fn; },' +
    ' changeEnd(c) { return c.to; },' +
    '};'
  );
  const uaStub = asDataUrl('export const CHROME = 130; export const FIREFOX = 130;');
  const cpStub = asDataUrl('export default () => ({});');
  const colorViewSource = fs.readFileSync(path.join(src, 'color/color-view.js'), 'utf8')
    .replace("'@/cm'", JSON.stringify(cmStub))
    .replace("'@/js/consts'", JSON.stringify(pathToFileURL(path.join(src, 'consts.js')).href))
    .replace("'@/js/ua'", JSON.stringify(uaStub))
    .replace("'./color-converter'", JSON.stringify(asDataUrl(source)))
    .replace("'./color-picker'", JSON.stringify(cpStub));
  globalThis.__ ??= {MV3: true};
  await import(asDataUrl(colorViewSource));

  function makeMockCm(lines) {
    const handlers = {};
    const swatchElsByLine = lines.map(() => []);
    const lh = lines.map((l, idx) => ({
      text: l.text,
      styles: l.styles,
      markedSpans: l.markedSpans || [],
      viewText: {getElementsByClassName: () => swatchElsByLine[idx]},
    }));
    return {
      state: {highlight: {}},
      display: {
        viewFrom: 0,
        viewTo: lh.length,
        cachedTextHeight: 16,
        lastWrapHeight: 400,
        view: lh.map(line => ({size: 1, text: line.viewText})),
      },
      doc: {size: lh.length, highlightFrontier: lh.length},
      options: {workTime: 1000},
      on(k, fn) { handlers[k] = fn; },
      off() {},
      startOperation() { this.curOp = true; },
      endOperation() { this.curOp = false; },
      eachLine(from, to, cb) { for (let i = from; i < to; i++) cb(lh[i]); },
      getAllMarks() { return []; },
      markText(from, to, marker) {
        const span = {from: from.ch, to: to.ch, marker};
        const domEl = {style: marker.css, title: marker.attributes ? marker.attributes.title : ''};
        swatchElsByLine[from.line].push(domEl);
        marker.clear = () => {
          const i = lh[from.line].markedSpans.indexOf(span);
          if (i >= 0) lh[from.line].markedSpans.splice(i, 1);
          const d = swatchElsByLine[from.line].indexOf(domEl);
          if (d >= 0) swatchElsByLine[from.line].splice(d, 1);
        };
        lh[from.line].markedSpans.push(span);
        return marker;
      },
      _handlers: handlers,
      _lines: lh,
      _swatchEls: swatchElsByLine,
    };
  }

  test('updating or removing a swatch does not leak spanState to later colors', () => {
    const baseStyles = [
      1, 5, 'property', 6, null, 7, null, 10, 'keyword', 11, null, 12, null,
      22, 'property', 23, null, 24, null, 28, 'keyword', 29, null,
    ];
    const cm1 = makeMockCm([{text: 'color: red; background: blue;', styles: baseStyles}]);
    globalThis.__cmColorInit(cm1, {popup: {}});
    cm1._lines[0].markedSpans.pop();
    cm1._lines[0].text = 'color: tan; background: blue;';
    cm1._handlers.changes(cm1, [{from: {line: 0, ch: 7}, to: {line: 0, ch: 29}}]);
    assert.deepEqual(
      cm1._lines[0].markedSpans.map(s => [s.from, s.marker.color]),
      [[7, 'tan'], [24, 'blue']]
    );

    const cm2 = makeMockCm([{text: 'color: red; background: blue;', styles: baseStyles}]);
    globalThis.__cmColorInit(cm2, {popup: {}});
    cm2._lines[0].markedSpans.pop();
    cm2._lines[0].text = 'color: #11; background: blue;';
    cm2._lines[0].styles = [
      1, 5, 'property', 6, null, 7, null, 10, 'atom', 11, null, 12, null,
      22, 'property', 23, null, 24, null, 28, 'keyword', 29, null,
    ];
    cm2._handlers.changes(cm2, [{from: {line: 0, ch: 7}, to: {line: 0, ch: 29}}]);
    assert.deepEqual(
      cm2._lines[0].markedSpans.map(s => [s.from, s.marker.color]),
      [[24, 'blue']]
    );
  });

  test('funcType does not leak from rgb() into modern color functions', () => {
    const cm = makeMockCm([{
      text: 'background: linear-gradient(rgb(1, 2, 3), oklch(0.7 0.1 180));',
      styles: [
        1, 10, 'property', 11, null, 12, null, 27, 'variable callee', 28, null,
        31, 'variable callee', 40, null, 41, null, 42, null, 47, 'variable callee',
        61, null, 62, null,
      ],
    }]);
    globalThis.__cmColorInit(cm, {popup: {}});
    assert.equal(cm._lines[0].markedSpans.length, 2);
    assert.equal(cm._lines[0].markedSpans[0].marker.attributes, false);
    assert.ok(cm._lines[0].markedSpans[1].marker.attributes);
  });

  test('repaint index ignores non-swatch markers on the line', () => {
    const cm = makeMockCm([{
      text: 'color: red;',
      styles: [1, 5, 'property', 6, null, 7, null, 10, 'keyword', 11, null],
      markedSpans: [{from: 0, to: 5, marker: {className: 'CodeMirror-matchingbracket'}}],
    }]);
    globalThis.__cmColorInit(cm, {popup: {}});
    cm._lines[0].text = 'color: tan;';
    cm._handlers.changes(cm, [{from: {line: 0, ch: 7}, to: {line: 0, ch: 10}}]);
    assert.match(cm._swatchEls[0][0].style, /:tan$/);
  });
})();
