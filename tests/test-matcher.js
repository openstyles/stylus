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

  test('** matches the same as *', () => {
    check('https://example.com/**', {
      'https://example.com/': true,
      'https://example.com/a/b': true,
      'https://example.org/a/b': false,
    });
    check('**example.com**', {
      'https://example.com/a': true,
      'https://example.org/a': false,
    });
  });

  test('an escaped * matches only itself', () => {
    check('https://example.com/a\\*', {
      'https://example.com/a*': true,
      'https://example.com/ab': false,
    });
  });

  test('regexp with g/y flag gives the same result each time', () => {
    for (const rule of ['/example/g', '/^https/y']) {
      for (let i = 0; i < 3; i++)
        check(rule, {'https://example.com/': true});
    }
  });
});
