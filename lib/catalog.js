'use strict';

const fs = require('node:fs');
const { playerForExt, normalizeExt, SUPPORTED_EXTS } = require('./players');

const OPTIONAL_LINK_FIELDS = ['thumbnail', 'subtitle'];

function isNonEmptyText(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function findFormatError(movie) {
  if (!movie || typeof movie !== 'object' || Array.isArray(movie)) return 'must be an object';
  if (!isNonEmptyText(movie.title)) return 'needs a "title"';
  if (!isNonEmptyText(movie.url)) return 'needs a "url"';
  if (!isNonEmptyText(movie.ext)) return `needs an "ext" (one of: ${SUPPORTED_EXTS.join(', ')})`;
  if (!playerForExt(movie.ext)) {
    return `has ext "${movie.ext}", which no player handles (use one of: ${SUPPORTED_EXTS.join(', ')})`;
  }
  const hasValidGenres = movie.genres === undefined
    || (Array.isArray(movie.genres) && movie.genres.every(isNonEmptyText));
  if (!hasValidGenres) return 'needs "genres" as an array of names, e.g. ["Hài"]';
  for (const field of OPTIONAL_LINK_FIELDS) {
    if (movie[field] !== undefined && !isNonEmptyText(movie[field])) {
      return `has an empty "${field}"; give a link or leave the field out`;
    }
  }
  return null;
}

/**
 * Reads the movie list: a JSON array of { title, url, ext, genres } plus the
 * optional links thumbnail and subtitle. Throws an error that names the first
 * movie that does not fit this format.
 */
function readCatalog(catalogFile) {
  if (!fs.existsSync(catalogFile)) return [];

  let movies;
  try {
    movies = JSON.parse(fs.readFileSync(catalogFile, 'utf8'));
  } catch (error) {
    throw new Error(`${catalogFile} is not valid JSON: ${error.message}`);
  }
  if (!Array.isArray(movies)) throw new Error(`${catalogFile} must hold a JSON array of movies`);

  return movies.map((movie, index) => {
    const formatError = findFormatError(movie);
    if (formatError) {
      const title = movie && isNonEmptyText(movie.title) ? ` ("${movie.title}")` : '';
      throw new Error(`Movie #${index + 1}${title} in ${catalogFile} ${formatError}`);
    }
    const playableMovie = {
      title: movie.title.trim(),
      url: movie.url.trim(),
      ext: normalizeExt(movie.ext),
      genres: (movie.genres || []).map((genre) => genre.trim()),
    };
    for (const field of OPTIONAL_LINK_FIELDS) {
      if (movie[field]) playableMovie[field] = movie[field].trim();
    }
    return playableMovie;
  });
}

module.exports = { readCatalog };
