'use strict';

const assert = require('node:assert/strict');
const {describe, test} = require('node:test');
const beautify = require('../src/vendor-overwrites/beautify/beautify-css-mod.js').default;
const less = require('less');

describe('beautify-css-mod', () => {
  const cases = [
    ['nested :not', 'table{tr:not(:nth-child(2), :last-child){display:none}}',
      'tr:not(:nth-child(2), :last-child)'],
    ['conditional rule',
      '@supports(display:grid){a:-webkit-any(:hover, :active, :focus){color:red}}',
      'a:-webkit-any(:hover, :active, :focus)'],
    ['UserCSS document rule',
      '@-moz-document domain("example.com"){.a{.b:is(:hover, :focus){color:red}}}',
      '.b:is(:hover, :focus)'],
    ['nested functions', '.a{.b:is(:not(:hover, :focus), :has(> .c)){color:red}}',
      '.b:is(:not(:hover, :focus), :has(> .c))'],
    ['pseudo-element', '.a{.b:where(:hover, :focus)::before{content:"text"}}',
      '.b:where(:hover, :focus)::before'],
    ['quoted terminator', '.a{.b:is(:hover, :focus[title=";"]){color:red}}',
      '.b:is(:hover, :focus[title=";"])'],
    ['quoted closing brace', '.a{.b:is(:hover, :focus[title="}"]){color:red}}',
      '.b:is(:hover, :focus[title="}"])'],
    ['quoted parenthesis', '.a{.b:is(:hover, :focus[title=")"]){color:red}}',
      '.b:is(:hover, :focus[title=")"])'],
    ['comment terminator', '.a{.b:hover/* ; } ) */{color:red}}', '.b:hover'],
    ['escaped terminator', String.raw`.a{.b:is(:hover, :focus[title=\;]){color:red}}`,
      String.raw`.b:is(:hover, :focus[title=\;])`],
    ['escaped parenthesis', String.raw`.a{.b\):is(:hover, :focus){color:red}}`,
      String.raw`.b\):is(:hover, :focus)`],
    ['quoted URL', '.a{background:url("x");.b:is(:hover, :focus){color:red}}',
      '.b:is(:hover, :focus)'],
    ['empty URL', '.a{background:url();.b:is(:hover, :focus){color:red}}',
      '.b:is(:hover, :focus)'],
    ['unquoted URL', '.a{background:url(x);.b:is(:hover, :focus){color:red}}',
      '.b:is(:hover, :focus)'],
    ['descendant pseudo', '.a{.b :is(:hover, :focus){color:red}}',
      '.b :is(:hover, :focus)'],
    ['Sass selector interpolation', '$i:2;.a{:nth-child(#{$i}){color:red}}',
      ':nth-child(#{$i})'],
    ['Less selector interpolation', '@i:2;.a{:nth-child(@{i}){color:red}}',
      ':nth-child(@{i})'],
    ['interpolated selector list', '$suffix:x;.a{:is(.x#{$suffix}, :hover){color:red}}',
      ':is(.x#{$suffix}, :hover)'],
    ['escaped opening parenthesis', String.raw`.a{.b\(:is(:hover, :focus){color:red}}`,
      String.raw`.b\(:is(:hover, :focus)`],
  ];
  for (const [name, css, selector] of cases) {
    test(name, () => {
      const output = beautify(css);
      assert.ok(output.includes(selector), output);
      assert.equal(beautify(output), output, 'formatting must be idempotent');
    });
  }
  test('indented line comments stay above the next rule or declaration', () => {
    const input = [
      '@media screen {',
      '    .a {x:0}',
      '    // next rule',
      '    .b {x:1;',
      '        // next property',
      '        y:2}',
      '}',
    ].join('\n');
    const output = beautify(input);
    assert.ok(output.includes('}\n\n    // next rule\n    .b {'));
    assert.ok(output.includes('x: 1;\n        // next property\n        y: 2'));
    assert.equal(beautify(output), output);
  });

  test('a line comment at column zero stays above the next rule', () => {
    const output = beautify('.a{x:0}\n\n// next rule\n.b{y:1}');
    assert.ok(output.includes('}\n\n// next rule\n.b {'));
  });

  test('trailing line comments stay on the same line', () => {
    const output = beautify('.a {x:0; // property\n} // rule\n.b {y:1}');
    assert.ok(output.includes('x: 0; // property\n} // rule\n.b {'));
  });

  test('unclosed blocks do not add indentation on each run', () => {
    for (const css of ['a{color:red', '@media print{a{color:red}',
      '@-moz-document domain("x"){a{color:red}']) {
      const output = beautify(css);
      assert.ok(!/^\s/.test(output), JSON.stringify(output));
      assert.equal(beautify(output), output);
    }
    const indented = beautify('  a{color:red}');
    assert.ok(indented.startsWith('  a {'), indented);
    assert.equal(beautify(indented), indented);
  });
  test('declarations and string contents', () => {
    const css = '.a{color:var(--color, red);content:"{;})";background:url("data:x;y:z")}';
    const output = beautify(css);
    for (const value of ['color: var(--color, red)', 'content: "{;})"',
      'background: url("data:x;y:z")']) assert.ok(output.includes(value), output);
  });
  test('Less and Sass values', () => {
    for (const css of ['@color:red;.a{color:@color}', '$color:red;.a{color:$color}']) {
      const output = beautify(css);
      assert.ok(output.includes('color: '), output);
      assert.equal(beautify(output), output);
    }
  });
  test('Less selector interpolation compiles unchanged', async () => {
    for (const css of ['@i:2;.a{:nth-child(@{i}){color:red}}',
      '@suffix:x;.a{:is(.x@{suffix}, :hover){color:red}}']) {
      const before = await less.render(css);
      const after = await less.render(beautify(css));
      assert.equal(after.css, before.css);
    }
  });
  test('Stylus {var} interpolation is not a block', () => {
    const stylus = code => beautify(code, {}, true);
    const css = '{selectors} {\n    background-color: rgba(0, 0, 0, 0.2) !important;\n}';
    assert.equal(stylus(css), css);
    assert.equal(stylus('{$sel}:hover,.foo-{name}{color:red}'),
      '{$sel}:hover,\n.foo-{name} {\n    color: red\n}');
    assert.equal(stylus('.a{-webkit-{prop}:red}'), '.a {\n    -webkit-{prop}: red\n}');
    const nested = stylus('i=2;.a{:nth-child({i}){color:red}}');
    assert.ok(nested.includes(':nth-child({i}) {'), nested);
    assert.equal(stylus(nested), nested);
    assert.equal(beautify('.a{b}'), '.a {\n    b\n}', 'only Stylus code is affected');
  });
  test('cursor translation through nested selectors', () => {
    const css = 'table{tr:not(:nth-child(2), :last-child){display:none;}}';
    const tokens = ['last-child', 'display', 'none'];
    const positions = tokens.map(token => ({line: 0, ch: css.indexOf(token) + 2}));
    const output = beautify(css, {translate_positions: positions});
    for (const [i, token] of tokens.entries()) {
      const {line, ch} = positions[i];
      assert.equal(output.split('\n')[line].slice(ch, ch + token.length - 2), token.slice(2));
    }
  });
  test('disabling indent_mozdoc or indent_conditional only affects matching at-rules', () => {
    const css = '@-moz-document domain("x"){.a{color:red;background:blue;}}.b{color:green;}';
    assert.equal(
      beautify(css, {indent_mozdoc: false}),
      [
        '@-moz-document domain("x") {',
        '.a {',
        '    color: red;',
        '    background: blue;',
        '}',
        '}',
        '',
        '.b {',
        '    color: green;',
        '}',
      ].join('\n'));
    assert.equal(
      beautify('@media screen{.a{color:red;}}.b{color:green;}', {indent_conditional: false}),
      [
        '@media screen {',
        '.a {',
        '    color: red;',
        '}',
        '}',
        '',
        '.b {',
        '    color: green;',
        '}',
      ].join('\n'));
    assert.equal(
      beautify('@-moz-document domain("x"){@media screen{.a{color:red;}}}', {
        indent_mozdoc: true,
        indent_conditional: false,
      }),
      [
        '@-moz-document domain("x") {',
        '    @media screen {',
        '    .a {',
        '        color: red;',
        '    }',
        '    }',
        '}',
      ].join('\n'));
    assert.equal(
      beautify('@media(min-width:600px){.a{color:red;}}', {indent_conditional: false}),
      [
        '@media(min-width:600px) {',
        '.a {',
        '    color: red;',
        '}',
        '}',
      ].join('\n'));
    assert.equal(
      beautify('@page{margin:1cm;}', {indent_conditional: false}),
      '@page {\nmargin: 1cm;\n}');
  });
});
