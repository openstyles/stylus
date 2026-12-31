import {CodeMirror, THEMES} from '@/cm';
import {kAppJson, kEditorSettings, kExclusions, kInclusions, kNone, kOverridden} from '@/js/consts';
import {pKeyMap} from '@/js/consts-prefs';
import {$create} from '@/js/dom';
import {setupLivePrefs} from '@/js/dom-prefs';
import {onDetailsToggled} from '@/js/dom-util';
import {template} from '@/js/localization';
import {API} from '@/js/msg-api';
import * as prefs from '@/js/prefs';
import {debounce, t, tryURL} from '@/js/util';
import {editorOptions, switches, updateEditorOptions} from './advanced-options';
import editor from './editor';
import {keymapHelp} from './keymap-help';
import {helpPopup, openHotkeyPopup, showCodeMirrorPopup} from './util';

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

function showAdvancedOptions() {
  const key = 'editor.options';
  const hint = $create('p', {style: 'hyphens: none; overflow-wrap: normal'}, [
    t('cm_advancedOptionsHint'), ' ',
    $create('code', switches.join(', ')),
  ]);
  const popup = showCodeMirrorPopup(t('cm_advancedOptions'), hint, {
    mode: kAppJson,
    value: JSON.stringify(editorOptions(prefs.get(key)), null, 2),
    extraKeys: {'Ctrl-Enter': save},
  });
  const cm = popup.codebox;
  cm.setSize(null, 'min(42vh, 18em)');
  const error = $create('p', {role: 'alert', hidden: true}, t('cm_advancedOptionsInvalid'));
  popup._contents.append(error, $create('.buttons', [
    $create('button.save', {onclick: save, title: 'Ctrl-Enter'}, t('styleSaveLabel')),
    $create('button.cancel', {onclick: () => helpPopup.close()}, t('confirmCancel')),
    $create('button.reset', {onclick: () => cm.setValue('{}')}, t('genericResetLabel')),
  ]));
  cm.on('change', () => { error.hidden = true; });

  function save() {
    const next = updateEditorOptions(prefs.get(key), cm.getValue());
    if (!next) {
      error.hidden = false;
      cm.focus();
      return;
    }
    prefs.set(key, next);
    helpPopup.close();
  }
}
