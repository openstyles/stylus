'use strict';

const {getInlinedConsts} = require('../tools/util');
Object.defineProperties(global, getInlinedConsts({}, {describe: true}));
