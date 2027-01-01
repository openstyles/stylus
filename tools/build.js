'use strict';

const fs = require('fs');
const {MV3, BUILD, DEV} = require('./util');
if (MV3 && BUILD !== 'chrome') {
  const chalk = require('chalk').default;
  console.error(chalk.red(`MV3 build is only supported for ${chalk.underline('chrome')} target`));
  process.exit(1);
}

const {rspack} = require('@rspack/core');
const config = require('./webpack.config.js');
const {DST} = require('./webpack.vars');

if (!DEV) config.mode = 'production';
if (!DEV && fs.existsSync(DST))
  for (const file of fs.readdirSync(DST))
    fs.rmSync(DST + file, {recursive: true});

const cb = (err, stats) => {
  if (err) {
    console.error(err, ...[err.details].filter(Boolean));
    if (!DEV) process.exit(1);
  } else {
    console.log(stats.toString({
      all: false,
      colors: true,
      assets: true,
      chunks: true,
      reasons: true,
      timings: true,
      warnings: true,
      errors: true,
    }));
  }
};
const compiler = rspack(config, !DEV && cb);

if (DEV) compiler.watch(config, cb);
