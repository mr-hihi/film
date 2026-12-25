'use strict';

const { slugify } = require('./slug');

// What a version of a movie or series is made for, as motchill names it: read, or heard, in Vietnamese.
const SUBTITLED_LANGUAGES = ['Vietsub'];
const VOICED_LANGUAGES = ['Thuyết Minh', 'Lồng Tiếng'];
const LANGUAGES = [...SUBTITLED_LANGUAGES, ...VOICED_LANGUAGES, 'Engsub'];

/** The language a text starts with, in any letter case and with or without marks: "Thuyết Minh VIEON" is "Thuyết Minh". */
function languageNamedBy(text) {
  const slug = slugify(text);
  return LANGUAGES.find((language) => slug.startsWith(slugify(language)));
}

module.exports = { SUBTITLED_LANGUAGES, VOICED_LANGUAGES, LANGUAGES, languageNamedBy };
