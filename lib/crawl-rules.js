'use strict';

const { slugify } = require('./slug');
const { ENGLISH_SPEAKING_COUNTRIES, CHINESE_SPEAKING_COUNTRIES } = require('./countries');

// What a crawl may add to the catalog, whatever site it reads. Names are the Vietnamese ones the catalog uses.

// The only countries whose series a crawl adds: the series of every country are more than the repo should carry.
const SERIES_COUNTRIES_TO_CRAWL = [...ENGLISH_SPEAKING_COUNTRIES, 'Hàn Quốc', ...CHINESE_SPEAKING_COUNTRIES, 'Nhật Bản'];
// Holds for the movies and the series alike.
const OLDEST_YEAR_TO_CRAWL = 2000;
// Left out of the movies and the series alike: Southeast Asia but Việt Nam and Singapore. Sites leave some names in English.
const SOUTHEAST_ASIAN_COUNTRIES_NOT_TO_CRAWL = [
  'Thái Lan', 'Indonesia', 'Malaysia', 'Philippines', 'Campuchia', 'Cambodia', 'Lào', 'Laos', 'Myanmar', 'Brunei', 'Đông Timor',
];
const MOVIE_COUNTRIES_NOT_TO_CRAWL = ['Nga', 'Ấn Độ', ...SOUTHEAST_ASIAN_COUNTRIES_NOT_TO_CRAWL];
// Left out of the movies and the series alike.
const GENRES_NOT_TO_CRAWL = ['Kinh Dị'];
// Sites tag action and science-fiction titles as horror too: one of these genres beside it keeps the title.
const GENRES_TO_CRAWL_ANYWAY = ['Khoa Học', 'Phiêu Lưu', 'Viễn Tưởng', 'Hành Động'];

/** True when the two lists of genre or country names share one, in any letter case. */
function shareName(names, otherNames) {
  const otherSlugs = otherNames.map(slugify);
  return names.some((name) => otherSlugs.includes(slugify(name)));
}

/** False when one of a title's genres is among GENRES_NOT_TO_CRAWL and none is among GENRES_TO_CRAWL_ANYWAY. */
function hasGenresToCrawl(genres) {
  return !shareName(genres, GENRES_NOT_TO_CRAWL) || shareName(genres, GENRES_TO_CRAWL_ANYWAY);
}

/**
 * True when one of a title's countries is among those left out, unless an English-speaking country made it too:
 * Hollywood titles often name a partner country.
 */
function isLeftOutByCountry(countries, countriesNotToCrawl) {
  return shareName(countries, countriesNotToCrawl) && !shareName(countries, ENGLISH_SPEAKING_COUNTRIES);
}

/** True when a title's year is before OLDEST_YEAR_TO_CRAWL; a title naming no year is not too old. */
function isTooOldToCrawl(year) {
  return year < OLDEST_YEAR_TO_CRAWL;
}

/**
 * True when one of a series' countries is among SERIES_COUNTRIES_TO_CRAWL, no Southeast Asian country leaves it
 * out, its genres are to be crawled, and it is not too old. A series naming no country is not crawled; one naming
 * no genre or no year is.
 */
function isSeriesToCrawl({ countries = [], genres = [], year }) {
  if (!hasGenresToCrawl(genres) || isTooOldToCrawl(year)) return false;
  if (isLeftOutByCountry(countries, SOUTHEAST_ASIAN_COUNTRIES_NOT_TO_CRAWL)) return false;
  return shareName(countries, SERIES_COUNTRIES_TO_CRAWL);
}

/**
 * False when a movie's genres are not to be crawled, it is too old, or one of MOVIE_COUNTRIES_NOT_TO_CRAWL leaves
 * it out. A movie naming no genre, no country or no year is not left out for it.
 */
function isMovieToCrawl({ countries = [], genres = [], year }) {
  if (!hasGenresToCrawl(genres) || isTooOldToCrawl(year)) return false;
  return !isLeftOutByCountry(countries, MOVIE_COUNTRIES_NOT_TO_CRAWL);
}

module.exports = { isSeriesToCrawl, isMovieToCrawl };
