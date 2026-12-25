import {kExclusions, kInclusions} from '@/js/consts';
import {styleCodeAt} from '@/js/style-util';
import {ownRoot} from '@/js/urls';
import {globAsRegExpStr, RX_MAYBE_REGEXP, tryURL} from '@/js/util';
import {styleMap} from './util';

const BAD_MATCHER = /^$/;
const EXT_RE = /\bextension\b/;
const GLOB_RE = /^(\*|[\w-]+):\/\/(\*\.)?([-\w.]+(?::\d+)?\/.*)/;
/** @type {Map<string,RegExp>} */
const cache = new Map();
/** @type {Set<string>} */
let trimmed;

function buildOverrideRe(text) {
  const slashed = text.startsWith('/');
  const match = text.match(slashed ? RX_MAYBE_REGEXP : GLOB_RE);
  if (!match) {
    return '^' + globAsRegExpStr(text) + '$';
  }
  if (slashed)
    return match;
  return '^' +
    (match[1] === '*' ? '[\\w-]+' : match[1]) +
    '://' +
    (match[2] ? '(?:[-\\w.]+\\.)?' : '') +
    globAsRegExpStr(match[3]) +
    '$';
}

/**
 * @param {string | string[]} text - string or regexp match array
 * @return {RegExp}
 */
function compile(text) {
  let re;
  try {
    if (typeof text === 'string') {
      re = new RegExp(text);
    } else {
      re = text;
      text = text[0]; // use the whole string as a key for the cache map
      re = new RegExp(re[1], re[2]);
    }
  } catch {
    re = BAD_MATCHER;
  }
  cache.set(text, re);
  if (!trimmed) {
    trimmed = new Set();
    setInterval(trimCache, 5 * 60e3);
  }
  return re;
}

/**
 * @param {number|StyleObj} what
 * @param {string} url
 * @return {string}
 */
export function matchOverrides(what, url) {
  if (+what) what = styleMap.get(what);
  if (!what) return ''; // TODO: why user in #2125 interacted with a deleted style?
  url = {url};
  const inc = what[kInclusions]?.filter(urlMatchOverride, url).join('\n+');
  const exc = what[kExclusions]?.filter(urlMatchOverride, url).join('\n-');
  return (inc ? '+' + inc : '') + (exc ? `${inc ? '\n' : ''}-${exc}` : '');
}

/** Trim the cache in a long-lived bg (MV2 or MV3 with keepAlive) */
function trimCache() {
  let num = cache.size / 10;
  for (const key of trimmed) {
    if (cache.has(key)) --num;
    else trimmed.delete(key);
  }
  num = Math.max(0, num) | 0;
  if (!num)
    return;
  for (const key of cache.keys()) {
    trimmed.add(key);
    cache.delete(key);
    if (--num) break;
  }
}

/**
 * @param {MatchQuery} query
 * @param {StyleSection} section
 * @param {boolean} [skipEmptyGlobal]
 * @return {string|boolean}
 */
export function urlMatchSection(query, section, skipEmptyGlobal) {
  let dd, ddL, pp, ppL, rr, rrL, uu, uuL, url;
  if (
    (dd = section.domains) && (ddL = dd.length) && dd.some(urlMatchDomain, query) ||
    (pp = section.urlPrefixes) && (ppL = pp.length) && pp.some(urlMatchPrefix, query) ||
    /* Per the specification the fragment portion is ignored in @-moz-document:
       https://www.w3.org/TR/2012/WD-css3-conditional-20120911/#url-of-doc
       but the spec is outdated and doesn't account for SPA sites,
       so we only respect it for `url()` function */
    (uu = section.urls) && (uuL = uu.length) && (
      uu.includes(url = query.url) ||
      url !== (url = query.urlWithoutHash ??= url.split('#', 1)[0]) && uu.includes(url)
    ) ||
    (rr = section.regexps) && (rrL = rr.length) && rr.some(urlMatchRegexp, query)
  ) {
    return true;
  }
  /*
  According to CSS4 @document specification the entire URL must match.
  Stylish-for-Chrome implemented it incorrectly since the very beginning.
  We'll detect styles that abuse the bug by finding the sections that
  would have been applied by Stylish but not by us as we follow the spec.
  */
  if (rrL && rr.some(urlMatchRegexpSloppy, query)) {
    return 'sloppy';
  }
  // TODO: check for invalid regexps?
  return !rrL && !ppL && !uuL && !ddL &&
    // We allow only intentionally targeted sections for own pages
    !(query.isOwnPage ??= query.url.startsWith(ownRoot)) &&
    (!skipEmptyGlobal || (section.codeAt ?? styleCodeAt(section)) >= 0);
}

/** @this {MatchQuery} */
function urlMatchDomain(d) {
  const _d = this.domain ??= tryURL(this.url)?.hostname || '';
  return d === _d ||
    _d[_d.length - d.length - 1] === '.' && _d.endsWith(d);
}

/** @this {MatchQuery} */
export function urlMatchOverride(e) {
  const re = cache.get(e) || compile(buildOverrideRe(e));
  re.lastIndex = 0; // the cached regexp is stateful if the user specified `g` or `y` flag
  return re.test(this.urlWithoutParams ??= this.url.split(/[?#]/, 1)[0]);
}

/** @this {MatchQuery} */
function urlMatchPrefix(p) {
  return p && this.url.startsWith(p);
}

/** @this {MatchQuery} */
function urlMatchRegexp(r) {
  return (!(this.isOwnPage ??= this.url.startsWith(ownRoot)) || EXT_RE.test(r)) &&
    (cache.get(r) || compile(`^(${r})$`)).test(this.url);
}

/** @this {MatchQuery} */
function urlMatchRegexpSloppy(r) {
  return (!(this.isOwnPage ??= this.url.startsWith(ownRoot)) || EXT_RE.test(r)) &&
    (cache.get(r) || compile(`^${r}$`)).test(this.url);
}
