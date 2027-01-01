'use strict';

const fs = require('fs').promises;
const chalk = require('chalk').default;
const csslint = require('csslint-mod').default;
const postcss = require('postcss');
const {SRC} = require('../tools/util');

(async () => {
  process.stdout.write('Linting own CSS');
  const jobs = [];
  const evidenceSize = 2;
  let pc, pcPlugins, err;
  for await (const file of fs.glob(SRC + '**/*.css'))
    jobs.push(processFile(file));
  await Promise.allSettled(jobs);
  console.log();
  process.exit(err ? 1 : 0);

  async function processFile(file) {
    let text = await fs.readFile(file, 'utf8');
    let lines, fileErr;
    if (/\$\w|@import\s+['"][@.]/.test(text)) {
      pcPlugins ||= [
        require('postcss-import'),
        require('postcss-simple-vars'),
      ];
      pc = postcss(pcPlugins);
      text = await pc.process(text, {map: false, from: file});
      text = text.css;
    }
    for (const m of csslint.verify(text, {
      'duplicate-properties': 1,
      'errors': 2,
      'known-properties': 1,
      'known-pseudos': 1,
      'selector-newline': 1,
      'simple-not': 2,
      'warnings': 1,
    }).messages) {
      lines ??= text.split('\n');
      const from = m.line - evidenceSize - 1;
      const evidence = lines.slice(from, m.line + evidenceSize).map((s, i) => {
        i += from + 1;
        s = `${i}: ${s}\n`;
        return '\t' + (i === m.line ? chalk.underline(s) : s);
      });
      const msg = `${chalk.bold(file.slice(SRC.length))} [${m.rule.id}] ${m.message}\n` +
        chalk.dim(evidence.join(''));
      const isErr = m.type === 'error';
      if (!isErr) console.log(msg);
      fileErr ||= isErr;
      err ||= isErr;
    }
    if (!fileErr) process.stdout.write('.');
  }
})();
