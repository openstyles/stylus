import * as chromeSync from '@/js/chrome-sync';
import {IMPORT_THROTTLE, kAppJson, kStyleIdPrefix, STORAGE_KEY, UCD} from '@/js/consts';
import {$create, $toggleDataset} from '@/js/dom';
import {animateElement, messageBox, scrollElementIntoView} from '@/js/dom-util';
import {API} from '@/js/msg-api';
import * as prefs from '@/js/prefs';
import {getMetaComment, styleJSONseemsValid, styleSectionsEqual} from '@/js/style-util';
import {MOBILE} from '@/js/ua';
import {clipString, debounce, deepCopy, deepEqual, hasOwn, isEmptyObj, t} from '@/js/util';
import {addEntryTitle, queue} from './util';

const btnImport = $id('import');
Object.assign($id('export'), {
  onclick: exportToFile,
  oncontextmenu: exportToFile,
}).on('split-btn', exportToFile);
btnImport.onclick = () => importFromFile();

Object.assign(document.body, {
  ondragover(event) {
    const hasFiles = event.dataTransfer.types.includes('Files');
    event.dataTransfer.dropEffect = hasFiles || event.target.type === 'search' ? 'copy' : 'none';
    this.classList.toggle('dropzone', hasFiles);
    if (hasFiles) {
      event.preventDefault();
      this.classList.remove('fadeout');
    }
  },
  ondragend() {
    animateElement(this, 'fadeout', 'dropzone');
  },
  ondragleave(event) {
    try {
      // in Firefox event.target could be XUL browser and hence there is no permission to access it
      if (event.target === this) {
        this.ondragend();
      }
    } catch {
      this.ondragend();
    }
  },
  ondrop(event) {
    if (event.dataTransfer.files.length) {
      event.preventDefault();
      const elOnly = $('#only-updates input');
      if (elOnly?.checked) elOnly.click();
      importFromFile(event.dataTransfer.files[0]);
    }
    /* Run import first for a while, then run fadeout which is very CPU-intensive in Chrome */
    setTimeout(() => this.ondragend(), 250);
  },
});

async function collectSettings() {
  const [order, lz] = await Promise.all([
    API.styles.getOrder(),
    chromeSync.getLZValues(),
  ]);
  const prefsObj = deepCopy(prefs.__values);
  // The choice in the import report belongs to the user, not to the backup or Undo.
  delete prefsObj.importStyleStates;
  for (const key in prefsObj)
    if (!hasOwn(prefs.__defaults, key))
      delete prefsObj[key];
  return {
    [STORAGE_KEY]: prefsObj,
    order,
    ...lz,
  };
}

async function importFromFile(file) {
  let resolve, reject;
  const el = $tag('input');
  const textPromise = new Promise((...args) => ([resolve, reject] = args));
  try {
    if (file) {
      readFile();
    } else {
      el.style.display = 'none';
      el.type = 'file';
      el.accept = kAppJson + (MOBILE ? ',text/plain,.json'/*for GDrive-like apps*/ : '');
      el.acceptCharset = 'utf-8';
      document.body.appendChild(el);
      el.initialValue = el.value;
      el.onchange = readFile;
      el.click();
    }
    const text = await textPromise;
    el.remove();
    if (/^\s*[[{]/.test(text)) {
      await importFromString(text);
      setTimeout(() => queue.styles.clear(), IMPORT_THROTTLE * 2);
    } else if (getMetaComment(text, '?')) {
      throw t('dragDropUsercssTabstrip');
    }
  } catch (err) {
    messageBox.alert(err.message || err);
  }
  function readFile() {
    if (!file) {
      if (el.value === el.initialValue) return resolve('');
      file = el.files[0];
    }
    if (file.size > 1e9) {
      return reject((file.size / 1e9).toFixed(1).replace('.0', '') +
        "GB backup? I don't believe you.");
    }
    const fr = new FileReader();
    fr.onloadend = () => resolve(fr.result);
    fr.onerror = reject;
    fr.readAsText(file, 'utf-8');
  }
}

async function importFromString(jsonString) {
  let json = JSON.parse(jsonString) || [];
  if (json._rev && json._rev === json.doc?._rev)
    json = [json.doc];
  const oldStyles = Array.isArray(json) && json.length ? await API.styles.getAll() : [];
  const oldStylesSet = new Set(oldStyles.sort((a, b) =>
    (a = a.customName || a.name).toLowerCase() <
    (b = b.customName || b.name).toLowerCase() ? -1 : a > b));
  const oldStylesById = new Map(oldStyles.map(style => [style.id, style]));
  const oldStylesByUuid = new Map(oldStyles.map(style => [style._id, style]));
  const oldStylesByCustomName = new Map(oldStyles
    .map(style => style.customName && [style.customName.trim(), style])
    .filter(Boolean));
  const oldStylesByName = new Map(oldStyles.map(style => [style.name.trim(), style]));
  const {order: oldOrder, [STORAGE_KEY]: oldPrefs, ...oldLZ} = await collectSettings();
  const {importStyleStates} = prefs.__values;
  const toggledIds = [];
  const items = [];
  const GROUP = 30;
  const INFO = Symbol('info'); // for private props that shouldn't be transferred into API
  const stats = {
    options: {names: [], isOptions: true, legend: 'optionsHeading'},
    added: {names: [], ids: [], legend: 'importReportLegendAdded', dirty: true},
    unchanged: {names: [], ids: [], legend: 'importReportLegendIdentical'},
    metaAndCode: {names: [], ids: [], legend: 'importReportLegendUpdatedBoth', dirty: true},
    metaOnly: {names: [], ids: [], legend: 'importReportLegendUpdatedMeta', dirty: true},
    codeOnly: {names: [], ids: [], legend: 'importReportLegendUpdatedCode', dirty: true},
    invalid: {names: [], legend: 'importReportLegendInvalid'},
  };
  let maxId = [...oldStyles, ...json].reduce((max, item) => Math.max(max, +item?.id || 0), 0);
  let order;
  btnImport.disabled = true;
  btnImport.dataset.after = `...`;
  await Promise.all(json.map(analyze));
  for (const group of items) {
    const styles = await API.styles.importMany(group);
    for (let j = 0; j < styles.length; j++) {
      const {style, err} = styles[j];
      const item = group[j];
      if (style) queue.styles.set(style.id, style);
      updateStats(style || item, item[INFO], err);
    }
  }
  // TODO: set each style's order during import on-the-fly
  await API.styles.setOrder(order);
  btnImport.disabled = false;
  delete btnImport.dataset.after;
  return done();

  function analyze(item, index) {
    if (item && !item.id && item[STORAGE_KEY]) {
      return analyzeStorage(item);
    }
    if (
      !item ||
      typeof item !== 'object' || (
        isEmptyObj(item[UCD])
          ? !styleJSONseemsValid(item)
          : typeof item.sourceCode !== 'string'
      )
    ) {
      stats.invalid.names.push(`#${index}: ${
        clipString(item && (item.customName || item.name) || '')
      }`);
      return;
    }
    item.name = item.name.trim();
    const byId = oldStylesById.get(item.id);
    const byUuid = oldStylesByUuid.get(item._id);
    const byName = oldStylesByCustomName.get(item.customName) || oldStylesByName.get(item.name);
    const oldStyle = byUuid || byId && sameStyle(byId, item) && byId || byName;
    // Not using auto-increment for new styles as it may produce an id used by a subsequent item
    item.id = oldStyle ? oldStyle.id : !byId && item.id || ++maxId;
    oldStylesByCustomName.delete(item.customName);
    oldStylesByName.delete(item.name);
    oldStylesSet.delete(oldStyle);
    const metaEqual = oldStyle && deepEqual(oldStyle, item, ['sections', 'sourceCode', '_rev']);
    const codeEqual = oldStyle && sameCode(oldStyle, item);
    if (metaEqual && codeEqual) {
      stats.unchanged.names.push(oldStyle.name);
      stats.unchanged.ids.push(oldStyle.id);
    } else {
      const i = items.length - 1;
      const group = items[i];
      (!group || group.length >= GROUP ? items[i + 1] = [] : group).push(item);
      // Compare with the backup first so the report can switch back to its state.
      item[INFO] = {oldStyle, metaEqual, codeEqual, enabled: item.enabled};
      if (!importStyleStates && oldStyle) item.enabled = oldStyle.enabled;
    }
  }

  async function analyzeStorage(storage) {
    delete storage[STORAGE_KEY].importStyleStates;
    analyzePrefs(storage[STORAGE_KEY], prefs.knownKeys, prefs.__values, true);
    delete storage[STORAGE_KEY];
    order = storage.order;
    delete storage.order;
    if (!isEmptyObj(storage)) {
      analyzePrefs(storage, Object.values(chromeSync.LZ_KEY), await chromeSync.getLZValues());
    }
  }

  function analyzePrefs(obj, validKeys, values, isPref) {
    for (const [key, val] of Object.entries(obj || {})) {
      const isValid = validKeys.includes(key);
      if (!isValid || !deepEqual(val, values[key])) {
        stats.options.names.push({name: key, val, isValid, isPref});
      }
    }
  }

  function sameCode(oldStyle, newStyle) {
    const d1 = oldStyle[UCD];
    const d2 = newStyle[UCD];
    return !d1 + !d2
      ? styleSectionsEqual(oldStyle, newStyle)
      : oldStyle.sourceCode === newStyle.sourceCode && deepEqual(d1.vars, d2.vars);
  }

  function sameStyle(oldStyle, newStyle) {
    return oldStyle.name.trim() === newStyle.name.trim() ||
      ['updateUrl', 'originalMd5', 'originalDigest']
        .some(field => oldStyle[field] && oldStyle[field] === newStyle[field]);
  }

  function updateStats(style, {oldStyle, metaEqual, codeEqual, enabled}, err) {
    if (err) {
      err = (Array.isArray(err) ? err : [err]).map(e => e.message || e).join(', ');
      stats.invalid.names.push(style.name + ' - ' + err);
      return;
    }
    if (!oldStyle) {
      stats.added.names.push(style.name);
      stats.added.ids.push(style.id);
      return;
    }
    if (!!enabled !== !!oldStyle.enabled) toggledIds.push(style.id);
    if (!metaEqual && !codeEqual) {
      stats.metaAndCode.names.push(reportNameChange(oldStyle, style));
      stats.metaAndCode.ids.push(style.id);
      return;
    }
    if (!codeEqual) {
      stats.codeOnly.names.push(style.name);
      stats.codeOnly.ids.push(style.id);
      return;
    }
    stats.metaOnly.names.push(reportNameChange(oldStyle, style));
    stats.metaOnly.ids.push(style.id);
  }

  async function done() {
    if (oldStylesSet.size)
      renderOrphans();
    scrollTo(0, 0);
    const entries = Object.entries(stats);
    const numChanged = entries.reduce((sum, [, val]) =>
      sum + (val.dirty ? val.names.length : 0), 0);
    const report = entries.map(renderStats).filter(Boolean);
    let toggling;
    if (toggledIds.length) {
      report.unshift($create('p', $create('label', [
        $create('input', {
          type: 'checkbox',
          checked: importStyleStates,
          async onchange() {
            this.disabled = true;
            try {
              await (toggling = toggleEnabled(this));
            } finally {
              this.disabled = false;
            }
          },
        }),
        t('importReportEnableDisable'),
      ])));
    }
    const {button} = await messageBox.show({
      title: t('importReportTitle'),
      contents: $create('#import', report.length ? report : t('importReportUnchanged')),
      buttons: [t('confirmClose'), numChanged && t('undo')],
      onshow: bindClick,
    });
    if (toggling) await toggling;
    if (button === 1)
      undo();
  }

  async function toggleEnabled(el) {
    const enabled = toggledIds.map(id => {
      // A delayed import notification must not render the old value after a toggle.
      queue.styles.delete(id);
      const previous = oldStylesById.get(id).enabled;
      return el.checked ? !previous : previous;
    });
    try {
      await API.styles.toggleMany(toggledIds, enabled);
      prefs.set('importStyleStates', el.checked);
    } catch (err) {
      el.checked = !el.checked;
      messageBox.alert($create('pre', err.message || Object.values(err).join('\n')));
    }
  }

  function renderStats([id, {ids, names, legend, isOptions, render}]) {
    if (!names.length) return;
    let btn;
    if (isOptions && names.some(_ => _.isValid)) {
      btn = $create('button', t('importLabel'));
      importOptions.call(btn);
    }
    return (
      $create(`details[data-id=${id}]`, {open: names.length < 10}, [
        $create('summary',
          $create('b', (isOptions ? '' : names.length + ' ') + t(legend))),
        render?.(...arguments),
        $create('p', ids
          ? $create('table', names.map(listItemsWithId, ids))
          : names.map(isOptions ? listOptions : listItems, ids)),
        btn,
      ].filter(Boolean))
    );
  }

  function renderOrphans() {
    const ids = Array.from(oldStylesSet, o => o.id);
    const buttons = [
      ['exportLabel', exportOld],
      ['disableStyleLabel', toggleOld],
      ['deleteStyleLabel', removeOld],
    ].map(([key, fn]) => Object.assign($tag('button'), {onclick: fn, innerText: t(key)}));
    const [, elToggle, elDel] = buttons;
    const elRow = $tag('p');
    elRow.append(...buttons);
    stats.orphans = {
      ids,
      names: Array.from(oldStylesSet, o => o.customName || o.name),
      legend: 'importReportLegendOrphans',
      render: () => elRow,
    };
    let del, off;
    function exportOld() {
      exportToFile(null, [...oldStylesSet], '-extras');
    }
    function removeOld() {
      del = !del;
      elToggle.disabled = del;
      updateDOM(elDel, del, 'del', del
        ? API.styles.removeMany(ids)
        : API.styles.importMany([...oldStylesSet]));
    }
    function toggleOld() {
      off = !off;
      updateDOM(elToggle, off, 'off',
        API.styles.toggleMany(ids, !off && Array.from(oldStylesSet, s => s.enabled)));
    }
    async function updateDOM(btn, state, name, promise) {
      btn.disabled = true;
      $toggleDataset(btn, 'undo', state && t('undo'));
      $toggleDataset(elRow.closest('details'), name, state);
      await promise.catch(console.warn);
      btn.disabled = false;
    }
  }

  function listOptions({name, isValid}) {
    const el = $tag(isValid ? 'div' : 'del');
    el.textContent = name + (isValid ? '' : ` (${t(stats.invalid.legend)})`);
    return el;
  }

  function listItems(name) {
    const el = $tag('div');
    el.textContent = name;
    return el;
  }

  /** @this {number[]} */
  function listItemsWithId(name, i) {
    const id = this[i];
    return $create('tr', [
      $create('td', `#${id}`),
      $create(`a[data-id=${id}][href=edit.html?id=${id}]`, name),
    ]);
  }

  async function importOptions() {
    const oldStorage = await chromeSync.get();
    const lz = {};
    for (const {name, val, isValid, isPref} of stats.options.names) {
      if (isValid) {
        if (isPref) {
          prefs.set(name, val);
        } else {
          lz[name] = val;
        }
      }
    }
    chromeSync.setLZValues(lz);
    const label = this.textContent;
    this.textContent = t('undo');
    this.onclick = async () => {
      const curKeys = Object.keys(await chromeSync.get());
      // Undo imported options without undoing a later change to the report checkbox.
      if (prefs.__values.importStyleStates) delete oldStorage[STORAGE_KEY]?.importStyleStates;
      else (oldStorage[STORAGE_KEY] ??= {}).importStyleStates = false;
      const keysToRemove = curKeys.filter(k => !hasOwn(oldStorage, k));
      await chromeSync.set(oldStorage);
      await chromeSync.remove(keysToRemove);
      this.textContent = label;
      this.onclick = importOptions;
    };
    return this;
  }

  async function undo() {
    const newIds = [
      ...stats.metaAndCode.ids,
      ...stats.metaOnly.ids,
      ...stats.codeOnly.ids,
      ...stats.added.ids,
    ];
    await API.prefs.set(oldPrefs); // must be done before removing/importing to set sync option
    await API.styles.removeMany(newIds);
    await API.styles.importMany(newIds.map(oldStylesById.get, oldStylesById).filter(Boolean));
    await API.styles.setOrder(oldOrder);
    await chromeSync.setLZValues(oldLZ);
    await messageBox.alert(newIds.length + ' ' + t('importReportUndone'),
      '', t('importReportUndoneTitle'));
  }

  function bindClick(box) {
    for (const block of box.$$('details table')) {
      block.onclick = highlightElement;
      block.onmouseover = addTitle;
    }
    function addTitle(evt, el) {
      if (el) {
        const style = oldStylesById.get(+el.dataset.id);
        if (style) addEntryTitle(el, style);
      } else if ((el = evt.target).href && !el.title)
        debounce(addTitle, 50, null, evt.target);
    }
    function highlightElement(event) {
      event.preventDefault();
      const styleElement = $id(kStyleIdPrefix + event.target.dataset.id);
      if (styleElement) {
        scrollElementIntoView(styleElement);
        animateElement(styleElement);
      }
    }
  }

  function reportNameChange(oldStyle, newStyle) {
    return newStyle.name !== oldStyle.name
      ? oldStyle.name + ' —> ' + newStyle.name
      : oldStyle.name;
  }
}

/**
 * @param {MouseEvent} [e]
 * @param {StyleObj[]} [styles]
 * @param {string} [suffix]
 */
async function exportToFile(e, styles, suffix = '') {
  e?.preventDefault();
  const keepDupSections = e && (e.type === 'contextmenu' || e.shiftKey || e.detail === 'compat');
  const data = [
    await collectSettings(),
    ...(styles || await API.styles.getAll()).map(cleanupStyle),
  ];
  const text = JSON.stringify(data, null, '  ');
  const type = kAppJson;
  const today = new Date();
  $create('a', {
    href: URL.createObjectURL(new Blob([text], {type})),
    download: 'stylus-' + // YYYY-MM-DD-HH-mm
      today.toLocaleString('sv').replace(/[\s:]/g, '-').slice(0, -3) + suffix + '.json',
    type,
  }).dispatchEvent(new MouseEvent('click'));
  /** strip `sections`, `null` and empty objects */
  function cleanupStyle(style) {
    const copy = {};
    for (let [key, val] of Object.entries(style)) {
      if (key === 'sections'
        // Keeping dummy `sections` for compatibility with older Stylus
        // even in deduped backup so the user can resave/reconfigure the style to rebuild it.
          ? !style[UCD] || keepDupSections || (val = [{code: ''}])
          : typeof val !== 'object' || !isEmptyObj(val)) {
        copy[key] = val;
      }
    }
    return copy;
  }
}
