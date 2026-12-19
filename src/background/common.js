import {k_busy} from '@/js/consts';
import {CHROME, FIREFOX} from '@/js/ua';
import {browserWindows} from '@/js/util-webext';

/** Temporary storage for data needed elsewhere e.g. in a content script */
export const dataHub = Object.assign(new Map(), {
  pop(key) {
    const val = this.get(key);
    this.delete(key);
    return val;
  },
});

/** @type {Set<(isDark: boolean) => ?>} */
export const onSchemeChange = new Set();
/** @type {Set<(tabId: number, url: string, oldUrl?: string) => ?>} */
export const onTabUrlChange = new Set();
/** @type {Set<(tabId: number, frameId: number, port: chrome.runtime.Port) => ?>} */
export const onUnload = new Set();
/** @type {Set<(data: Object, type: 'committed'|'history'|'hash') => ?>} */
export const onUrlChange = new Set();

export const uuidIndex = Object.assign(new Map(), {
  custom: {},
  /** `obj` must have a unique `id`, a UUIDv4 `_id`, and Date.now() for `_rev`. */
  addCustom(obj, {get = () => obj, set}) {
    Object.defineProperty(uuidIndex.custom, obj._id, {get, set});
  },
});

export let WRB = __.B_CHROME ? null : __.B_FIREFOX || __.B_ANY && !!FIREFOX;
export let WRBTest = (__.B_CHROME || __.B_ANY && CHROME) &&
  browser.permissions.contains({permissions: ['webRequestBlocking']}).then(res => {
    WRBTest = null;
    WRB = res;
    return res;
  });

/** Minimal init for a wake-up event */
export let bgPreInit = [WRBTest];
/** loading styles, tabs */
export let bgInit = [];
/** post-processing styles */
export let bgInitFinalize = [];
let bgBusyResolve;
export let bgBusy = global[k_busy] = new Promise(cb => (bgBusyResolve = cb));

export let isVivaldi, vivaldiTest;
if ((__.B_CHROME || __.B_ANY && CHROME) && browserWindows) {
  vivaldiTest = (async (wnd = browserWindows.getLastFocused()) => (
    isVivaldi = !!((wnd = await wnd) && (wnd.vivExtData || wnd.extData))
  ));
} else {
  isVivaldi = false;
}

if (__.DEBUG) {
  global._bgPreInit = bgPreInit;
  global._bgInit = bgInit;
  bgPreInit.push = (...args) => {
    const {stack} = new Error();
    for (const a of args) if (a && typeof a === 'object') a._stack = stack;
    return [].push.apply(bgPreInit, args);
  };
}

export async function start() {
  const numPreInit = bgPreInit.length;
  await Promise.all(bgPreInit);
  await Promise.all(bgPreInit.slice(numPreInit)); // added by an event listener on wake-up
  const runFunc = v => typeof v === 'function' ? v() : v;
  let p = Promise.all(bgInit.map(runFunc));
  bgPreInit = bgInit = null;
  await p;
  p = Promise.all(bgInitFinalize.map(runFunc));
  bgInitFinalize = null;
  await p;
  bgBusyResolve();
  bgBusy = null;
  delete global[k_busy];
}
