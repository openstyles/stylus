'use strict';

const HtmlWebpackPlugin = require('html-webpack-plugin');
const {MV3} = require('./util');
const {JS, GET_CLIENT_DATA} = require('./webpack.vars');

/** @type {import('html-webpack-plugin').HtmlTagObject} */
const GET_CLIENT_DATA_TAG = {
  tagName: 'script',
  attributes: {src: `${JS}${GET_CLIENT_DATA}.js`},
};

module.exports = class ScriptTagsPlugin {
  apply(compiler) {
    compiler.hooks.compilation.tap(this.constructor.name, compilation => {
      HtmlWebpackPlugin.getCompilationHooks(compilation).alterAssetTagGroups.tapAsync(
        this.constructor.name,
        (data, cb) => {
          const {bodyTags: body, headTags: head} = data;
          // The main entry goes into BODY to improve performance (2x in manage.html)
          head.push(...body.splice(0, body.length - 1));
          if (MV3) head.splice(head.findIndex(t => t.tagName === 'script'), 0, GET_CLIENT_DATA_TAG);
          cb(null, data);
        }
      );
    });
  }
};
