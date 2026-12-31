import {tryJSONparse} from '@/js/util';

// Only expose switches without dedicated controls. Other CodeMirror options
// can require functions, change the input widget or disable editing entirely.
export const switches = [
  'lineWiseCopyCut',
  'pasteLinesPerSelection',
  'resetSelectionOnContextMenu',
  'showCursorWhenSelecting',
  'dragDrop',
  'electricChars',
  'spellcheck',
  'autocorrect',
];

export function editorOptions(options) {
  return Object.fromEntries(Object.entries(options)
    .filter(([name]) => switches.includes(name)));
}

export function updateEditorOptions(options, text) {
  const values = tryJSONparse(text);
  if (!values || typeof values !== 'object' || Array.isArray(values)) return;
  for (const [name, value] of Object.entries(values)) {
    if (!switches.includes(name) || typeof value !== 'boolean') return;
  }
  // Existing custom overrides outside this dialog survive edits and resets.
  const result = {...options};
  for (const name of switches) delete result[name];
  return Object.assign(result, values);
}
