import {CodeMirror, THEMES} from '@/cm';
import {kEditorSettings, kExclusions, kInclusions, kNone, kOverridden} from '@/js/consts';
import {pKeyMap} from '@/js/consts-prefs';
import {$create} from '@/js/dom';
import {setupLivePrefs} from '@/js/dom-prefs';
import {onDetailsToggled} from '@/js/dom-util';
import {template, tHTML} from '@/js/localization';
import {API} from '@/js/msg-api';
import * as prefs from '@/js/prefs';
import {debounce, t, tryURL} from '@/js/util';
import {formatEditorOptions, parseEditorOptions} from './advanced-options';
import editor from './editor';
import {keymapHelp} from './keymap-help';
import {openHotkeyPopup, showJSONConfig} from './util';

// TODO: allow the user to customize which options are always shown
// TODO: decide which options are shown by default
// TODO: show all opts in a helpPopup or a dockable/movable panel

for (const [id, init, tpl] of [
  ['#options', EditorSettings, kEditorSettings],
  ['#styleOpts', StyleSettings, 'styleSettings'],
]) {
  const el = $(id);
  const onPref = (key, val) => {
    if (!val || !onDetailsToggled.delete(el) /* already ran from another subscription source */)
      return;
    prefs.unsubscribe(key, onPref);
    template[tpl] = el.appendChild($create('main', template[tpl]));
    init(el);
  };
  onDetailsToggled.set(el, onPref);
  prefs.subscribe(el.dataset.pref, onPref, true);
}

function StyleSettings(ui) {
  const AUTOSAVE_DELAY = 500; // same as config-dialog.js
  const PASS = val => val;
  const {style} = editor;
  const elAuto = ui.$('#config\\.autosave');
  const elSave = ui.$('#ss-save');
  const elUpd = ui.$('#ss-updatable');
  const pendingSetters = new Map();
  const updaters = [
    initCheckbox(elUpd, 'updatable', tryURL(style.updateUrl)?.href),
    initCheckbox('#ss-overridden', kOverridden, false),
    initInput('#ss-update-url', 'updateUrl', '', {
      validate(el) {
        elUpd.disabled = !el.value || !el.validity.valid;
        return el.validity.valid;
      },
    }),
    initRadio('ss-scheme', 'preferScheme', kNone),
    initArea(kInclusions),
    initArea(kExclusions),
  ];
  update();
  prefs.subscribe('schemeSwitcher.enabled', (_, val) => {
    ui.$('#ss-scheme-off').hidden = val !== 'never';
  }, true);
  window.on('styleSettings', update);
  elSave.onclick = save;
  setupLivePrefs(ui);

  function autosave(el, setter) {
    pendingSetters.set(el, setter);
    ui.classList.add('dirty');
    elSave.disabled = false;
    if (elAuto.checked) debounce(save, AUTOSAVE_DELAY);
  }

  function initArea(type) {
    return initInput(`#ss-${type}`, type, [], {
      get: textToList,
      set: list => list.join('\n'),
      validate(el) {
        const val = el.value;
        el.rows = val.match(/^/gm).length + !val.endsWith('\n');
      },
    });
  }

  function initCheckbox(el, key, defVal) {
    return initInput(el, key, Boolean(defVal), {dom: 'checked'});
  }

  function initInput(el, key, defVal, {
    dom = 'value', // DOM property name
    get = PASS, // transformer function(val) after getting DOM value
    set = PASS, // transformer function(val) before setting DOM value
    validate = PASS, // function(el) - return `false` to prevent saving
  } = {}) {
    if (typeof el === 'string') {
      el = ui.$(el);
    }
    el.oninput = () => {
      if (validate(el) !== false) {
        autosave(el, {dom, get, key});
      }
    };
    return () => {
      let val = style[key];
      val = set(val != null ? val : defVal);
      // Skipping if unchanged to preserve the Undo history of the input
      if (el[dom] !== val) {
        el[dom] = val;
        validate(el);
      }
    };
  }

  function initRadio(name, key, defVal) {
    ui.$(`#${name}`).oninput = e => {
      if (e.target.checked) {
        autosave(e.target, {key});
      }
    };
    return () => {
      const val = style[key] || defVal;
      const el = ui.$(`[name="${name}"][value="${val}"]`);
      el.checked = true;
    };
  }

  function save() {
    pendingSetters.forEach(saveValue);
    pendingSetters.clear();
    ui.classList.remove('dirty');
    elSave.disabled = true;
  }

  function saveValue({dom = 'value', get = PASS, key}, el) {
    if (!style.id) {
      style[key] = get(el[dom]);
      return;
    }
    return API.styles.config(style.id, key, get(el[dom]));
  }

  function textToList(text) {
    return text.split(/\n/).map(s => s.trim()).filter(Boolean);
  }

  function update() {
    updaters.forEach(fn => fn());
  }
}

function EditorSettings(ui) {
  // move 'pc' or 'mac' prefix to the end of the displayed label
  const maps = Object.keys(CodeMirror.keyMap)
    .map(name => ({
      value: name,
      name: name.replace(/^(pc|mac)(.+)/, (s, arch, baseName) =>
        baseName.toLowerCase() + '-' + (arch === 'mac' ? 'Mac' : 'PC')),
    }))
    .sort((a, b) => a.name < b.name && -1 || a.name > b.name && 1);
  const fragment = document.createDocumentFragment();
  let bin = fragment;
  let groupName;
  // group suffixed maps in <optgroup>
  maps.forEach(({value, name}, i) => {
    groupName = !name.includes('-') ? name : groupName;
    const groupWithNext = maps[i + 1] && maps[i + 1].name.startsWith(groupName);
    if (groupWithNext) {
      if (bin === fragment) {
        bin = fragment.appendChild($create('optgroup', {label: name.split('-')[0]}));
      }
    }
    const el = bin.appendChild($create('option', {value}, name));
    if (value === prefs.__defaults[pKeyMap]) {
      el.dataset.default = '';
      el.title = t('defaultTheme');
    }
    if (!groupWithNext) bin = fragment;
  });
  const selector = ui.$('#editor\\.keyMap');
  selector.textContent = '';
  selector.appendChild(fragment);

  ui.$('#editor\\.theme').append(...[
    $create('option', {value: 'default'}, t('defaultTheme')),
    ...Object.keys(THEMES).map(s => $create('option', s)),
  ]);
  ui.$('#colorpicker-settings').onclick = openHotkeyPopup;
  setupLivePrefs(ui);
  ui.$('#keyMap-help').onclick = keymapHelp;
  ui.$('#advanced-options').onclick = showAdvancedOptions;
}

async function showAdvancedOptions() {
  const key = 'editor.options';
  const hint = $create('p', tHTML(t('cm_advancedOptionsHint')));
  const link = hint.$('a');
  if (link) {
    link.href = 'https://codemirror.net/5/doc/manual.html#config';
    link.target = '_blank';
  }
  const popup = await showJSONConfig(t('cm_advancedOptions'), hint, {
    value: JSON.stringify(prefs.get(key), null, 2),
    defaults: '{}',
    parse: parseEditorOptions,
    save: values => prefs.set(key, values),
  });
  const options = editor.getEditors()[0].options;
  popup._contents.prepend($create('.advanced-options', [
    $create('div', [hint, popup.codebox.getWrapperElement()]),
    $create('div', [
      $create('p', t('cm_currentEditorOptions')),
      $create('pre', formatEditorOptions(options)),
    ]),
  ]));
  popup.codebox.focus();
  popup.codebox.refresh();
}
