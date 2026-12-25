'use strict';

const fs = require('node:fs');
const { playerForExt, normalizeExt, SUPPORTED_EXTS } = require('./players');
const { LANGUAGES, languageNamedBy } = require('./languages');

const TEXT_FIELDS = ['thumbnail', 'description'];
const HIGHEST_RATING = 10;

function isNonEmptyText(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isLanguage(value) {
  return isNonEmptyText(value) && Boolean(languageNamedBy(value));
}

function isOptionalListOfNames(value) {
  return value === undefined || (Array.isArray(value) && value.every(isNonEmptyText));
}

/** What is wrong with the fields a movie and a series both have, or null. */
function findSharedFormatError(entry) {
  if (!isObject(entry)) return 'must be an object';
  if (!isNonEmptyText(entry.title)) return 'needs a "title"';
  if (!isNonEmptyText(entry.ext)) return `needs an "ext" (one of: ${SUPPORTED_EXTS.join(', ')})`;
  if (!playerForExt(entry.ext)) {
    return `has ext "${entry.ext}", which no player handles (use one of: ${SUPPORTED_EXTS.join(', ')})`;
  }
  if (entry.language !== undefined && !isLanguage(entry.language)) {
    return `has an unknown "language" (use one of: ${LANGUAGES.join(', ')})`;
  }
  if (!isOptionalListOfNames(entry.genres)) return 'needs "genres" as an array of names, e.g. ["Hài"]';
  if (!isOptionalListOfNames(entry.countries)) return 'needs "countries" as an array of names, e.g. ["Hàn Quốc"]';
  for (const field of TEXT_FIELDS) {
    if (entry[field] !== undefined && !isNonEmptyText(entry[field])) {
      return `has an empty "${field}"; fill it in or leave the field out`;
    }
  }
  const hasValidYear = entry.year === undefined || (Number.isInteger(entry.year) && entry.year > 0);
  if (!hasValidYear) return 'needs "year" as a whole number, e.g. 2024';
  const hasValidRating = entry.rating === undefined
    || (typeof entry.rating === 'number' && entry.rating >= 0 && entry.rating <= HIGHEST_RATING);
  if (!hasValidRating) return `needs "rating" as a number from 0 to ${HIGHEST_RATING}, e.g. 8.5`;
  return null;
}

function findVideoError(movie) {
  if (!isNonEmptyText(movie.url)) return 'needs a "url"';
  if (movie.subtitle !== undefined && !isNonEmptyText(movie.subtitle)) {
    return 'has an empty "subtitle"; fill it in or leave the field out';
  }
  return null;
}

function findEpisodeFormatError(episode) {
  if (!isObject(episode)) return 'must be an object';
  if (episode.name !== undefined && !isNonEmptyText(episode.name)) {
    return 'needs "name" as text, e.g. "1"; leave the field out to number the episode by its position';
  }
  return findVideoError(episode);
}

function findEpisodesError(series) {
  if (!Array.isArray(series.episodes) || series.episodes.length === 0) {
    return 'needs "episodes" as an array of { "name", "url" } with at least one episode';
  }
  for (const [index, episode] of series.episodes.entries()) {
    const episodeError = findEpisodeFormatError(episode);
    if (episodeError) return `has episode #${index + 1}, which ${episodeError}`;
  }
  return null;
}

/** What is wrong with the versions of an entry in other languages, or null. findStreamError checks the url, or the episodes, of one. */
function findOtherVersionsError({ language, otherVersions = [] }, findStreamError) {
  if (!Array.isArray(otherVersions)) return 'needs "otherVersions" as an array of versions, each with its "language"';
  if (otherVersions.length > 0 && language === undefined) return 'has "otherVersions", so it needs a "language" of its own';

  const languagesTaken = [languageNamedBy(language)];
  for (const [index, version] of otherVersions.entries()) {
    const describe = (problem) => `has version #${index + 1} in "otherVersions", which ${problem}`;
    if (!isObject(version)) return describe('must be an object');
    if (!isLanguage(version.language)) return describe(`needs a "language" (one of: ${LANGUAGES.join(', ')})`);
    const versionLanguage = languageNamedBy(version.language);
    if (languagesTaken.includes(versionLanguage)) return describe(`is a second one in "${versionLanguage}"`);
    languagesTaken.push(versionLanguage);
    const streamError = findStreamError(version);
    if (streamError) return describe(streamError);
  }
  return null;
}

function findMovieFormatError(movie) {
  return findSharedFormatError(movie) || findVideoError(movie) || findOtherVersionsError(movie, findVideoError);
}

function findSeriesFormatError(series) {
  return findSharedFormatError(series)
    || findEpisodesError(series)
    || findOtherVersionsError(series, findEpisodesError);
}

function tidySharedFields(entry) {
  const tidy = {
    title: entry.title.trim(),
    ext: normalizeExt(entry.ext),
    genres: (entry.genres || []).map((genre) => genre.trim()),
  };
  if (entry.language) tidy.language = languageNamedBy(entry.language);
  if ((entry.countries || []).length) tidy.countries = entry.countries.map((country) => country.trim());
  if (entry.year !== undefined) tidy.year = entry.year;
  if (entry.rating !== undefined) tidy.rating = entry.rating;
  for (const field of TEXT_FIELDS) {
    if (entry[field]) tidy[field] = entry[field].trim();
  }
  return tidy;
}

function tidyVideo(movie) {
  const tidy = { url: movie.url.trim() };
  if (movie.subtitle) tidy.subtitle = movie.subtitle.trim();
  return tidy;
}

function tidyEpisodes(series) {
  return {
    episodes: series.episodes.map((episode, index) => ({
      name: episode.name === undefined ? String(index + 1) : episode.name.trim(),
      ...tidyVideo(episode),
    })),
  };
}

/** An entry's own streams and, when it has any, those of its versions in other languages. */
function tidyVersions(entry, tidyStreams) {
  const tidy = tidyStreams(entry);
  if ((entry.otherVersions || []).length) {
    tidy.otherVersions = entry.otherVersions.map((version) => ({
      language: languageNamedBy(version.language),
      ...tidyStreams(version),
    }));
  }
  return tidy;
}

/**
 * Reads a JSON array file and returns each entry tidied. Throws an error that
 * names the first entry that does not fit the format.
 */
function readEntries(file, { entryLabel, holds, findFormatError, tidy }) {
  if (!fs.existsSync(file)) return [];

  let entries;
  try {
    entries = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`${file} is not valid JSON: ${error.message}`);
  }
  if (!Array.isArray(entries)) throw new Error(`${file} must hold a JSON array of ${holds}`);

  return entries.map((entry, index) => {
    const formatError = findFormatError(entry);
    if (formatError) {
      const title = entry && isNonEmptyText(entry.title) ? ` ("${entry.title}")` : '';
      throw new Error(`${entryLabel} #${index + 1}${title} in ${file} ${formatError}`);
    }
    return tidy(entry);
  });
}

/**
 * Reads the movie list: a JSON array of { title, url, ext, genres } plus the
 * optional language, countries, year, rating, description, thumbnail, subtitle and otherVersions, an array of
 * { language, url } plus an optional subtitle.
 */
function readCatalog(catalogFile) {
  return readEntries(catalogFile, {
    entryLabel: 'Movie',
    holds: 'movies',
    findFormatError: findMovieFormatError,
    tidy: (movie) => ({ ...tidySharedFields(movie), ...tidyVersions(movie, tidyVideo) }),
  });
}

/**
 * Reads the series list: a JSON array of { title, ext, genres, episodes } plus the optional language, countries, year,
 * rating, description, thumbnail and otherVersions, an array of { language, episodes }. An episode is { name, url }
 * plus an optional subtitle; without a name it is named by its position, "1" for the first.
 */
function readSeriesCatalog(seriesFile) {
  return readEntries(seriesFile, {
    entryLabel: 'Series',
    holds: 'series',
    findFormatError: findSeriesFormatError,
    tidy: (series) => ({ ...tidySharedFields(series), ...tidyVersions(series, tidyEpisodes) }),
  });
}

module.exports = { readCatalog, readSeriesCatalog };
