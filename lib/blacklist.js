'use strict';

const fs = require('node:fs');

const LINK_START = /^https?:\/\//i;
const YEAR_AT_END = /\s*\(\d{4}\)$/;

function comparableLink(link) {
  return link.trim().replace(/\/+$/, '');
}

function comparableTitle(title) {
  return title.normalize('NFC').trim().toLowerCase();
}

/**
 * Reads the list of movies the crawler must never add: a JSON array of
 * strings, each a movie page link, a stream link or a title. Throws an error
 * that names the first entry that is not a text.
 */
function readBlacklist(blacklistFile) {
  if (!fs.existsSync(blacklistFile)) return [];

  let entries;
  try {
    entries = JSON.parse(fs.readFileSync(blacklistFile, 'utf8'));
  } catch (error) {
    throw new Error(`${blacklistFile} is not valid JSON: ${error.message}`);
  }
  if (!Array.isArray(entries)) throw new Error(`${blacklistFile} must hold a JSON array of titles or links`);

  return entries.map((entry, index) => {
    if (typeof entry !== 'string' || entry.trim() === '') {
      throw new Error(`Entry #${index + 1} in ${blacklistFile} must be a title or a link, as text`);
    }
    return entry.trim();
  });
}

/**
 * A link entry is compared with "source" and "url"; any other entry is a title,
 * matched in any letter case: without a year it matches every movie of that
 * name, with "(year)" only a title that ends in that year.
 * The caller may leave out the fields it does not know yet.
 */
function isBlacklisted(blacklist, { title, url, source }) {
  const movieLinks = [source, url].filter(Boolean).map(comparableLink);
  const movieTitles = title ? [comparableTitle(title), comparableTitle(title.replace(YEAR_AT_END, ''))] : [];

  return blacklist.some((entry) => (
    LINK_START.test(entry)
      ? movieLinks.includes(comparableLink(entry))
      : movieTitles.includes(comparableTitle(entry))
  ));
}

module.exports = { readBlacklist, isBlacklisted };
