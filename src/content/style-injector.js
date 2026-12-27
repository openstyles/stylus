import {pPatchCsp} from '@/js/consts-prefs';
import * as msgApi from '@/js/msg-api';
import {API} from '@/js/msg-api';

// allows Terser to drop unused code in targeted builds
export const FF = !__.B_CHROME && msgApi.FF;
const CLASS = 'stylus';
const PREFIX = CLASS + '-';
const MEDIA = 'screen, ' + PREFIX;
const PATCH_ID = 'transition-patch';
const kAss = 'adoptedStyleSheets';
const kViolation = 'securitypolicyviolation';
export const own = /** @type {Injection.Response} */{
  cfg: {off: false, top: ''},
};
export const runtime = chrome.runtime;
// Firefox uses a different id for moz-extension://
export const ownId = __.MV3 ? runtime.id : runtime.getURL('').split('/')[2];
export const isXml = !__.ENTRY && document instanceof XMLDocument;
export const setOnInjectorUpdate = fn => (onInjectorUpdate = fn);
export const setSelfDestruct = fn => (selfDestruct = fn);
/** can't directly access ASS in Firefox < 153 (detecting via feature for reliability) */
const wrapAss = !__.B_CHROME && FF && !IDBIndex.prototype.getAllRecords;
const wrappedDoc = !__.B_CHROME && (FF && document.wrappedJSObject || document);
const assDoc = wrapAss ? wrappedDoc : document;
const docRewriteObserver = !__.ENTRY && RewriteObserver(updateRoot);
const docRootObserver = RootObserver(restoreOrder);
const toSafeChar = c => String.fromCharCode(0xFF00 + c.charCodeAt(0) - 0x20);
/** @type {Injection.SectionsContent[]} */
export const list = [];
const randomIds = {};
const calcOrder = ({id}) => orderPrio[id] * 1e6 || orderMain[id] || id + .5e6;
const compare = (a, b) => calcOrder(a) - calcOrder(b);
/** @type {Map<number,Injection.SectionsContent>} */
export const table = new Map();
/** @type {CSSStyleSheet[]|boolean} V1: frozen array in old Chrome, the reference changes */
let ass;
let assGet, assSet;
/** @type {Set<CSSStyleSheet>} */
let asses;
/** @type {CSSStyleSheet[]} V2: mutable array, the reference doesn't change */
let assV2;
/** @type {(haystack: CSSStyleSheet[], needle: CSSStyleSheet) => number} */
let assIndexOf;
let root = document.documentElement;
let isEnabled = true;
let isTransitionPatched;
let exposeStyleName;
let ffCsp; // circumventing CSP via a non-empty textContent, https://bugzil.la/1706787
let nonce = '';
let reorderCnt = 0;
let reorderStart = 0;
// will store the original method refs because the page can override them
let creationDoc, createElement, createElementNS;
let orderPrio, orderMain;
let checkCSP;
let onInjectorUpdate, selfDestruct;

export function shutdown() {
  if (!list.length) return;
  if (!__.ENTRY && checkCSP) removeEventListener(kViolation, checkCSP, true);
  toggleObservers(false);
  removeAllElements();
  list.length = 0;
  asses?.clear();
  table.clear();
}

export function removeId(id) {
  if (removeStyle(table.get(id))) emitUpdate();
}

export function toggle(enable) {
  enable = !!enable;
  if (isEnabled === enable) return;
  isEnabled = enable;
  if (enable) addAllElements();
  else removeAllElements();
}

function addElement(el, before) {
  if (ass) {
    const sheets = assV2 ||
      !__.MV3 && (wrapAss ? assGet.call(wrappedDoc) : assDoc[kAss]).slice();
    let i = assIndexOf(sheets, el);
    if (i >= 0) el = sheets.splice(i, 1)[0];
    i = before ? assIndexOf(sheets, before) : -1;
    if (i >= 0) sheets.splice(i, 0, el);
    else sheets.push(el);
    if (!__.MV3 && !assV2)
      if (wrapAss) assSet.call(wrappedDoc, sheets); else assDoc[kAss] = sheets;
  } else {
    updateRoot().insertBefore(el, before);
  }
  return el;
}

function addAllElements() {
  if (!list.length) return;
  if (!__.ENTRY && !checkCSP) {
    /** @param {SecurityPolicyViolationEvent} evt */
    checkCSP = evt => {
      let sent, src, u, what;
      if (evt.isTrusted
      && (u = evt.blockedURI)
      && /(default|style|img|font)-src/.test(what = evt.violatedDirective)
      && !(sent ??= new Set()).has(what = u + ` (${what})`)
      && (!(src = evt.sourceFile) || /^(\w+-)?extension$/.test(src))) {
        for (const style of list) {
          if (nonCommentIncludes(style.code, u === 'inline' ? (u = 'data:') : u)) {
            API.tabs.set(null, pPatchCsp, style.id, what, true);
            sent.add(what);
          }
        }
      }
    };
    addEventListener(kViolation, checkCSP, true);
  }
  toggleObservers(false);
  if (ass) replaceAss(true);
  else updateRoot().append(...list.map(s => s.el));
  toggleObservers(true);
}

function removeElement(el) {
  if (el.remove) {
    el.remove();
  } else if (ass) {
    const sheets = assV2 ||
      !__.MV3 && ((wrapAss ? assGet.call(wrappedDoc) : assDoc[kAss])).slice();
    const i = assIndexOf(sheets, el);
    if (i >= 0) {
      sheets.splice(i, 1);
      if (!__.MV3 && !assV2)
        if (wrapAss) assSet.call(wrappedDoc, sheets); else assDoc[kAss] = sheets;
    }
  }
}

function removeAllElements() {
  if (!list.length) return;
  toggleObservers(false);
  if (ass) replaceAss();
  else for (const {el} of list) removeElement(el);
}

function replaceAss(readd) {
  const elems = list.map(s => s.el);
  const res = !__.ENTRY && !__.B_CHROME && wrapAss
    ? cloneInto([], wrappedDoc) /* global cloneInto */
    : [];
  for (let arr = assV2 || !__.MV3 && (wrapAss ? assGet.call(wrappedDoc) : assDoc[kAss]), i = 0, el;
       i < arr.length && (el = arr[i]);
       i++) {
    if (assIndexOf(elems, el) < 0) res.push(el);
  }
  if (readd) res.push(...elems);
  if (wrapAss) assSet.call(wrappedDoc, res); else assDoc[kAss] = res;
}

export function apply({cfg, sections}, isReplace) {
  if (cfg) updateConfig(cfg, sections?.length);
  if (!sections)
    return;
  const ids = isReplace && new Set();
  let old;
  for (const style of sections) {
    const {id, code} = style;
    const codeStr = Array.isArray(code)
      ? style.code = code.join('')
      : code;
    old = table.get(id);
    if (!old) {
      style.el = createStyle(style);
      asses?.add(style.el);
      table.set(id, style);
      const i = list.findIndex(item => calcOrder(item) > calcOrder(style));
      list.splice(i < 0 ? list.length : i, 0, style);
    } else if (old.code !== codeStr
      || exposeStyleName && old.name !== style.name
    ) {
      old.code = codeStr;
      setTextAndName(old.el, style);
      old.el.disabled = false;
    }
    if (isReplace) ids.add(id);
  }
  toggleObservers(false);
  if (isReplace && list.length > ids.size) {
    for (let i = list.length, s; --i >= 0;) if (!ids.has((s = list[i]).id)) removeStyle(s);
  }
  if (isEnabled) {
    if (!isTransitionPatched)
      applyTransitionPatch(sections);
    if ((__.B_FIREFOX || __.B_ANY && FF) && assV2 && old && !isReplace && sections.length === 1
    && ~assIndexOf(ass = wrapAss ? assGet.call(wrappedDoc) : assDoc[kAss], old.el)) {
      // TODO: remove when Firefox fixes #2123
      if (wrapAss) assSet.call(wrappedDoc, ass); else assDoc[kAss] = ass;
    } else {
      restoreOrder();
    }
  }
  emitUpdate();
}

function applyTransitionPatch(styles) {
  isTransitionPatched = true;
  // CSS transition bug workaround: since we insert styles asynchronously,
  // the browsers, especially Firefox, may apply all transitions on page load
  if (document.readyState === 'complete' ||
      document.visibilityState === 'hidden' ||
      !styles.some(s => s.code.includes('transition'))) {
    return;
  }
  const el = createStyle({
    id: PATCH_ID,
    code: ':not(#\\0):not(#\\0) { transition: none !important }',
  });
  addElement(el);
  // wait for the next paint to complete
  // note: requestAnimationFrame won't fire in inactive tabs
  requestAnimationFrame(() => setTimeout(removeElement, 0, el));
}

function createStyle(style) {
  let el;
  let {id} = style;
  if (ass) {
    if (!exposeStyleName)
      id = randomIds[id] ??= Math.random().toString(36).slice(2);
    id = MEDIA + id;
    el = new CSSStyleSheet({media: id});
    setTextAndName(el, style);
    for (let arr = assV2 || !__.MV3 && (wrapAss ? assGet.call(wrappedDoc) : assDoc[kAss]), i = 0, m;
         i < arr.length; i++) {
      if ((m = arr[i].media).mediaText === id) m.mediaText += '-old';
    }
    return el;
  }
  if (!creationDoc && (el = initCreationDoc(style))) {
    return el;
  }
  if (!__.ENTRY && root instanceof SVGSVGElement) {
    // SVG document style
    el = createElementNS('http://www.w3.org/2000/svg', 'style');
  } else if (isXml) {
    // XML document style
    el = createElementNS('http://www.w3.org/1999/xhtml', 'style');
  } else {
    // HTML document style; also works on HTML-embedded SVG
    el = createElement('style');
  }
  if (nonce)
    el.nonce = nonce;
  if (id && exposeStyleName) // not exposing it by default to reduce fingerprint
    el.id = `${PREFIX}${id}`;
  // SVG className is not a string, but an instance of SVGAnimatedString
  el.classList.add(CLASS);
  setTextAndName(el, style);
  return el;
}

function setTextAndName(el, {id, code, name}) {
  if (ass) {
    try {
      el.replaceSync(code);
    } catch {
      el.replace(code);
    }
    return;
  }
  if (exposeStyleName && name) {
    if (el.dataset.name !== name) el.dataset.name = name;
    if (!FF) { // Firefox doesn't support sourceURL comment in CSS
      name = encodeURIComponent(name.replace(/[?#/']/g, toSafeChar));
      code += `\n/*# sourceURL=${runtime.getURL(name)}.user.css#${id}${
        window !== top ? '#' + Math.random().toString(36).slice(2) : '' // https://crbug.com/1298600
      } */`;
    }
  }
  // Reusing the text node to trigger a CharacterData mutation which is less frequently observed
  (el.firstChild || el).textContent = code;
}

function toggleObservers(shouldStart) {
  if (ass && shouldStart) return;
  const onOff = shouldStart && isEnabled ? 'start' : 'stop';
  if (!__.ENTRY) docRewriteObserver[onOff]();
  docRootObserver[onOff]();
}

function emitUpdate() {
  toggleObservers(list.length);
  onInjectorUpdate();
}

function initAss() {
  if (Object.isExtensible(ass)) assV2 = ass;
  assIndexOf = !FF
    ? Object.call.bind([].indexOf)
    : (arr, {media: {mediaText: id}}) => {
      for (let i = 0; i < arr.length; i++) {
        if (arr[i].media.mediaText === id) return i;
      }
      return -1;
    };
  if (!__.ENTRY && (__.B_FIREFOX || __.B_ANY && FF)) try {
    // Firefox-only as Chrome would need a script in PAGE world + nontrivial CustomEvent messaging,
    // and anyway the option is intended for CSP style-src circumvention in Firefox.
    const O = wrapAss ? window.wrappedJSObject.Object : Object;
    const hideOwnAss = (arr, addOwn) => {
      let len = 0;
      for (let i = 0; i < arr.length; i++) {
        if (!asses.has(arr[i])) {
          if (len < i) arr[len] = arr[i];
          len++;
        }
      }
      arr.length = len;
      if (addOwn) [].push.apply(arr, [...asses]);
      return arr;
    };
    ({
      get: assGet,
      set: assSet,
    } = O.getOwnPropertyDescriptor(Document.prototype.wrappedJSObject, kAss));
    O.defineProperty(wrappedDoc, kAss, cloneInto({
      configurable: true,
      enumerable: true,
      get: () => asses.size ? hideOwnAss(assGet.call(wrappedDoc)) : assGet.call(wrappedDoc),
      set: arr => assSet.call(wrappedDoc, asses.size ? hideOwnAss(arr, true) : arr),
    }, window, {cloneFunctions: true}));
    asses = new Set(); // defining it at the end when everything above succeeded
  } catch (err) {
    console.warn('Stylus failed to install adoptedStyleSheets guard', err);
  }
}

/*
FF59+ workaround: allow the page to read our sheets, https://github.com/openstyles/stylus/issues/461
First we're trying the page context document where inline styles may be forbidden by CSP
https://bugzilla.mozilla.org/show_bug.cgi?id=1579345#c3
and since userAgent.navigator can be spoofed via about:config or devtools,
we're checking for getPreventDefault that was removed in FF59
*/
function initCreationDoc(style) {
  creationDoc = __.MV3 || !FF || Event.prototype.getPreventDefault ? document : wrappedDoc;
  for (let retry = 0, el, ok; !ok && retry < 2; retry++) {
    createElement = creationDoc.createElement.bind(creationDoc);
    createElementNS = creationDoc.createElementNS.bind(creationDoc);
    if (__.MV3 || __.B_CHROME || !FF) {
      return;
    }
    if (!retry || ffCsp) {
      try {
        el = addElement(createStyle({code: 'a:not(a){}'}));
        ok = el.sheet;
        removeElement(el);
        if (ok) return;
      } catch {}
    }
    if (retry && ffCsp && (ass = assDoc[kAss])) { // ffCsp bug got fixed
      if (!assIndexOf) initAss();
      console.debug(
        'Stylus switched to document.adoptedStyleSheets due to a strict CSP of the page');
      return createStyle(style);
    }
    creationDoc = document;
  }
}

function removeStyle(style) {
  if (!style) return;
  asses?.delete(style.el);
  table.delete(style.id);
  list.splice(list.indexOf(style), 1);
  removeElement(style.el);
  return true;
}

function restoreOrder(mutations) {
  if (!runtime.id)
    return selfDestruct();
  let bad;
  let el = list.length && list[0].el;
  if (!el) {
    bad = false;
  } else if (ass) {
    if (!__.MV3 && !assV2) ass = wrapAss ? assGet.call(wrappedDoc) : assDoc[kAss];
    for (let len = list.length, base = ass.length - len, i = 0; i < len; i++) {
      if (base < 0 || (
        !FF
          ? ass[base + i] !== list[i].el
          : ass[base + i].media.mediaText !== list[i].el.media.mediaText
      )) {
        bad = true;
        break;
      }
    }
  } else if (el.parentNode !== creationDoc.documentElement) {
    bad = true;
  } else {
    let i = 0;
    let tag;
    while (el) {
      if (i < list.length && el === list[i].el) {
        i++;
      } else if ((tag = el.localName) && (
        // styles are out of order if any of these elements is injected between them
        tag === 'link' ? el.relList.contains('stylesheet') :
          tag === 'head' || tag === 'body' || tag === 'frameset' ||
          /* allow overrides on own pages */ !__.ENTRY && tag === 'style' ||
          el.firstElementChild && el.querySelector('style, link[rel~="stylesheet"]')
      )) {
        bad = true;
        break;
      }
      el = el.nextElementSibling;
    }
    // some styles are not injected to the document
    if (i < list.length) bad = true;
  }
  if (!bad) return;
  if (!mutations || ++reorderCnt < 10) addAllElements();
  else console.debug(`Stylus ignored wrong order of styles to avoid an infinite loop of mutations.`); // eslint-disable-line @stylistic/max-len
  const t = performance.now();
  if (t - reorderStart > 250) {
    reorderCnt = 0;
    reorderStart = t;
  }
}

export function sort() {
  list.sort(compare);
  if (isEnabled) addAllElements();
}

/** Much faster than parsing or pre-stripping of comments via regex. */
function nonCommentIncludes(str, needle) {
  let i, j, cStart, cEnd;
  while (
    (i = cEnd) !== -1 /*unclosed comment*/ &&
    (i = str.indexOf(needle, i)) >= 0
  ) {
    if (i > cStart && i < cEnd) // still inside last known comment
      continue;
    while ( // finding the comment enclosing or following the needle
      (cStart = str.indexOf('/*', cEnd)) >= 0 &&
      // skipping the needle as it may have /* or */ inside e.g. there are such URLs
      (cStart < i || cStart >= (j = i + needle.length) || (cStart = str.indexOf('/*', j)) >= 0) &&
      (cEnd = str.indexOf('*/', cStart)) >= 0 &&
      cEnd < i
    ) {/*NOP*/}
    if (cStart < 0 || cStart > i) // no comment or it starts after the needle
      return true;
  }
}

export function updateConfig(cfg, addingStyles) {
  exposeStyleName = cfg.name;
  nonce = cfg.nonce || nonce;
  ffCsp = !nonce && !__.ENTRY && FF && isSecureContext;
  ({main: orderMain = {}, prio: orderPrio = {}} = cfg.order || {});
  if (!ass !== !cfg.ass) {
    removeAllElements();
    ass = !ass && kAss in assDoc;
    if (ass && !assIndexOf && addingStyles)
      initAss();
    for (const s of list) s.el = createStyle(s);
    addAllElements();
  }
}

function updateRoot() {
  if (!runtime.id)
    return selfDestruct();
  // Known to change mysteriously in iframes without triggering RewriteObserver
  if (root !== document.documentElement) {
    root = document.documentElement;
    addAllElements();
    docRootObserver.restart();
  }
  return root;
}

function RewriteObserver(check) {
  // detect documentElement being rewritten from inside the script
  let observing = false;
  let timer;
  const observer = new MutationObserver(check);
  return {start, stop};

  function start() {
    if (observing || ass) return;
    // detect dynamic iframes rewritten after creation by the embedder i.e. externally
    root = document.documentElement;
    timer = setTimeout(check);
    observer.observe(document, {childList: true});
    observing = true;
  }
  function stop() {
    if (!observing) return;
    clearTimeout(timer);
    observer.disconnect();
    observing = false;
  }
}

function RootObserver(onChange) {
  let observing = false;
  const observer = new MutationObserver(onChange);
  return {start, stop, restart};
  function start() {
    if (observing || ass) return;
    observer.observe(root, {childList: true});
    observing = true;
  }
  function stop() {
    if (!observing) return;
    observer.disconnect();
    observing = false;
  }
  function restart() {
    if (observing) {
      stop();
      start();
    }
  }
}
