'use strict';

const { LANGUAGES, languageNamedBy } = require('./languages');
const { slugify } = require('./slug');

const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const DESCRIBED_SCHEMA_TYPES = ['Movie', 'TVSeries'];
const HIGHEST_RATING = 10;
const DETAIL_FIELDS = ['year', 'countries', 'rating', 'description'];
const FULL_MOVIE_PAGE = /\/tap-full-sv-\d+\/?$/;
// Servers, by the "data-source" of their button, whose video files are served to motchill's own pages only
// (CORS), so their streams do not play from another site.
const SERVERS_FOR_MOTCHILL_PAGES_ONLY = ['vs'];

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
 * that list. An item's label, such as "Hoàn Tất (24/24) Vietsub + Thuyết Minh", gives latestEpisodeNumber, if
 * it has a number, and the languages it names.
 */
function readMovieList(listPageHtml, listUrl) {
  const listStart = listPageHtml.indexOf('class="list-films');
  const listHtml = listStart === -1 ? '' : listPageHtml.slice(listStart, listPageHtml.indexOf('</ul>', listStart));

  const movies = [];
  for (const item of listHtml.split('<li').slice(1)) {
    const pageLink = item.match(/href="([^"]+\/phim\/[^"]+)"/);
    if (!pageLink) continue;
    const poster = item.match(/data-original="([^"]+)"/);
    const label = readText((item.match(/<span class="label">([^<]*)<\/span>/) || [])[1] || '');
    const episodeNumber = label.match(/\d+/);
    movies.push({
      pageUrl: new URL(decodeHtmlEntities(pageLink[1]), listUrl).href,
      poster: poster ? new URL(decodeHtmlEntities(poster[1]), listUrl).href : '',
      latestEpisodeNumber: episodeNumber ? Number(episodeNumber[0]) : undefined,
      languages: LANGUAGES.filter((language) => slugify(label).includes(slugify(language))),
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
 * The versions a watch page lists, one per language, in page order, each with its episodes and their own watch
 * pages. Two blocks of one language ("Thuyết Minh VIEON", "Thuyết Minh TV360") make one version, where an
 * episode both have is the first block's. A block in no known language counts only when the page has no other.
 */
function readVersions(watchPageHtml) {
  const versions = [];
  for (const block of watchPageHtml.split('class="server-episode-block"').slice(1)) {
    const blockLanguage = languageNamedBy(readText(block.slice(block.indexOf('>') + 1, block.indexOf('</div>'))));
    for (const link of block.matchAll(/<a\b[^>]*href="([^"]+\/xem-phim\/[^"]+-sv-\d+\/?)"[^>]*>([\s\S]*?)<\/a>/g)) {
      const name = readText(link[2]);
      // A block "Vietsub + Thuyết Minh" of a movie lists the second dub as an "episode" of that name.
      const language = languageNamedBy(name) || blockLanguage;
      let version = versions.find((candidate) => candidate.language === language);
      if (!version) versions.push(version = { language, episodes: [] });
      const episode = { name: name || String(version.episodes.length + 1), watchPageUrl: decodeHtmlEntities(link[1]) };
      if (!version.episodes.some((listed) => listed.name === episode.name)) version.episodes.push(episode);
    }
  }
  const inKnownLanguages = versions.filter((version) => version.language);
  return inKnownLanguages.length ? inKnownLanguages : versions;
}

/**
 * The HLS playlist of the episode on a watch page, and the versions the page lists. A page listing several
 * episodes in one language, the "Full" one aside, belongs to a series. The "episodes" of a movie are the same film
 * from different sources, the "Full" one put first; not every one has a stream.
 */
function readWatchPage(watchPageHtml) {
  const streamButton = [...watchPageHtml.matchAll(/<a\b[^>]*class="[^"]*streaming-server[^>]*>/g)]
    .map((button) => button[0])
    // A new episode's first button can carry an empty link until that server has the video.
    .find((button) => /data-type="m3u8"/.test(button) && /data-link="[^"]+"/.test(button) && playsFromAnotherSite(button));
  const streamLink = streamButton ? streamButton.match(/data-link="([^"]+)"/) : null;

  const isFullMovie = (episode) => FULL_MOVIE_PAGE.test(episode.watchPageUrl);
  const versions = readVersions(watchPageHtml);
  const isSeries = versions.some(({ episodes }) => episodes.filter((episode) => !isFullMovie(episode)).length > 1);
  return {
    streamUrl: streamLink ? decodeHtmlEntities(streamLink[1]).replace(/^http:\/\//i, 'https://') : '',
    isSeries,
    versions: isSeries
      ? versions
      : versions.map(({ language, episodes }) => ({
        language,
        episodes: [...episodes.filter(isFullMovie), ...episodes.filter((episode) => !isFullMovie(episode))],
      })),
  };
}

/** True when two links are one movie page: motchill moves between domains and keeps the paths. */
function isSameMoviePage(source, otherSource) {
  return Boolean(source) && Boolean(otherSource) && pathOfLink(source) === pathOfLink(otherSource);
}

function pathOfLink(link) {
  return link.replace(/^https?:\/\/[^/]+/i, '');
}

/**
 * Appends crawled movies, or crawled series, the catalog does not hold yet. One already there, by its source
 * page or (a movie) by its stream url, is left as it is so hand edits stay.
 */
function addCrawledMovies(catalog, crawledMovies) {
  const knownPages = new Set(catalog.map((movie) => movie.source).filter(Boolean).map(pathOfLink));
  const knownUrls = new Set(catalog.map((movie) => movie.url).filter(Boolean));

  const merged = [...catalog];
  for (const movie of crawledMovies) {
    if (knownPages.has(pathOfLink(movie.source)) || knownUrls.has(movie.url)) continue;
    knownPages.add(pathOfLink(movie.source));
    if (movie.url) knownUrls.add(movie.url);
    merged.push(movie);
  }
  return merged;
}

/** The versions a catalog title holds, the one in its own fields first. */
function heldVersions(title) {
  const { language, url, episodes, otherVersions = [] } = title;
  return [{ language, url, episodes }, ...otherVersions];
}

/**
 * True when the catalog title holds a version in every language its list label names and, for a series, each
 * of them has as many episodes as the label says are out.
 */
function hasEveryListedVersion(title, { latestEpisodeNumber, languages }) {
  const hasEveryEpisode = (version) => latestEpisodeNumber !== undefined && version.episodes.length >= latestEpisodeNumber;
  const listedLanguages = languages.length ? languages : [title.language];
  return listedLanguages.every((language) => {
    const version = heldVersions(title).find((held) => held.language === language);
    return Boolean(version) && (!title.episodes || hasEveryEpisode(version));
  });
}

/** The episodes a watch page lists that the catalog series, or one version of it, does not hold yet, matched by name. */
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

/**
 * The catalog title with the language of the version in its own fields, when it has none: the first one its watch
 * page lists, which is the one a crawl reads into those fields.
 */
function nameFirstVersion(catalogTitle, listedVersions) {
  if (catalogTitle.language || !listedVersions.length || !listedVersions[0].language) return catalogTitle;
  const { title, ...otherFields } = catalogTitle;
  return { title, language: listedVersions[0].language, ...otherFields };
}

/** The listed versions the catalog title lacks, each with only the episodes that are missing. */
function findMissingVersions(title, listedVersions) {
  return listedVersions
    .map((listed) => {
      const held = heldVersions(title).find((version) => version.language === listed.language);
      if (!held) return listed;
      return { ...listed, episodes: held.episodes ? findNewEpisodes(held, listed.episodes) : [] };
    })
    .filter((version) => version.episodes.length > 0);
}

/**
 * The catalog title with the crawled versions: one in a language it lacks joins its otherVersions, one it has
 * gains the episodes it lacks. What it holds stays as it is. Returns the same title when it gains nothing.
 */
function addCrawledVersions(title, crawledVersions) {
  let grownTitle = title;
  for (const crawled of crawledVersions) {
    if (crawled.language === title.language) {
      if (title.episodes) grownTitle = addNewEpisodes(grownTitle, crawled.episodes);
      continue;
    }
    const otherVersions = grownTitle.otherVersions || [];
    const heldIndex = otherVersions.findIndex((version) => version.language === crawled.language);
    if (heldIndex === -1) {
      grownTitle = { ...grownTitle, otherVersions: [...otherVersions, crawled] };
    } else if (crawled.episodes) {
      const grownVersion = addNewEpisodes(otherVersions[heldIndex], crawled.episodes);
      if (grownVersion !== otherVersions[heldIndex]) {
        grownTitle = { ...grownTitle, otherVersions: otherVersions.with(heldIndex, grownVersion) };
      }
    }
  }
  return grownTitle;
}

function lacksDetails(movie) {
  return !movie.language || DETAIL_FIELDS.some((field) => movie[field] === undefined);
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
  isSameMoviePage,
  addCrawledMovies,
  hasEveryListedVersion,
  nameFirstVersion,
  findMissingVersions,
  addCrawledVersions,
  lacksDetails,
  fillMissingDetails,
};
