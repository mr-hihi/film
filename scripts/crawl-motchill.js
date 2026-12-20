'use strict';

const fs = require('node:fs');
const { loadConfig } = require('../lib/config');
const { readCatalog } = require('../lib/catalog');
const { listPageUrl, readMovieList, readMovieDetails, readWatchPage, addCrawledMovies } = require('../lib/motchill');

const DEFAULT_LIST_URL = 'https://motchillgi.net/danh-sach/phim-chieu-rap/';
const USER_AGENT = 'Mozilla/5.0 (compatible; film-catalog-crawler)';
const REQUEST_TIMEOUT_MS = 20000;
const PAUSE_BETWEEN_REQUESTS_MS = 300;
const ATTEMPTS_PER_PAGE = 3;
const HLS_EXT = 'm3u8';

function readOption(argv, flag) {
  const flagIndex = argv.indexOf(flag);
  return flagIndex === -1 ? undefined : argv[flagIndex + 1];
}

function pause(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function downloadPage(url) {
  let lastError;
  for (let attempt = 1; attempt <= ATTEMPTS_PER_PAGE; attempt++) {
    await pause(PAUSE_BETWEEN_REQUESTS_MS * attempt);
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
}

/** Returns a catalog entry, or the reason this movie cannot become one. */
async function crawlMovie({ pageUrl, poster }) {
  const details = readMovieDetails(await downloadPage(pageUrl), pageUrl);
  if (!details.title) return { skipped: 'no title on the movie page' };
  if (!details.watchPageUrl) return { skipped: 'no watch page yet' };

  const watchPage = readWatchPage(await downloadPage(details.watchPageUrl));
  if (watchPage.isSeries) return { skipped: 'series, not a single movie' };
  if (!watchPage.streamUrl) return { skipped: 'no HLS stream on the watch page' };

  const movie = {
    title: details.year ? `${details.title} (${details.year})` : details.title,
    url: watchPage.streamUrl,
    ext: HLS_EXT,
    genres: details.genres,
  };
  if (poster) movie.thumbnail = poster;
  movie.source = pageUrl;
  return { movie };
}

/** The movie list as written in the file: readCatalog would drop "source", which marks a movie as already crawled. */
function readCatalogAsWritten(catalogFile) {
  readCatalog(catalogFile);
  return fs.existsSync(catalogFile) ? JSON.parse(fs.readFileSync(catalogFile, 'utf8')) : [];
}

function saveCatalog(catalogFile, catalog) {
  fs.writeFileSync(catalogFile, `${JSON.stringify(catalog, null, 2)}\n`);
}

async function main() {
  const config = loadConfig();
  const listUrl = readOption(process.argv, '--list') || DEFAULT_LIST_URL;
  const pageLimit = Number(readOption(process.argv, '--pages')) || Infinity;

  let catalog = readCatalogAsWritten(config.catalogFile);
  const sourcesAtStart = new Set(catalog.map((movie) => movie.source).filter(Boolean));
  const counts = { added: 0, alreadyInCatalog: 0, skipped: 0, failed: 0 };

  let lastPageNumber = 1;
  for (let pageNumber = 1; pageNumber <= Math.min(lastPageNumber, pageLimit); pageNumber++) {
    const list = readMovieList(await downloadPage(listPageUrl(listUrl, pageNumber)), listUrl);
    // The last page links to no later page, so its own count is one short.
    lastPageNumber = Math.max(lastPageNumber, list.lastPageNumber);
    if (list.movies.length === 0) throw new Error(`Page ${pageNumber} of ${listUrl} lists no movies; the page layout may have changed`);

    const crawledMovies = [];
    for (const listedMovie of list.movies) {
      if (sourcesAtStart.has(listedMovie.pageUrl)) {
        counts.alreadyInCatalog++;
        continue;
      }
      try {
        const result = await crawlMovie(listedMovie);
        if (result.movie) crawledMovies.push(result.movie);
        else {
          counts.skipped++;
          console.log(`  skipped ${listedMovie.pageUrl}: ${result.skipped}`);
        }
      } catch (error) {
        counts.failed++;
        console.log(`  failed ${error.message}`);
      }
    }

    const sizeBefore = catalog.length;
    catalog = addCrawledMovies(catalog, crawledMovies);
    counts.added += catalog.length - sizeBefore;
    counts.alreadyInCatalog += crawledMovies.length - (catalog.length - sizeBefore);
    // Saved after each list page so a stopped crawl keeps what it has found.
    saveCatalog(config.catalogFile, catalog);
    console.log(`Page ${pageNumber}/${Math.min(lastPageNumber, pageLimit)}: ${catalog.length - sizeBefore} added`);
  }

  console.log(
    `Crawled ${listUrl}: ${counts.added} added, ${counts.alreadyInCatalog} already in the catalog, ` +
      `${counts.skipped} skipped, ${counts.failed} failed. Catalog now holds ${catalog.length} movies.`,
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
