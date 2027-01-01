// Display the live configuration as a reference, excluding the document itself.
// JSON.stringify already skips callbacks, but would show regular expressions as {}.
export function formatEditorOptions(options) {
  const sorted = {};
  for (const key of Object.keys(options).sort()) {
    if (key !== 'value') sorted[key] = options[key];
  }
  return JSON.stringify(sorted, (key, val) => val instanceof RegExp ? undefined : val, 2);
}

export function parseEditorOptions(text) {
  try {
    const options = JSON.parse(text, (key, val) => {
      // The settings are merged recursively into CodeMirror.defaults.
      if (key === '__proto__' || key === 'constructor' || key === 'prototype')
        throw new SyntaxError();
      return val;
    });
    if (options && typeof options === 'object' && !Array.isArray(options)) return options;
  } catch {}
}
