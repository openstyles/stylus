import {getLZValue, LZ_KEY} from '@/js/chrome-sync';
import {onStorageChanged} from '@/js/prefs';
import {NOP} from '@/js/util';
import {buildMeta} from './usercss-manager';

/** @typedef {[string, ?string, UsercssData|false]} UsercssTemplate */
/** @type {UsercssTemplate} */
export let value;

const key = LZ_KEY.usercssTemplate;
const DEFAULT = `\
/* ==UserStyle==
@name           ${''/* just a visual reminder to keep trailing spaces */}
@namespace      github.com/openstyles/stylus
@version        1.0.0
@description    A new userstyle
@author         Me
==/UserStyle== */

`;

const parseTemplate = async str => (value = [
  DEFAULT,
  str ||= DEFAULT,
  await buildMeta(null, str).catch(NOP) || false,
]);

export const loadTemplate = () => (value ??= getLZValue(key).then(parseTemplate, console.warn));

onStorageChanged.add(changes => {
  if (changes[key])
    value = null; // will be updated next time the editor needs it
});
