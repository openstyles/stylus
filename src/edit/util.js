import {CodeMirror, extraKeys, THEME_KEY} from '@/cm';
import {kAppJson} from '@/js/consts';
import {pEditorBeautifyHotkey, pEditorToggleHotkey, pKeyMap} from '@/js/consts-prefs';
import {$create, $createFragment, $root} from '@/js/dom';
import {getEventKeyName, messageBox, moveFocus} from '@/js/dom-util';
import {tHTML} from '@/js/localization';
import {createPortProxy} from '@/js/port';
import * as prefs from '@/js/prefs';
import {clipString, t, tryJSONparse} from '@/js/util';
import {workerPath} from '@/js/urls';
import editor from './editor';

export const HOTKEYS = {
  [pEditorBeautifyHotkey]: 'beautify',
  [pEditorToggleHotkey]: 'toggleStyle',
};

export const helpPopup = {
  SEL: '#help-popup',

  /**
   * @param {string|true} title - plain text or `true` to use `body` instead of .title and .contents
   * @param {AppendableElementGuts} body - Node, html or plain text
   * @param {WritableElementProps} [props] - DOM props for the popup element
   * @param {string} [id]
   * @returns {HelpPopupElement} the popup
   */
  show(title = '', body, props, id = title) {
    const div = $create(helpPopup.SEL, props);
    const old = id && $(`${helpPopup.SEL}[data-id="${CSS.escape(id)}"] > .i-close`);
    if (old) old.click();
    div.dataset.id = id;
    /** @typedef {HTMLElement & {
      _close: HTMLElement,
      _title: HTMLElement,
      _contents: HTMLElement
      onClose: Set<function>,
    }} HelpPopupElement */
    div.append(
      div._close = $create('i.i-close', {onclick: helpPopup.close}),
      div._title = $create('h2.title', title),
      div._contents = $create('.contents', body && tHTML(body)));
    document.body.append(div);
    div.onClose = new Set();
    window.on('keydown', helpPopup.close, true);
    helpPopup.originalFocus = document.activeElement;
    moveFocus(div, 0);
    return div;
  },

  close(event) {
    let el;
    const canClose =
      !event ||
      event.type === 'click' ||
      getEventKeyName(event) === 'Escape' && !$('.CodeMirror-hints, #message-box') && (
        !(el = document.activeElement) ||
        !el.closest('#search-replace-dialog')
      );
    const div = event && event.target.closest(helpPopup.SEL)
      || [...$$(helpPopup.SEL)].pop();
    if (!canClose || !div) {
      return;
    }
    if (event && (el = div.codebox) && !el.options.readOnly && !el.isClean()) {
      setTimeout(async () => {
        const ok = await messageBox.confirm(t('confirmDiscardChanges'));
        return ok && helpPopup.close();
      });
      return;
    }
    if (div.contains(document.activeElement) && (el = helpPopup.originalFocus)) {
      el.focus();
    }
    div.remove();
    for (const fn of div.onClose) fn();
    if (!$(helpPopup.SEL)) window.off('keydown', helpPopup.close, true);
    return true;
  },
};

// reroute handling to nearest editor when keypress resolves to one of these commands
export const rerouteHotkeys = {
  commands: [
    'beautify',
    'colorpicker',
    'find',
    'findNext',
    'findPrev',
    'jumpToLine',
    'nextEditor',
    'prevEditor',
    'replace',
    'replaceAll',
    'save',
    'toggleEditorFocus',
    'toggleStyle',
  ],

  toggle(enable) {
    document[enable ? 'on' : 'off']('keydown', rerouteHotkeys.handler);
  },

  handler(event) {
    const keyName = CodeMirror.keyName(event);
    if (!keyName) {
      return;
    }
    const rerouteCommand = name => {
      if (rerouteHotkeys.commands.includes(name)) {
        CodeMirror.commands[name](editor.closestVisible(event.target));
        return true;
      }
    };
    if (CodeMirror.lookupKey(keyName, CodeMirror.defaults.keyMap, rerouteCommand) === 'handled' ||
        CodeMirror.lookupKey(keyName, extraKeys, rerouteCommand) === 'handled') {
      event.preventDefault();
      event.stopPropagation();
    }
  },
};

/** @type {WorkerAPI} */
export const worker = createPortProxy(workerPath);

export function createHotkeyInput(prefId, {buttons = true, onDone}) {
  const RX_ERR = new RegExp('^(' + [
    /Space/,
    /(Shift-)?./, // a single character
    /(?=.)(Shift-?|Ctrl-?|Control-?|Alt-?|Meta-?)*(Escape|Tab|Page(Up|Down)|Arrow(Up|Down|Left|Right)|Home|End)?/,
  ].map(r => r.source || r).join('|') + ')$', 'i');
  const initialValue = prefs.__values[prefId];
  const input = $create('input', {
    spellcheck: false,
    onpaste: e => onkeydown(e, e.clipboardData.getData('text')),
    onkeydown,
  });
  buttons = buttons && [
    ['confirmOK', 'Enter'],
    ['undo', initialValue],
    ['genericResetLabel', ''],
  ].map(([label, val]) =>
    $create('button', {onclick: e => onkeydown(e, val)}, t(label)));
  const [btnOk, btnUndo, btnReset] = buttons || [];
  onkeydown(null, initialValue);
  return buttons
    ? $createFragment([input, $create('.buttons', buttons)])
    : input;

  function onkeydown(e, key) {
    let newValue;
    if (e && e.type === 'keydown') {
      key = getEventKeyName(e);
    }
    switch (e && key) {
      case 'Tab':
      case 'Shift-Tab':
        return;
      case 'BackSpace':
      case 'Delete':
        newValue = '';
        break;
      case 'Enter':
        if (input.checkValidity() && onDone) onDone(e);
        break;
      case 'Escape':
        if (onDone) onDone(e);
        break;
      default:
        newValue = key.replace(/\b.$/, c => c.toUpperCase());
    }
    if (newValue != null) {
      const error = RX_ERR.test(newValue) ? t('genericError') : '';
      if (e && !error) prefs.set(prefId, newValue);
      input.setCustomValidity(error);
      input.value = newValue;
      input.focus();
      if (buttons) {
        btnOk.disabled = Boolean(error);
        btnUndo.disabled = newValue === initialValue;
        btnReset.disabled = !newValue;
      }
    }
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
  }
}

export function openHotkeyPopup(evt) {
  evt.preventDefault();
  const bounds = this.getBoundingClientRect();
  const input = createHotkeyInput(this.dataset.pref, {onDone: helpPopup.close});
  const popup = helpPopup.show(t('helpKeyMapHotkey'), input);
  popup.style = `top: ${bounds.bottom}px; left: ${bounds.left}px; right: auto;`;
  popup.$('input').focus();
}

/**
 * @param {string | true} title
 * @param {AppendableElementGuts} html
 * @param {CodeMirror.EditorConfiguration} [options]
 * @return {HelpPopupElement & {codebox: CM}}
 */
export function showCodeMirrorPopup(title, html, options) {
  const popup = helpPopup.show(title, html, {className: 'big'});

  let cm = popup.codebox = CodeMirror(popup._contents, Object.assign({
    mode: 'css',
    lineNumbers: true,
    lineWrapping: prefs.__values['editor.lineWrapping'],
    foldGutter: true,
    gutters: ['CodeMirror-linenumbers', 'CodeMirror-foldgutter', 'CodeMirror-lint-markers'],
    matchBrackets: true,
    styleActiveLine: true,
    theme: prefs.__values[THEME_KEY],
    keyMap: prefs.__values[pKeyMap],
  }, options));
  cm.focus();

  $root.style.pointerEvents = 'none';
  popup.style.pointerEvents = 'auto';

  const onKeyDown = event => {
    if (event.key === 'Tab' && !event.ctrlKey && !event.altKey && !event.metaKey) {
      const search = $id('search-replace-dialog');
      const area = search && search.contains(document.activeElement) ? search : popup;
      moveFocus(area, event.shiftKey ? -1 : 1);
      event.preventDefault();
    }
  };
  window.on('keydown', onKeyDown, true);

  popup.onClose.add(() => {
    window.off('keydown', onKeyDown, true);
    $root.style.removeProperty('pointer-events');
    cm = popup.codebox = null;
  });

  return popup;
}

export async function showJSONConfig(title, hint, {
  defaults, value, hintOptions, parse = tryJSONparse, save,
}) {
  await import(/* webpackChunkName: "jsonlint" */'@/cm/jsonlint-bundle');
  const popup = showCodeMirrorPopup(title, hint, {
    extraKeys: {'Ctrl-Enter': onSave},
    hintOptions,
    lint: true,
    mode: kAppJson,
    value: value || defaults,
    readOnly: false,
    disableInput: false,
  });
  const cm = popup.codebox;
  popup._contents.appendChild($create('.buttons', [
    $create('button.save', {onclick: onSave, title: 'Ctrl-Enter'}, t('styleSaveLabel')),
    $create('button.cancel', {onclick: onCancel}, t('confirmClose')),
    $create('button.reset', {onclick: onReset, title: t('linterResetMessage')},
      t('genericResetLabel')),
  ]));
  cm.on('changes', updateButtons);
  updateButtons();
  return popup;

  function onCancel() {
    helpPopup.close();
    editor.closestVisible().focus();
  }

  function onReset() {
    cm.setValue(defaults);
    cm.focus();
  }

  async function onSave(event) {
    if (event instanceof Event) event.preventDefault();
    const json = parse(cm.getValue());
    if (!json) {
      await messageBox.alert(t('linterJSONError'), 'danger lint-config', title, {
        buttons: [t('confirmOK')],
      });
    } else {
      save(json);
      cm.markClean();
      updateButtons();
    }
    cm.focus();
  }

  function updateButtons() {
    popup.$('.save').disabled = cm.isClean();
    popup.$('.reset').disabled = cm.getValue() === defaults;
    popup.$('.cancel').textContent = t(cm.isClean() ? 'confirmClose' : 'confirmCancel');
  }
}

export function trimCommentLabel(str, limit = 1000) {
  // stripping /*** foo ***/ to foo
  return clipString(str.replace(/^[!-/:;=\s]*|[-#$&(+,./:;<=>\s*]*$/g, ''), limit);
}
