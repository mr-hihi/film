'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { loadConfig } = require('../lib/config');
const { readCatalog, readSeriesCatalog } = require('../lib/catalog');
const { readBlacklist, isBlacklisted } = require('../lib/blacklist');
const { isSeriesToCrawl, isMovieToCrawl } = require('../lib/crawl-rules');
const {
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
} = require('../lib/motchill');

const DEFAULT_LIST_URL = 'https://motchillcc.net/danh-sach/phim-chieu-rap/';
const USER_AGENT = 'Mozilla/5.0 (compatible; film-catalog-crawler)';
const REQUEST_TIMEOUT_MS = 20000;
const CONCURRENT_DOWNLOADS = 6;
const PAUSE_BEFORE_RETRY_MS = 2000;
const ATTEMPTS_PER_PAGE = 4;
const HLS_EXT = 'm3u8';
const DETAILS_FLAG = '--details';
const NEW_ONLY_FLAG = '--new';
// A --new crawl ends once it meets this many titles in a row that the catalog already holds.
const KNOWN_TITLES_ENDING_NEW_ONLY_CRAWL = 12;
const DETAIL_PAGES_PER_SAVE = 20;

function readOption(argv, flag) {
  const flagIndex = argv.indexOf(flag);
  return flagIndex === -1 ? undefined : argv[flagIndex + 1];
}

function pause(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

let downloadsRunning = 0;
const downloadsWaiting = [];

/** Runs a download once one of the CONCURRENT_DOWNLOADS slots is free: titles and episodes are crawled in parallel, the site is not flooded. */
async function inDownloadSlot(download) {
  if (downloadsRunning < CONCURRENT_DOWNLOADS) downloadsRunning++;
  else await new Promise((takeSlot) => downloadsWaiting.push(takeSlot));
  try {
    return await download();
  } finally {
    // The slot goes straight to a waiting download, so the count only drops when none waits.
    const takeSlot = downloadsWaiting.shift();
    if (takeSlot) takeSlot();
    else downloadsRunning--;
  }
}

function downloadPage(url) {
  return inDownloadSlot(async () => {
    let lastError;
    for (let attempt = 1; attempt <= ATTEMPTS_PER_PAGE; attempt++) {
      // The slot stays taken during the wait, which slows the whole crawl down while the site struggles.
      if (attempt > 1) await pause(PAUSE_BEFORE_RETRY_MS * (attempt - 1));
      try {
        const response = await fetch(url, {
          headers: { 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return await response.text();
      } catch (error) {
        lastError = error;
      }
    }
    throw new Error(`${url}: ${lastError.message}`);
  });
}

/**
 * The listed episodes as a series keeps them, each stream read from its own watch page. An episode whose page
 * fails or has no HLS stream is left out: a later crawl finds it missing and tries again.
 */
async function crawlEpisodes(listedEpisodes, watchPagesAlreadyRead) {
  const episodes = await Promise.all(listedEpisodes.map(async ({ name, watchPageUrl }) => {
    try {
      const watchPage = watchPagesAlreadyRead.get(watchPageUrl) || readWatchPage(await downloadPage(watchPageUrl));
      return watchPage.streamUrl ? { name, url: watchPage.streamUrl } : null;
    } catch (error) {
      console.log(`  failed ${error.message}`);
      return null;
    }
  }));
  return episodes.filter(Boolean);
}

/**
 * The listed versions as the catalog keeps them: { language, episodes } of a series, { language, url } of a
 * movie, from the first of its sources that has a stream. A version without any stream is left out.
 */
async function crawlVersions(listedVersions, isSeries, watchPagesAlreadyRead) {
  const versions = await Promise.all(listedVersions.map(async ({ language, episodes: listedEpisodes }) => {
    const episodes = await crawlEpisodes(listedEpisodes, watchPagesAlreadyRead);
    if (episodes.length === 0) return null;
    return isSeries ? { language, episodes } : { language, url: episodes[0].url };
  }));
  return versions.filter(Boolean);
}

/** Returns a movie or a series as a catalog entry, that it is blacklisted or left out by its country, genre or year, or the reason it cannot become an entry. */
async function crawlListedMovie({ pageUrl, poster }, blacklist) {
  const details = readMovieDetails(await downloadPage(pageUrl), pageUrl);
  if (!details.title) return { skipped: 'no title on the movie page' };
  // A blacklist entry can name one release as "Name (year)".
  const titleWithYear = details.year ? `${details.title} (${details.year})` : details.title;
  if (isBlacklisted(blacklist, { title: titleWithYear })) return { blacklisted: true };
  if (!details.watchPageUrl) return { skipped: 'no watch page yet' };

  const watchPage = readWatchPage(await downloadPage(details.watchPageUrl));
  // Decided before the episodes, which are most of a series' downloads.
  if (!(watchPage.isSeries ? isSeriesToCrawl(details) : isMovieToCrawl(details))) return { leftOut: true };

  const versions = await crawlVersions(watchPage.versions, watchPage.isSeries, new Map([[details.watchPageUrl, watchPage]]));
  if (versions.length === 0) return { skipped: `no HLS stream ${watchPage.isSeries ? 'on any episode' : 'on the watch page'}` };
  if (versions.some(({ url }) => url && isBlacklisted(blacklist, { url }))) return { blacklisted: true };

  const [{ language, url, episodes }, ...otherVersions] = versions;
  const entry = { title: details.title };
  if (language) entry.language = language;
  if (url) entry.url = url;
  entry.ext = HLS_EXT;
  entry.genres = details.genres;
  if (poster) entry.thumbnail = poster;
  entry.source = pageUrl;
  const described = fillMissingDetails(entry, details);
  if (episodes) described.episodes = episodes;
  if (otherVersions.length) described.otherVersions = otherVersions;
  if (!watchPage.isSeries) return { movie: described };

  const episodeCounts = versions.map((version) => {
    const listedVersion = watchPage.versions.find((listed) => listed.language === version.language);
    return `${version.episodes.length} of ${listedVersion.episodes.length} episodes in ${version.language}`;
  });
  console.log(`  "${details.title}": ${episodeCounts.join(', ')}`);
  return { series: described };
}

/**
 * The catalog title with the versions and episodes its watch page has gained since it was crawled, and the
 * language of the version it holds when it names none, or the same title when there is nothing new.
 */
async function crawlMissingVersions(title, details) {
  if (!details.watchPageUrl) return title;
  const watchPage = readWatchPage(await downloadPage(details.watchPageUrl));
  const titleWithLanguage = nameFirstVersion(title, watchPage.versions);
  if (watchPage.isSeries && !title.episodes) {
    console.log(`  "${title.title}" is a series on ${title.source} but is held as a movie: no other version of it was read`);
    return titleWithLanguage;
  }

  const missingVersions = findMissingVersions(titleWithLanguage, watchPage.versions);
  const isSeries = Boolean(title.episodes);
  const crawledVersions = await crawlVersions(missingVersions, isSeries, new Map([[details.watchPageUrl, watchPage]]));
  const grownTitle = addCrawledVersions(titleWithLanguage, crawledVersions);
  if (grownTitle !== titleWithLanguage) {
    const gains = crawledVersions.map(({ language, episodes }) => (episodes ? `${episodes.length} episodes in ${language}` : language));
    console.log(`  "${title.title}" gained ${gains.join(', ')}`);
  }
  return grownTitle;
}

/**
 * What crawling one title of a list page led to, under one key: movie or series (a new catalog entry),
 * grownTitle with its kind and index in the catalog, or alreadyInCatalog, blacklisted, leftOut, skipped or failed.
 */
async function crawlListedTitle(listedMovie, catalogs, blacklist) {
  const isListed = (title) => isSameMoviePage(title.source, listedMovie.pageUrl);
  const kind = catalogs.series.some(isListed) ? 'series' : 'movies';
  const index = catalogs[kind].findIndex(isListed);
  const knownTitle = catalogs[kind][index];
  if (knownTitle && hasEveryListedVersion(knownTitle, listedMovie)) return { alreadyInCatalog: true };
  if (!knownTitle && isBlacklisted(blacklist, { source: listedMovie.pageUrl })) return { blacklisted: true };

  try {
    if (knownTitle) {
      const details = readMovieDetails(await downloadPage(listedMovie.pageUrl), listedMovie.pageUrl);
      const grownTitle = await crawlMissingVersions(knownTitle, details);
      return grownTitle === knownTitle ? { alreadyInCatalog: true } : { grownTitle, kind, index };
    }
    const result = await crawlListedMovie(listedMovie, blacklist);
    // The site can list one movie under a second page: the catalog holds its stream already.
    if (result.movie && catalogs.movies.some((movie) => movie.url === result.movie.url)) return { alreadyInCatalog: true };
    if (result.skipped) console.log(`  skipped ${listedMovie.pageUrl}: ${result.skipped}`);
    return result;
  } catch (error) {
    console.log(`  failed ${error.message}`);
    return { failed: true };
  }
}

/** A catalog file as written: its reader would drop "source", which marks an entry as already crawled. */
function readCatalogAsWritten(catalogFile, readValidated) {
  readValidated(catalogFile);
  return fs.existsSync(catalogFile) ? JSON.parse(fs.readFileSync(catalogFile, 'utf8')) : [];
}

function saveCatalog(catalogFile, catalog) {
  fs.writeFileSync(catalogFile, `${JSON.stringify(catalog, null, 2)}\n`);
}

/**
 * Fills the year, countries, rating, description and language that crawled movies or series lack, each from the page
 * it came from. One that lacked its language gains its versions in other languages too.
 */
async function fillCatalogDetails(catalogFile, readValidated) {
  const catalog = readCatalogAsWritten(catalogFile, readValidated);
  const lackingIndexes = catalog
    .map((movie, index) => index)
    .filter((index) => catalog[index].source && lacksDetails(catalog[index]));
  const counts = { filled: 0, nothingNew: 0, failed: 0 };

  for (let first = 0; first < lackingIndexes.length; first += DETAIL_PAGES_PER_SAVE) {
    await Promise.all(lackingIndexes.slice(first, first + DETAIL_PAGES_PER_SAVE).map(async (index) => {
      const movie = catalog[index];
      try {
        const details = readMovieDetails(await downloadPage(movie.source), movie.source);
        const describedMovie = fillMissingDetails(movie, details);
        catalog[index] = movie.language ? describedMovie : await crawlMissingVersions(describedMovie, details);
      } catch (error) {
        counts.failed++;
        console.log(`  failed ${error.message}`);
        return;
      }
      if (catalog[index] === movie) counts.nothingNew++;
      else counts.filled++;
    }));
    // Saved along the way so a stopped run keeps what it has found.
    saveCatalog(catalogFile, catalog);
  }

  console.log(
    `${path.basename(catalogFile)}: filled details of ${counts.filled}; ` +
      `${counts.nothingNew} have nothing new on their page, ${counts.failed} failed.`,
  );
}

/**
 * Walks one list page by page, from firstPage for pageCount pages. New movies go to catalogs.movies and new
 * series to catalogs.series; a title already there gains the episodes and the versions that have come out since.
 * Both files are saved after each list page. With newOnly the walk ends where the titles crawled before begin.
 */
async function crawlList(listUrl, { firstPage, pageCount, newOnly }, catalogs, blacklist, config) {
  const counts = {
    movies: 0, series: 0, grown: 0, alreadyInCatalog: 0, blacklisted: 0, leftOut: 0, skipped: 0, failed: 0,
  };

  const lastPageWanted = firstPage + pageCount - 1;
  let lastPageNumber = firstPage;
  let knownTitlesInARow = 0;
  for (let pageNumber = firstPage; pageNumber <= Math.min(lastPageNumber, lastPageWanted); pageNumber++) {
    const list = readMovieList(await downloadPage(listPageUrl(listUrl, pageNumber)), listUrl);
    // The last page links to no later page, so its own count is one short.
    lastPageNumber = Math.max(lastPageNumber, list.lastPageNumber);
    if (list.movies.length === 0) throw new Error(`Page ${pageNumber} of ${listUrl} lists no movies; the page layout may have changed`);

    const crawled = { movies: [], series: [] };
    const grown = { movies: 0, series: 0 };
    const results = await Promise.all(list.movies.map((listedMovie) => crawlListedTitle(listedMovie, catalogs, blacklist)));
    for (const result of results) {
      if (result.movie) crawled.movies.push(result.movie);
      else if (result.series) crawled.series.push(result.series);
      else if (result.grownTitle) {
        catalogs[result.kind][result.index] = result.grownTitle;
        grown[result.kind]++;
      } else if (result.alreadyInCatalog) counts.alreadyInCatalog++;
      else if (result.blacklisted) counts.blacklisted++;
      else if (result.leftOut) counts.leftOut++;
      else if (result.skipped) counts.skipped++;
      else counts.failed++;
    }

    const added = {};
    for (const kind of ['movies', 'series']) {
      const sizeBefore = catalogs[kind].length;
      catalogs[kind] = addCrawledMovies(catalogs[kind], crawled[kind]);
      added[kind] = catalogs[kind].length - sizeBefore;
      counts[kind] += added[kind];
      counts.alreadyInCatalog += crawled[kind].length - added[kind];
    }
    counts.grown += grown.movies + grown.series;
    // Saved after each list page so a stopped crawl keeps what it has found.
    if (added.movies > 0 || grown.movies > 0) saveCatalog(config.catalogFile, catalogs.movies);
    if (added.series > 0 || grown.series > 0) saveCatalog(config.seriesFile, catalogs.series);
    console.log(
      `Page ${pageNumber}/${Math.min(lastPageNumber, lastPageWanted)}: ${added.movies} movies and ${added.series} series added, ` +
        `${grown.movies + grown.series} titles gained episodes or versions`,
    );

    // A list shows its latest titles first, so a run of known titles marks where the previous crawl began.
    // A title that cannot be added says nothing either way: it may be new, or one skipped every time.
    for (const result of results) {
      if (result.alreadyInCatalog) knownTitlesInARow++;
      else if (result.movie || result.series || result.grownTitle || result.failed) knownTitlesInARow = 0;
    }
    if (newOnly && knownTitlesInARow >= KNOWN_TITLES_ENDING_NEW_ONLY_CRAWL) {
      console.log(`Stopped after page ${pageNumber}: the last ${knownTitlesInARow} titles the crawl could add are already in the catalog.`);
      break;
    }
  }

  console.log(
    `Crawled ${listUrl}: ${counts.movies} movies and ${counts.series} series added, ` +
      `${counts.grown} titles gained episodes or versions, ${counts.alreadyInCatalog} already in the catalog, ` +
      `${counts.blacklisted} blacklisted, ${counts.leftOut} left out by country, genre or year, ` +
      `${counts.skipped} skipped, ${counts.failed} failed.`,
  );
}

async function main() {
  const config = loadConfig();
  if (process.argv.includes(DETAILS_FLAG)) {
    await fillCatalogDetails(config.catalogFile, readCatalog);
    await fillCatalogDetails(config.seriesFile, readSeriesCatalog);
    return;
  }

  const listUrl = readOption(process.argv, '--list') || DEFAULT_LIST_URL;
  const pagesToRead = {
    firstPage: Number(readOption(process.argv, '--from-page')) || 1,
    pageCount: Number(readOption(process.argv, '--pages')) || Infinity,
    newOnly: process.argv.includes(NEW_ONLY_FLAG),
  };
  const catalogs = {
    movies: readCatalogAsWritten(config.catalogFile, readCatalog),
    series: readCatalogAsWritten(config.seriesFile, readSeriesCatalog),
  };
  const blacklist = readBlacklist(config.blacklistFile);

  await crawlList(listUrl, pagesToRead, catalogs, blacklist, config);
  console.log(`The catalog now holds ${catalogs.movies.length} movies and ${catalogs.series.length} series.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
