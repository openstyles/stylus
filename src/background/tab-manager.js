import {kApplyPort, kStyleIds, kUrl} from '@/js/consts';
import {pKeepAlive} from '@/js/consts-prefs';
import {onDisconnect} from '@/js/msg';
import * as prefs from '@/js/prefs';
import {supported} from '@/js/urls';
import {deepCopy} from '@/js/util';
import {ignoreChromeError} from '@/js/util-webext';
import {bgBusy, bgInit, onTabUrlChange, onUnload, onUrlChange} from './common';
import {stateDB} from './db';
import {kCommitted} from './navigation-manager';

/** @type {TabCache} */
export const tabCache = {__proto__: null};

export const get = (tabId, ...keyPath) => {
  let res = tabCache[tabId];
  for (let i = 0; res && i < keyPath.length; i++) res = res[keyPath[i]];
  return res;
};

/**
 * number of keys is arbitrary, last arg is value, `undefined` will delete the last key from meta
 * (tabId, 'foo', 123) will set tabId's meta to {foo: 123},
 * (tabId, 'foo', 'bar', 'etc', 123) will set tabId's meta to {foo: {bar: {etc: 123}}}
 */
export const set = function (tabId, ...args) {
  __.DEBUGLOG('tabMan.set:', tabId, ...args, deepCopy(tabCache[tabId]));
  if (!(+tabId > 0)) { // null, undefined, NaN
    return;
  }
  const depth = args.length - 2;
  const lastKey = args[depth];
  const value = args[depth + 1];
  const del = value === undefined;
  let obj = tabCache[tabId];
  let obj0 = obj;
  if (!obj) {
    if (del) return;
    tabCache[tabId] = obj = obj0 = {id: tabId};
  }
  for (let i = 0, key; obj && i < depth; i++) {
    obj = obj[key = args[i]] || !del && (obj[key] = {});
  }
  if (!del) obj[lastKey] = value;
  else if (obj) delete obj[lastKey];
  if (__.MV3 && bgMortal) stateDB.put(obj0, tabId);
  return value;
};

export const someInjectable = () => {
  for (let v in tabCache) {
    v = tabCache[v];
    if (v[kStyleIds] || (v = v[kUrl]) && supported(v[0])) {
      return true;
    }
  }
};

export const remove = tabId => {
  delete tabCache[tabId];
  if (__.MV3 && bgMortal) stateDB.delete(tabId);
};

const putObject = obj => stateDB.putMany(
  Object.values(obj),
  Object.keys(obj).map(Number)
);

export const bgMortalChanged = __.MV3 && new Set();
let bgMortal;

bgInit.push(async () => {
  if (__.MV3)
    bgMortal = prefs.__values[pKeepAlive] >= 0;
  const numericKeys = __.MV3 && IDBKeyRange.bound(0, 1e99);
  const [tabs, savedKeys, saved] =
    /** @type {[ chrome.tabs.Tab[], number[], TabCacheEntry[] ]} */
    await Promise.all([
      browser.tabs.query({}),
      __.MV3 && bgMortal && stateDB.getAllKeys(numericKeys),
      __.MV3 && bgMortal && stateDB.getAll(numericKeys),
    ]);
  let changedUrls = '';
  let toPut;
  for (const {id, url} of tabs) {
    let data, v;
    if (!__.MV3
    || !saved
    || (v = savedKeys.indexOf(id)) < 0 || !(data = saved[v])
    || (v = data[kUrl]?.[0]) !== url
    || isNaN(data.id)
    ) {
      data = {id, [kUrl]: {0: url}};
      if (__.MV3 && saved) {
        (toPut ??= {})[id] = data;
        if (__.DEV && v !== url) changedUrls += `old ${id}: ${v} --> ${url}\n`;
      }
    }
    tabCache[id] = data;
  }
  if (__.MV3) {
    if (bgMortal) {
      if (__.DEV && changedUrls) console.log(changedUrls);
      stateDB.deleteMany(savedKeys.filter(k => !tabCache[k]));
      if (toPut) putObject(toPut);
    }
    prefs.subscribe(pKeepAlive, (key, val) => {
      val = val >= 0;
      if (bgMortal !== val) {
        bgMortal = val;
        if (val) putObject(tabCache);
        else stateDB.delete(numericKeys);
        for (const fn of bgMortalChanged) fn(val);
      }
    });
  }
  __.DEBUGLOG('tabMan init: saved %o, tabCache %o', saved, deepCopy(tabCache));
});

bgBusy.then(() => {
  onUrlChange.add(({tabId, frameId, url}, navType) => {
    let obj, oldUrl;
    if ((obj = tabCache[tabId])) {
      oldUrl = obj[kUrl]?.[0];
      if (navType === kCommitted && obj[kStyleIds]) {
        if (frameId) delete obj[kStyleIds][frameId];
        else delete obj[kStyleIds];
      }
    } else {
      tabCache[tabId] = obj = {id: tabId};
    }
    if (navType === kCommitted && !frameId)
      obj[kUrl] = {0: url};
    else
      (obj[kUrl] ??= {})[frameId] = url;
    if (__.MV3 && bgMortal)
      stateDB.put(obj, tabId);
    if (frameId) return;
    for (const fn of onTabUrlChange) fn(tabId, url, oldUrl);
  });
});

onDisconnect[kApplyPort] = onPortDisconnected;

// Wake up when a new empty is created to ensure the styles are preloaded
chrome.tabs.onCreated.addListener(() => {});

chrome.tabs.onRemoved.addListener(async tabId => {
  if (bgBusy) await bgBusy;
  remove(tabId);
  for (const fn of onUnload) fn(tabId, 0);
});

function onPortDisconnected(port) {
  ignoreChromeError();
  const {sender} = port;
  const tabId = sender.tab?.id;
  const frameId = sender.frameId;
  // Ignoring unload of non-tab or from a previous document while navigating to a new URL
  if (tabId != null && frameId)
    for (const fn of onUnload)
      fn(tabId, frameId, port);
}
