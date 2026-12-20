'use strict';

const { slugify } = require('./slug');
const { ENGLISH_SPEAKING_COUNTRIES, CHINESE_SPEAKING_COUNTRIES } = require('./countries');

const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const DESCRIBED_SCHEMA_TYPES = ['Movie', 'TVSeries'];
const HIGHEST_RATING = 10;
const DETAIL_FIELDS = ['year', 'countries', 'rating', 'description'];
// Servers, by the "data-source" of their button, whose video files are served to motchill's own pages only
// (CORS), so their streams do not play from another site.
const SERVERS_FOR_MOTCHILL_PAGES_ONLY = ['vs'];
// The only countries whose series a crawl adds: the series of every country are more than the repo should carry.
const SERIES_COUNTRIES_TO_CRAWL = [...ENGLISH_SPEAKING_COUNTRIES, 'Hàn Quốc', ...CHINESE_SPEAKING_COUNTRIES, 'Nhật Bản'];
const OLDEST_SERIES_YEAR_TO_CRAWL = 2000;

/**
 * A copy of a text cut out of a page. The engine keeps a whole page in memory for as long as any piece cut
 * from it is in use, and a crawl keeps thousands of such pieces: links, titles, episode names.
 */
function copyOutOfPage(text) {
  return Buffer.from(text, 'utf8').toString('utf8');
}

function decodeHtmlEntities(text) {
  return copyOutOfPage(text).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, name) => {
    if (name[0] !== '#') return NAMED_ENTITIES[name.toLowerCase()] ?? entity;
    const codePoint = name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return String.fromCodePoint(codePoint);
  });
}

function readText(html) {
  return decodeHtmlEntities(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim().normalize('NFC');
}

/** The <dd> that follows a <dt> label in the info table of a movie page. */
function readInfoField(moviePageHtml, label) {
  const field = moviePageHtml.match(new RegExp(`<dt>\\s*${label}\\s*:?\\s*</dt>\\s*<dd[^>]*>([\\s\\S]*?)</dd>`));
  return field ? field[1] : '';
}

/** What the movie page says about the movie in its schema.org JSON-LD block, or {} when it has none. */
function readMovieSchema(moviePageHtml) {
  for (const block of moviePageHtml.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      const schema = JSON.parse(block[1]);
      if (schema && DESCRIBED_SCHEMA_TYPES.includes(schema['@type'])) return schema;
    } catch {
      continue;
    }
  }
  return {};
}

/** The viewers' score out of 10 with one decimal; a movie nobody has voted on has none. */
function readRating(movieSchema) {
  const votes = movieSchema.aggregateRating;
  if (!votes || !(Number(votes.ratingCount) > 0)) return undefined;
  const score = Number(votes.ratingValue);
  return score >= 0 && score <= HIGHEST_RATING ? Math.round(score * 10) / 10 : undefined;
}

function listPageUrl(listUrl, pageNumber) {
  const firstPageUrl = listUrl.endsWith('/') ? listUrl : `${listUrl}/`;
  return pageNumber === 1 ? firstPageUrl : `${firstPageUrl}page/${pageNumber}/`;
}

/**
 * Movies shown on one page of a list, in page order (newest first), with the number of the last page of
 * that list. latestEpisodeNumber is the number in the item's label ("Tập 6", "Hoàn Tất (24/24)"), if any.
 */
function readMovieList(listPageHtml, listUrl) {
  const listStart = listPageHtml.indexOf('class="list-films');
  const listHtml = listStart === -1 ? '' : listPageHtml.slice(listStart, listPageHtml.indexOf('</ul>', listStart));

  const movies = [];
  for (const item of listHtml.split('<li').slice(1)) {
    const pageLink = item.match(/href="([^"]+\/phim\/[^"]+)"/);
    if (!pageLink) continue;
    const poster = item.match(/data-original="([^"]+)"/);
    const label = item.match(/<span class="label">([^<]*)<\/span>/);
    const episodeNumber = label ? label[1].match(/\d+/) : null;
    movies.push({
      pageUrl: new URL(decodeHtmlEntities(pageLink[1]), listUrl).href,
      poster: poster ? new URL(decodeHtmlEntities(poster[1]), listUrl).href : '',
      latestEpisodeNumber: episodeNumber ? Number(episodeNumber[0]) : undefined,
    });
  }

  const pageNumbers = [...listPageHtml.matchAll(/class="page-numbers[^>]*href="[^"]*\/page\/(\d+)\/?"/g)]
    .map((pageLink) => Number(pageLink[1]));
  return { movies, lastPageNumber: Math.max(1, ...pageNumbers) };
}

/** The names an info field of a movie page links to, such as its genres. */
function readLinkedNames(moviePageHtml, label) {
  return [...readInfoField(moviePageHtml, label).matchAll(/<a[^>]*>([\s\S]*?)<\/a>/g)]
    .map((link) => readText(link[1]))
    .filter(Boolean);
}

/** Title, year, countries, genres, rating, description and the link to the watch page, read from a movie page. */
function readMovieDetails(moviePageHtml, moviePageUrl) {
  const title = moviePageHtml.match(/<h1>\s*<span class="title">([\s\S]*?)<\/span>/);
  const year = readText(readInfoField(moviePageHtml, 'Năm sản xuất')).match(/\d{4}/);
  const countries = readLinkedNames(moviePageHtml, 'Quốc gia');
  const watchLink = moviePageHtml.match(/btn-stream-link"\s+href="([^"]+)"/);
  const movieSchema = readMovieSchema(moviePageHtml);
  const description = typeof movieSchema.description === 'string' ? readText(movieSchema.description) : '';

  return {
    title: title ? readText(title[1]) : '',
    year: year ? Number(year[0]) : undefined,
    countries: countries.length ? countries : undefined,
    genres: readLinkedNames(moviePageHtml, 'Thể loại'),
    rating: readRating(movieSchema),
    description: description || undefined,
    watchPageUrl: watchLink ? new URL(decodeHtmlEntities(watchLink[1]), moviePageUrl).href : '',
  };
}

function playsFromAnotherSite(streamButton) {
  const server = streamButton.match(/data-source="([^"]*)"/);
  return !server || !SERVERS_FOR_MOTCHILL_PAGES_ONLY.includes(server[1]);
}

/**
 * The HLS playlist of the episode on a watch page, and the episodes the first server lists, each with its
 * own watch page. A page listing several episodes belongs to a series.
 */
function readWatchPage(watchPageHtml) {
  const streamButton = [...watchPageHtml.matchAll(/<a\b[^>]*class="[^"]*streaming-server[^>]*>/g)]
    .map((button) => button[0])
    // A new episode's first button can carry an empty link until that server has the video.
    .find((button) => /data-type="m3u8"/.test(button) && /data-link="[^"]+"/.test(button) && playsFromAnotherSite(button));
  const streamLink = streamButton ? streamButton.match(/data-link="([^"]+)"/) : null;

  const episodes = [];
  for (const link of watchPageHtml.matchAll(/<a\b[^>]*href="([^"]+\/xem-phim\/[^"]+-sv-0\/?)"[^>]*>([\s\S]*?)<\/a>/g)) {
    const watchPageUrl = decodeHtmlEntities(link[1]);
    if (episodes.some((episode) => episode.watchPageUrl === watchPageUrl)) continue;
    episodes.push({ name: readText(link[2]) || String(episodes.length + 1), watchPageUrl });
  }
  // A single movie can list two "episodes" that are the same film in another dub: "Full" and "Thuyết Minh".
  const hasFullMovie = episodes.some((episode) => /\/tap-full-sv-0\/?$/.test(episode.watchPageUrl));
  return {
    streamUrl: streamLink ? decodeHtmlEntities(streamLink[1]).replace(/^http:\/\//i, 'https://') : '',
    isSeries: episodes.length > 1 && !hasFullMovie,
    episodes,
  };
}

/**
 * Appends crawled movies, or crawled series, the catalog does not hold yet. One already there, by its source
 * page or (a movie) by its stream url, is left as it is so hand edits stay.
 */
function addCrawledMovies(catalog, crawledMovies) {
  const knownSources = new Set(catalog.map((movie) => movie.source).filter(Boolean));
  const knownUrls = new Set(catalog.map((movie) => movie.url).filter(Boolean));

  const merged = [...catalog];
  for (const movie of crawledMovies) {
    if (knownSources.has(movie.source) || knownUrls.has(movie.url)) continue;
    knownSources.add(movie.source);
    if (movie.url) knownUrls.add(movie.url);
    merged.push(movie);
  }
  return merged;
}

/**
 * True when one of a series' countries is among SERIES_COUNTRIES_TO_CRAWL, in any letter case, and its year is not
 * before OLDEST_SERIES_YEAR_TO_CRAWL. A series naming no country is not crawled; one naming no year is.
 */
function isSeriesToCrawl({ countries, year }) {
  const slugsToCrawl = SERIES_COUNTRIES_TO_CRAWL.map(slugify);
  const isCountryToCrawl = (countries || []).some((country) => slugsToCrawl.includes(slugify(country)));
  return isCountryToCrawl && !(year < OLDEST_SERIES_YEAR_TO_CRAWL);
}

/** True when the catalog series holds as many episodes as the list page says are out. */
function hasEveryReleasedEpisode(series, latestEpisodeNumber) {
  return latestEpisodeNumber !== undefined && series.episodes.length >= latestEpisodeNumber;
}

/** The episodes a watch page lists that the catalog series does not hold yet, matched by name. */
function findNewEpisodes(series, listedEpisodes) {
  const knownNames = new Set(series.episodes.map((episode) => episode.name));
  return listedEpisodes.filter((episode) => !knownNames.has(episode.name));
}

/**
 * The catalog series with the crawled episodes it lacks, by name and by stream url, added after the ones
 * it has, which stay as they are. Returns the same series when it gains none.
 */
function addNewEpisodes(series, crawledEpisodes) {
  const knownNames = new Set(series.episodes.map((episode) => episode.name));
  const knownUrls = new Set(series.episodes.map((episode) => episode.url));

  const episodes = [...series.episodes];
  for (const episode of crawledEpisodes) {
    if (knownNames.has(episode.name) || knownUrls.has(episode.url)) continue;
    knownNames.add(episode.name);
    knownUrls.add(episode.url);
    episodes.push(episode);
  }
  return episodes.length === series.episodes.length ? series : { ...series, episodes };
}

function lacksDetails(movie) {
  return DETAIL_FIELDS.some((field) => movie[field] === undefined);
}

/**
 * The catalog movie with the year, countries, rating and description it lacks taken from
 * its movie page; a field it already has is kept, so hand edits stay. Returns
 * the same movie when the page adds nothing.
 */
function fillMissingDetails(movie, details) {
  const found = {};
  for (const field of DETAIL_FIELDS) {
    if (movie[field] === undefined && details[field] !== undefined) found[field] = details[field];
  }
  // Movies crawled before "year" was a field of its own carry it in the title.
  if (details.year !== undefined && movie.title === `${details.title} (${details.year})`) found.title = details.title;

  return Object.keys(found).length === 0 ? movie : { ...movie, ...found };
}

module.exports = {
  listPageUrl,
  readMovieList,
  readMovieDetails,
  readWatchPage,
  addCrawledMovies,
  isSeriesToCrawl,
  hasEveryReleasedEpisode,
  findNewEpisodes,
  addNewEpisodes,
  lacksDetails,
  fillMissingDetails,
};
