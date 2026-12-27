import '@/js/dom-init';
import {kNone, kSidebar} from '@/js/consts';
import {pSync} from '@/js/consts-prefs';
import {$create, $root, $toggleDataset} from '@/js/dom';
import showUnhandledError from '@/js/dom-error';
import {setupLiveDetails, setupLivePrefs} from '@/js/dom-prefs';
import {animateElement} from '@/js/dom-util';
import {onMessage} from '@/js/msg';
import {swController} from '@/js/msg-init';
import * as prefs from '@/js/prefs';
import * as syncUtil from '@/js/sync-util';
import {favicon} from '@/js/urls';
import {isSidebar, t} from '@/js/util';
import InjectionOrder from './injection-order';
import {showStyles} from './render';
import * as router from './router';
import * as sorter from './sorter';
import UpdateHistory from './updater-ui';
import {UI} from './util';
import './events';
import './incremental-search';
import './manage.css';
import './manage-table.css';
import '@/css/target-site.css';

(async () => {
  const data = __.MV3 && swController ? prefs.clientData : await prefs.clientData;
  const {badStyles} = data;
  const selectorOpts = '#manage-options-button, #sync-styles';
  setupLiveDetails();
  setupLivePrefs();
  UI.render(true);
  sorter.init();
  if (isSidebar) {
    for (const el of $$(selectorOpts))
      el.on('click', () => location.assign(`/options.html?${kSidebar}#${el.id}`));
  } else {
    router.makeToggle(selectorOpts, 'stylus-options', EmbeddedOptions);
  }
  router.makeToggle('#injection-order-button', 'injection-order', InjectionOrder);
  router.makeToggle('#update-history-button', 'update-history', UpdateHistory);
  router.update();
  showStyles(__.MV3 ? JSON.parse(data.styles || '[]') : data.styles || [], data.ids);
  if (badStyles) {
    showUnhandledError(`${t('dbError')} (${badStyles.length} ${t('importReportLegendInvalid')})`);
    console.log(badStyles);
  }
  initSyncButton(data.sync || {});
  import('./import-export');
})();

// translate CSS manually
document.styleSheets[0].insertRule(
  `:root {${[
    'genericDisabledLabel',
    'updateAllCheckSucceededSomeEdited',
    'filteredStylesAllHidden',
  ].map(id => `--${id}:"${CSS.escape(t(id))}";`).join('')
  }}`);

function initSyncButton(sync) {
  const el = $id('sync-styles');
  const elMsg = $('#backup p');
  const render = val => {
    const driveId = val.drive || prefs.__values[pSync];
    const drive = syncUtil.DRIVE_NAMES[driveId];
    const hasFav = drive && driveId !== 'webdav';
    const img = el.$('img');
    const msg = drive ? syncUtil.getStatusText(val) : '';
    el.title = t('optionsCustomizeSync');
    el.classList.toggle('icon', !hasFav);
    $toggleDataset(el, 'cloud', drive);
    elMsg.textContent = msg === syncUtil.pending || msg === syncUtil.connected ? '' : msg;
    img.hidden = !hasFav;
    img.src = hasFav ? favicon(driveId + '.com') : '';
    el.$('i').hidden = hasFav;
  };
  onMessage.set(e => {
    if (e.method === 'syncStatusUpdate') render(e.status);
  });
  prefs.subscribe(pSync, (k, v) => v === kNone && render({}));
  render(sync);
}

async function EmbeddedOptions(show, el, selector, toggler) {
  document.title = t(show ? 'optionsHeading' : 'styleManager');
  // TODO: use messageBox() or a dockable sidepanel or the chrome.sidePanel API
  if (show) {
    el = $root.appendChild($create('iframe' + selector, {src: '/options.html#' + toggler.id}));
    el.focus();
    await new Promise(resolve => (window.closeOptions = resolve));
  } else {
    el.contentDocument.activeElement?.blur(); // auto-save text input on closing
    await animateElement(el, 'fadeout');
    el.remove();
  }
}
