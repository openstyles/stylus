import '@/js/dom-init';
import {kAboutBlank, kPopup} from '@/js/consts';
import {pPopupTogglerExpanded} from '@/js/consts-prefs';
import {$create, $rootCL} from '@/js/dom';
import {setupLivePrefs} from '@/js/dom-prefs';
import {template} from '@/js/localization';
import {API} from '@/js/msg-api';
import {swController} from '@/js/msg-init';
import * as prefs from '@/js/prefs';
import {isDark, onDarkChanged} from '@/js/dom-themer';
import {CHROME, FIREFOX, MAC, MOBILE, OPERA} from '@/js/ua';
import {clamp, isSidebar, sleep, t, urlParams} from '@/js/util';
import {getActiveTab, ignoreChromeError} from '@/js/util-webext';
import {openStyleFinder, pSideFinder, selUnstylable} from './events';
import {initHotkeys} from './hotkeys';
import {createWriterElement, showStyles, updateStateIcon} from './render';
import './popup.css';

const WRITE_FRAME_SEL = '.match:not([data-frame-id="0"]):not(.dupe)';
const UNREACHABLE = 'unreachable';
const isFullscreenWidth = MOBILE && innerWidth > .8 * screen.availWidth;
export let tabId;
export let tabUrl;
export let tabUrlSupported;
export let isBlocked;
let resized;

if (!isFullscreenWidth && window === top)
  window.on('resize', onWindowResize);

(async function init(data, port) {
  data ??= (__.MV3 && swController ? prefs.clientData : await prefs.clientData)[kPopup] || {};
  initPopup(data);
  showStyles(data);
  initHotkeys(data);
  if (!resized && isFullscreenWidth && window === top
  && (await new Promise(requestAnimationFrame), !resized))
    setPopupHeight('var(--100dvh)');
  if (port) // re-entry from connectPort()
    return;
  if (urlParams.has(pSideFinder)) openStyleFinder();
  (function connectPort() {
    ignoreChromeError();
    port = chrome.runtime.connect({name: kPopup + ':' + tabId});
    port.onMessage.addListener(init);
    port.onDisconnect.addListener(connectPort);
  })();
})();

updateStateIcon(isDark);
onDarkChanged.add(val => updateStateIcon(val, null));

prefs.subscribe('popup.stylesFirst', (key, stylesFirst) => {
  $rootCL.toggle('styles-first', stylesFirst);
  $rootCL.toggle('styles-last', !stylesFirst);
}, true);
prefs.subscribe('disableAll', (key, val) => {
  updateStateIcon(null, val);
  $id('disableAll-label').title = t('masterSwitch') + ':\n' +
    t(val ? 'disableAllStylesOff' : 'genericEnabledLabel');
}, true);

/** Checks if the popup is auto-sized which happens both on desktop & mobile (Vivaldi etc.) */
async function onWindowResize() {
  await new Promise(requestAnimationFrame);
  const root = document.documentElement;
  const h = root.clientHeight;
  // Ignoring random small heights in desktop Firefox as it progressively resizes the popup
  if ((!FIREFOX || isFullscreenWidth || h > 300) && root.scrollHeight > h) {
    // -1px for old Chrome which leaves empty space in place of scrollbar that we hide here
    setPopupHeight(h - (CHROME < 125) + 'px');
  }
}

function setPopupHeight(h) {
  window.off('resize', onWindowResize);
  resized = document.body.style.maxHeight = h;
}

/** @param {PopupData} data */
async function initPopup({frames, ping0, tab, urlSupported}) {
  let el;
  if (tabUrl) {
    blockPopup(false);
    $rootCL.remove(UNREACHABLE, 'search-results-shown');
    $('#write-style').textContent = '';
  } else {
    if (isFullscreenWidth || isSidebar) {
      $rootCL.add('maximized');
    } else {
      const kPopupWidth = 'popupWidth';
      prefs.subscribe([kPopupWidth, 'popupWidthMax'], (key, val) => {
        document.body.style[`${key === kPopupWidth ? 'min' : 'max'}-width`] =
          clamp(val, 200, 800) + 'px';
      }, true);
    }
    setupLivePrefs();
    if (prefs.__values[pPopupTogglerExpanded])
      $('#toggler details').open = true;
    el = $$('#toggler label')[1];
    el.title = el.title.replace('<', MAC ? '<⌥' : '<Alt-');

    for (el of $$('link[media=print]')) {
      el.removeAttribute('media');
    }
  }
  tabId = tab.id;
  tabUrl = frames[0].url;
  tabUrlSupported = urlSupported;
  frames.forEach(createWriterElement);

  if ($('.match .match:not(.dupe),' + WRITE_FRAME_SEL)) {
    $id('write-style').append(Object.assign(template.writeForFrames, {
      onclick() {
        this.remove();
        $id('write-style').classList.add('expanded');
      },
    }));
  }

  if (ping0) return;

  const isStore =
    __.B_FIREFOX || __.B_ANY && FIREFOX ? tabUrl.startsWith('https://addons.mozilla.org/') :
      OPERA ? tabUrl.startsWith('https://addons.opera.com/') :
        tabUrl.startsWith('https://chrome.google.com/webstore/') ||
        tabUrl.startsWith('https://chromewebstore.google.com/');
  blockPopup();
  if ((__.B_CHROME || __.B_ANY && CHROME) && isStore || !urlSupported) {
    return;
  }

  for (let t2 = performance.now() + 1000; performance.now() < t2;) {
    if (await API.tabs.ping(tabId)) {
      blockPopup(false);
      return;
    }
    if (tab.status === 'complete'
    && (__.B_CHROME || __.B_ANY && CHROME || tab.url !== kAboutBlank)) {
      break;
    }
    // FF and some Chrome forks (e.g. CentBrowser) implement tab-on-demand
    // so we'll wait a bit to handle popup being invoked right after switching
    await sleep();
    tab = await getActiveTab();
  }

  let info;
  if (__.B_CHROME || __.B_ANY && CHROME) {
    info = template.unreachableInfo;
  } else if (__.B_FIREFOX || __.B_ANY && FIREFOX) {
    info = $(selUnstylable);
    info.$('a').title = [
      !isStore && t('unreachableCSP', t('optionsAdvancedPatchCsp')),
      isStore && t(FIREFOX >= 59 ? 'unreachableAMOHint' : 'unreachableMozSiteHintOldFF'),
      FIREFOX >= 60 && t('unreachableMozSiteHint'),
    ].filter(Boolean).join('\n');
    info.$('span').textContent = t('unreachableAMO');
  }
  let fileHint = tabUrl.startsWith('file:')
    ? (!FIREFOX || FIREFOX >= 153) && 'unreachableFileHint'
    : OPERA && 'unreachableOpera';
  if (fileHint) {
    fileHint = t(fileHint);
    if (FIREFOX) fileHint = fileHint.replace('chrome://extensions', 'about:addons');
    info.append($create('div', fileHint));
  }
  $rootCL.add(UNREACHABLE);
  $('.blocked-info').replaceWith(info);
}

function blockPopup(val = true) {
  isBlocked = val;
  $rootCL.toggle('blocked', isBlocked);
}
