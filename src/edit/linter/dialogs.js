import {getLZValue, LZ_KEY, setLZValue} from '@/js/chrome-sync';
import {$create, $createFragment, $createLink} from '@/js/dom';
import {t} from '@/js/util';
import {helpPopup, showJSONConfig, worker} from '../util';
import {DEFAULTS} from './defaults';
import {curLinter} from './engines';
import {getIssues} from './reports';

/** @type {{csslint:{}, stylelint:{}}} */
const RULES = {};
const KNOWN_RULES = {};
const defaultConfig = {};
const linterTitles = ['CSSLint-mod', 'Stylelint'];
const linterLinks = [
  'https://github.com/CSSLint/csslint/wiki/Rules',
  'https://stylelint.io/user-guide/rules/',
];
let knownRules;
let isStylelint;

export async function showLintConfig() {
  RULES[curLinter] ||= await worker.getRules(curLinter);
  isStylelint = curLinter === 'stylelint';
  const config = await getLZValue(LZ_KEY[curLinter]);
  const defaults = DEFAULTS[curLinter];
  const title = t('linterConfigPopupTitle', linterTitles[+isStylelint]);
  const activeRules = new Set(getActiveRules());
  knownRules = KNOWN_RULES[curLinter] || (
    KNOWN_RULES[curLinter] = new Set((
      isStylelint
        ? Object.keys(RULES[curLinter])
        : RULES[curLinter].map(r => r.id)
    ).sort()));
  for (const cfg of [
    config,
    !defaultConfig[curLinter] && defaults,
  ].filter(Boolean).map(getConfigRules)) {
    const missingRules = new Set(knownRules);
    for (const id in cfg) {
      if (cfg[id] && knownRules.has(id)) {
        missingRules.delete(id);
      } else if (/^[a-z]+(-[a-z]+)*$/.test(id)) {
        // Deleting unknown rules that look like a valid id but allow unusual ids for user comments
        delete cfg[id];
      }
    }
    // Not adding for stylelint because some rules expect a string value
    if (!isStylelint)
      for (const id of missingRules)
        cfg[id] = 0;
  }
  defaultConfig[curLinter] = stringifyConfig(defaults);
  const popup = await showJSONConfig(title, $create('p', [
    $createLink(linterLinks[+isStylelint], t('linterRulesLink')),
    !isStylelint ? ' ' + t('linterCSSLintSettings') : '',
  ]), {
    hintOptions: {hint},
    defaults: defaultConfig[curLinter],
    value: config && stringifyConfig({...defaults, ...config}),
    save: onConfigSave,
  });
  popup.codebox.addOverlay({
    token(stream) {
      const tok = stream.baseToken();
      if (tok && tok.type === 'string property') {
        const id = stream.string.substr(stream.pos + 1, tok.size - 2);
        if (knownRules.has(id)) {
          stream.pos += tok.size;
          return 'string-2 known-linter-rule' + (activeRules.has(id) ? ' active-linter-rule' : '');
        }
      }
      stream.pos += tok ? tok.size : 1e9;
    },
  });
}

export async function showLintHelp() {
  RULES[curLinter] ||= await worker.getRules(curLinter);
  isStylelint = curLinter === 'stylelint';
  let baseUrl, makeItem;
  if (!isStylelint) {
    baseUrl = linterLinks[0];
    makeItem = ruleID => {
      for (const rule of RULES.csslint) {
        if (rule.id === ruleID) {
          return $create('li', [
            $create('b', ruleID + ': '),
            rule.url ? $createLink(rule.url, rule.name) : $create('span', `"${rule.name}"`),
            $create('p', rule.desc),
          ]);
        }
      }
    };
  } else {
    baseUrl = linterLinks[1];
    makeItem = rule =>
      $create('li',
        rule === 'CssSyntaxError' ? rule : $createLink(baseUrl + rule, rule));
  }
  const header = t('linterIssuesHelp', '\x01').split('\x01');
  helpPopup.show(
    $createFragment([
      header[0],
      $createLink(baseUrl, linterTitles[+isStylelint]),
      header[1],
    ]),
    $create('div', [
      $create('ul.rules', getActiveRules().map(makeItem)),
      $create('button', {onclick: showLintConfig}, t('configureStyle')),
    ]));
}

function getActiveRules() {
  const all = [...getIssues()].map(issue => issue.rule);
  const uniq = new Set(all);
  return [...uniq];
}

function getLexicalDepth(lexicalState) {
  let depth = 0;
  while ((lexicalState = lexicalState.prev)) {
    depth++;
  }
  return depth;
}

function hint(cm) {
  const rules = RULES[curLinter];
  let ruleIds, options;
  if (isStylelint) {
    ruleIds = Object.keys(rules);
    options = rules;
  } else {
    ruleIds = rules.map(r => r.id);
    options = {};
  }
  const cursor = cm.getCursor();
  const {start, end, string, type, state: {lexical}} = cm.getTokenAt(cursor);
  const {line, ch} = cursor;

  const quoted = string.startsWith('"');
  const leftPart = string.slice(quoted ? 1 : 0, ch - start).trim();
  const depth = getLexicalDepth(lexical);

  const search = cm.getSearchCursor(/"([-\w]+)"/, {line, ch: start - 1});
  let [, prevWord] = search.find(true) || [];
  let words = [];

  if (depth === 1 && isStylelint) {
    words = quoted ? ['rules'] : [];
  } else if ((depth === 1 || depth === 2) && type && type.includes('property')) {
    words = ruleIds;
  } else if (depth === 2 || depth === 3 && lexical.type === ']') {
    words = !quoted ? ['true', 'false', 'null'] :
      ruleIds.includes(prevWord) && options[prevWord]?.[0] || [];
  } else if (depth === 4 && prevWord === 'severity') {
    words = ['error', 'warning'];
  } else if (depth === 4) {
    words = ['ignore', 'ignoreAtRules', 'except', 'severity'];
  } else if (depth === 5 && lexical.type === ']' && quoted) {
    while (prevWord && !ruleIds.includes(prevWord)) {
      prevWord = (search.find(true) || [])[1];
    }
    words = options[prevWord]?.slice(-1)[0] || ruleIds;
  }
  return {
    list: words.filter(word => word.startsWith(leftPart)),
    from: {line, ch: start + (quoted ? 1 : 0)},
    to: {line, ch: string.endsWith('"') ? end - 1 : end},
  };
}

function onConfigSave(json) {
  const cfg = getConfigRules(json);
  const defaults = getConfigRules(DEFAULTS[curLinter]);
  // Explicitly disabling rules enabled in our defaults but not present in the user config
  // & removing disabled rules disabled in our defaults to reduce the size of config in sync storage
  for (const id in defaults) {
    if (!(id in cfg)) cfg[id] = isStylelint ? false : 0;
    else if (!cfg[id] && !defaults[id]) delete cfg[id];
  }
  setLZValue(LZ_KEY[curLinter], json);
}

function getConfigRules(c) {
  return isStylelint ? c.rules || (c.rules = {}) : c;
}

function stringifyConfig(config) {
  return JSON.stringify(config, null, 2)
    .replace(/\[\s*(\w+)\s*,\s*{\s*("severity":\s*"\w+")\s*}\s*]/g, '[$1, {$2}]');
}
