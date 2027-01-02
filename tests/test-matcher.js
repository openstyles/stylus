'use strict';

const assert = require('node:assert/strict');
const {describe, mock, test} = require('node:test');

describe('style inclusions/exclusions', () => {
  globalThis.__ ??= {MV3: true};
  mock.module('@/js/urls', {exports: {ownRoot: 'chrome-extension://id/'}});
  mock.module('../src/background/style-manager/util.js', {exports: {styleMap: new Map()}});
  mock.timers.enable({apis: ['setInterval']});
  const {urlMatchOverride} = require('../src/background/style-manager/matcher.js');
  const check = (rule, expected) => {
    for (const [url, res] of Object.entries(expected))
      assert.equal(urlMatchOverride.call({url}, rule), res, `${rule} on ${url}`);
  };

  test('*. matches the domain itself and its subdomains', () => {
    check('*://*.example.com/*', {
      'https://example.com/': true,
      'https://www.example.com/path?query#hash': true,
      'https://a.b.example.com/': true,
      'https://example.org/': false,
      'https://notexample.com/': false,
      'https://evil.org/www.example.com/': false,
    });
  });

  test('*. matches subdomains with a hyphen', () => {
    check('*://*.example.com/*', {
      'https://my-app.example.com/': true,
      'https://a.my-app.example.com/': true,
      'https://not-example.com/': false,
    });
  });

  test('*. matches the domain itself when it has a hyphen or a port', () => {
    check('*://*.my-site.com/*', {
      'https://my-site.com/': true,
      'https://www.my-site.com/': true,
      'https://not-my-site.com/': false,
    });
    check('*://*.example.com:8080/*', {
      'http://example.com:8080/': true,
      'http://www.example.com:8080/': true,
      'http://example.com/': false,
    });
    check('*://*.example.com:80:80/*', { // not a valid host so `*.` isn't special
      'http://example.com:80:80/': false,
    });
  });

  test('regexp with g/y flag gives the same result each time', () => {
    for (const rule of ['/example/g', '/^https/y']) {
      for (let i = 0; i < 3; i++)
        check(rule, {'https://example.com/': true});
    }
  });
});

describe('matcher cache', () => {
  const {urlMatchOverride, urlMatchSection} =
    require('../src/background/style-manager/matcher.js');
  const url = 'https://example.com/';
  const countCompiled = fn => {
    const {RegExp} = globalThis;
    let num = 0;
    globalThis.RegExp = class extends RegExp {
      constructor(...args) {
        super(...args);
        num++;
      }
    };
    try {
      fn();
    } finally {
      globalThis.RegExp = RegExp;
    }
    return num;
  };
  const matchOverride = rule => urlMatchOverride.call({url}, rule);
  const matchRegexp = (...regexps) => urlMatchSection({url}, {code: 'a {}', regexps});

  test('each expression is compiled once', () => {
    for (const [name, num, fn] of [
      ['regexp()', 1, () => assert.equal(matchRegexp('https://example\\.com/'), true)],
      // both the strict and the sloppy expressions are tried
      ['mismatched regexp()', 2, () => assert.equal(matchRegexp('https://foo\\.com/'), false)],
      ['glob', 1, () => assert.equal(matchOverride('*://cached.example.com/*'), false)],
      ['/regexp/', 1, () => assert.equal(matchOverride('/cached|example/'), true)],
    ]) {
      assert.equal(countCompiled(fn), num, `${name} first time`);
      assert.equal(countCompiled(fn), 0, `${name} second time`);
    }
  });

  test('strict and sloppy expressions are cached separately', () => {
    for (let i = 0; i < 2; i++)
      assert.equal(matchRegexp('https://example|foo'), 'sloppy');
  });

  test('a tenth of the cache is trimmed periodically', () => {
    const rules = Array.from({length: 1000}, (_, i) => `/trim${i}/`);
    rules.forEach(matchOverride);
    mock.timers.tick(5 * 60e3);
    const num = countCompiled(() => rules.forEach(matchOverride));
    assert.ok(num > 80 && num <= 102, `${num} trimmed`);
  });
});
