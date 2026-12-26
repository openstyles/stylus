import {UCD} from '@/js/consts';
import {getMetaComment} from '@/js/style-util';
import {debounce, stringAsRegExp, tryRegExp, tryURL} from '@/js/util';
import {getByUrl} from './style-manager';
import {styleMap} from './style-manager/util';

// toLocaleLowerCase cache, autocleared after 1 minute
const cache = new Map();
const METAKEYS = ['customName', 'name', 'url', 'installationUrl', 'updateUrl'];

const extractMeta = style =>
  style[UCD]
    ? getMetaComment(style.sourceCode)
    : null;

const stripMeta = style =>
  style[UCD]
    ? getMetaComment(style.sourceCode, 'del')
    : null;

const MODES = Object.assign(Object.create(null), {
  code: (style, test) =>
    style[UCD]
      ? test(stripMeta(style))
      : searchSections(style, test, 'code'),

  meta: (style, test, part) =>
    METAKEYS.some(key => test(style[key])) ||
    test(part === 'all' ? style.sourceCode : extractMeta(style)) ||
    searchSections(style, test, 'funcs'),

  name: (style, test) =>
    test(style.customName) ||
    test(style.name),

  all: (style, test) =>
    MODES.meta(style, test, 'all') ||
    !style[UCD] && MODES.code(style, test),
});

/**
 * @param params
 * @param {string} params.query - 1. url:someurl 2. text (may contain quoted parts like "qUot Ed")
 * @param {'name'|'meta'|'code'|'all'|'url'} [params.mode=all]
 * @param {number[]} [params.ids] - if not specified, all styles are searched
 * @returns {number[]} - array of matched styles ids
 */
export function searchDb({query, mode, ids}) {
  mode ??= 'all'; // handles `null` too
  let res = [];
  if (mode === 'url' && query && tryURL(query)) {
    res = getByUrl(query).map(r => r.style.id);
  } else if (mode in MODES) {
    const modeHandler = MODES[mode];
    const m = /^\/(.+?)\/([gimsuy]*)$/.exec(query);
    const rx = m && tryRegExp(m[1], m[2].replace(/[gy]/g, '')); // removing stateful flags
    const tester = rx ? rx.test.bind(rx) : createTester(query);
    const test = text => text && tester(text); // absent props would match as "undefined" or "null"
    for (let style of ids || styleMap.values()) {
      if ((!ids || (style = styleMap.get(style))) &&
          (!query || modeHandler(style, test))) {
        res.push(style.id);
      }
    }
    if (cache.size) debounce(clearCache, 60e3);
  }
  return res;
}

function createTester(query) {
  const flags = `u${lower(query) === query ? 'i' : ''}`;
  const words = query
    .split(/(".*?")|\s+/)
    .filter(Boolean)
    .map(w => w.startsWith('"') && w.endsWith('"')
      ? w.slice(1, -1)
      : w)
    .filter(w => w.length > 1);
  const rxs = (words.length ? words : [query])
    .map(w => stringAsRegExp(w, flags));
  return text => rxs.every(rx => rx.test(text));
}

function searchSections({sections}, test, part) {
  const inCode = part === 'code' || part === 'all';
  const inFuncs = part === 'funcs' || part === 'all';
  for (const section of sections) {
    for (const prop in section) {
      const value = section[prop];
      if (inCode && prop === 'code' && test(value) ||
          inFuncs && Array.isArray(value) && value.some(str => test(str))) {
        return true;
      }
    }
  }
}

function lower(text) {
  let result = cache.get(text);
  if (!result) cache.set(text, result = text.toLocaleLowerCase());
  return result;
}

function clearCache() {
  cache.clear();
}
