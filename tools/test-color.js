'use strict';

const assert = require('node:assert/strict');
const {describe, mock, test} = require('node:test');
const {COLOR_RGB, COLOR_HEX, COLOR_HSL} = require('@/js/consts');

describe('color-converter', () => {
  const Color = require('@/js/color/color-converter').default;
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
      const {x, y, z} = Color.parse(str).to(COLOR_RGB);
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

  test('hwb is gray when whiteness + blackness is 100% or more', () => {
    const conv = (str, type) => Color.parse(str).toString(type, {round: true});
    for (const [input, hex, hsl] of [
      ['hwb(0 80% 60%)', '#929292', 'hsl(0 0% 57%)'],
      ['hwb(120 60% 60%)', '#808080', 'hsl(120 0% 50%)'],
      ['hwb(200 100% 100%)', '#808080', 'hsl(200 0% 50%)'],
      ['hwb(200 40% 60%)', '#666', 'hsl(200 0% 40%)'],
      ['hwb(200 0% 100%)', '#000', 'hsl(200 0% 0%)'],
      ['hwb(200 100% 0%)', '#fff', 'hsl(200 0% 100%)'],
    ]) {
      assert.equal(conv(input, COLOR_HEX), hex);
      assert.equal(conv(input, COLOR_HSL), hsl);
    }
  });

  test('hex letter case', () => {
    const conv = (str, hexUppercase) => Color.parse(str).toString(COLOR_HEX, {hexUppercase});
    for (const upper of ['#0A0A0A', '#2C3E50', '#1A2B3C', '#ABC', '#0000000A', '#123456']) {
      const lower = upper.toLowerCase();
      assert.equal(conv(lower, 1), upper);
      assert.equal(conv(upper, 0), lower);
      assert.equal(conv(upper, 2/*HEX_RETAIN_CASE*/), upper);
      assert.equal(conv(lower, 2/*HEX_RETAIN_CASE*/), lower);
    }
  });

  test('picker round trip through HSV', () => {
    const pick = (str, type) => Color.parse(str).toHSV().to(type).toString(type, {round: true});
    assert.equal(pick('hsl(200, 50%, 50%)', 2), 'rgb(64, 149, 191)');
    assert.equal(pick('hsl(200, 50%, 50%)', 3), 'hsl(200, 50%, 50%)');
    assert.equal(pick('rgb(25%, 50%, 75%)', 2), 'rgb(25%, 50%, 75%)');
    assert.equal(pick('rgb(64, 149, 191)', 3), 'hsl(200, 50%, 50%)');
  });
});

describe('color-view', async () => {
  let initColorView;
  mock.module('@/cm', {
    exports: {
      CodeMirror: {
        defineOption: (_, __, fn) => { initColorView = fn; },
        changeEnd: c => c.to,
      },
    },
  });
  mock.module('@/js/ua', {exports: {CHROME: 130, FIREFOX: 130}});
  mock.module('@/js/color/color-picker', {exports: {default: () => ({})}});
  globalThis.__ ??= {MV3: true};
  await import('@/js/color/color-view');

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
    initColorView(cm1, {popup: {}});
    cm1._lines[0].markedSpans.pop();
    cm1._lines[0].text = 'color: tan; background: blue;';
    cm1._handlers.changes(cm1, [{from: {line: 0, ch: 7}, to: {line: 0, ch: 29}}]);
    assert.deepEqual(
      cm1._lines[0].markedSpans.map(s => [s.from, s.marker.color]),
      [[7, 'tan'], [24, 'blue']]
    );

    const cm2 = makeMockCm([{text: 'color: red; background: blue;', styles: baseStyles}]);
    initColorView(cm2, {popup: {}});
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
    initColorView(cm, {popup: {}});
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
    initColorView(cm, {popup: {}});
    cm._lines[0].text = 'color: tan;';
    cm._handlers.changes(cm, [{from: {line: 0, ch: 7}, to: {line: 0, ch: 10}}]);
    assert.match(cm._swatchEls[0][0].style, /:tan$/);
  });

  /** Runs `worker` the way CodeMirror runs its background highlighter */
  async function highlight(cm, worker) {
    cm.state.highlight.set(0, worker);
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  const RED = {
    text: 'color: red;',
    styles: [1, 5, 'property', 6, null, 7, null, 10, 'keyword', 11, null],
    commented: [1, 11, 'comment'],
  };
  const getColors = cm => cm._lines.map(l => l.markedSpans.map(s => s.marker.color).join());

  test('first line below the viewport gets a swatch when the editor opens', async () => {
    const cm = makeMockCm([RED, {text: RED.text}, {text: RED.text}]);
    cm.display.viewTo = cm.doc.highlightFrontier = 1;
    initColorView(cm, {popup: {}});
    await highlight(cm, () => {
      for (const line of cm._lines) line.styles = RED.styles;
      cm.doc.highlightFrontier = cm.doc.size;
    });
    assert.deepEqual(getColors(cm), ['red', 'red', 'red']);
  });

  test('toggling a comment updates swatches in the lines inside it', async () => {
    const cm = makeMockCm([{text: '', styles: [1]}, RED, RED, {text: '', styles: [1]}]);
    initColorView(cm, {popup: {}});
    assert.deepEqual(getColors(cm), ['', 'red', 'red', '']);
    for (const [text, styles, expected] of [
      ['/*', RED.commented, ['', '', '', '']],
      ['', RED.styles, ['', 'red', 'red', '']],
    ]) {
      cm._lines[0].text = text;
      cm._handlers.changes(cm, [{from: {line: 0, ch: 0}, to: {line: 0, ch: text.length}}]);
      cm.doc.highlightFrontier = 0;
      await highlight(cm, () => {
        cm._lines[1].styles = cm._lines[2].styles = styles;
        cm.doc.highlightFrontier = cm.doc.size;
      });
      assert.deepEqual(getColors(cm), expected);
    }
  });
});
