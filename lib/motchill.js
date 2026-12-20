'use strict';

const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeHtmlEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, name) => {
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

function listPageUrl(listUrl, pageNumber) {
  const firstPageUrl = listUrl.endsWith('/') ? listUrl : `${listUrl}/`;
  return pageNumber === 1 ? firstPageUrl : `${firstPageUrl}page/${pageNumber}/`;
}

/**
 * Movies shown on one page of a list, in page order (newest first), with the
 * number of the last page of that list.
 */
function readMovieList(listPageHtml, listUrl) {
  const listStart = listPageHtml.indexOf('class="list-films');
  const listHtml = listStart === -1 ? '' : listPageHtml.slice(listStart, listPageHtml.indexOf('</ul>', listStart));

  const movies = [];
  for (const item of listHtml.split('<li').slice(1)) {
    const pageLink = item.match(/href="([^"]+\/phim\/[^"]+)"/);
    if (!pageLink) continue;
    const poster = item.match(/data-original="([^"]+)"/);
    movies.push({
      pageUrl: new URL(decodeHtmlEntities(pageLink[1]), listUrl).href,
      poster: poster ? new URL(decodeHtmlEntities(poster[1]), listUrl).href : '',
    });
  }

  const pageNumbers = [...listPageHtml.matchAll(/class="page-numbers[^>]*href="[^"]*\/page\/(\d+)\/?"/g)]
    .map((pageLink) => Number(pageLink[1]));
  return { movies, lastPageNumber: Math.max(1, ...pageNumbers) };
}

/** Title, year, genres and the link to the watch page, read from a movie page. */
function readMovieDetails(moviePageHtml, moviePageUrl) {
  const title = moviePageHtml.match(/<h1>\s*<span class="title">([\s\S]*?)<\/span>/);
  const year = readText(readInfoField(moviePageHtml, 'Năm sản xuất')).match(/\d{4}/);
  const genres = [...readInfoField(moviePageHtml, 'Thể loại').matchAll(/<a[^>]*>([\s\S]*?)<\/a>/g)]
    .map((genre) => readText(genre[1]))
    .filter(Boolean);
  const watchLink = moviePageHtml.match(/btn-stream-link"\s+href="([^"]+)"/);

  return {
    title: title ? readText(title[1]) : '',
    year: year ? Number(year[0]) : undefined,
    genres,
    watchPageUrl: watchLink ? new URL(decodeHtmlEntities(watchLink[1]), moviePageUrl).href : '',
  };
}

/** The HLS playlist of the episode on a watch page, and whether that page belongs to a series. */
function readWatchPage(watchPageHtml) {
  const streamButton = [...watchPageHtml.matchAll(/<a\b[^>]*class="[^"]*streaming-server[^>]*>/g)]
    .map((button) => button[0])
    .find((button) => /data-type="m3u8"/.test(button));
  const streamLink = streamButton ? streamButton.match(/data-link="([^"]+)"/) : null;

  const firstServerEpisodes = new Set(
    [...watchPageHtml.matchAll(/href="([^"]+\/xem-phim\/[^"]+-sv-0\/?)"/g)].map((episode) => episode[1]),
  );
  // A single movie can list two "episodes" that are the same film in another dub: "Full" and "Thuyết Minh".
  const hasFullMovie = [...firstServerEpisodes].some((episodeUrl) => /\/tap-full-sv-0\/?$/.test(episodeUrl));
  return {
    streamUrl: streamLink ? decodeHtmlEntities(streamLink[1]).replace(/^http:\/\//i, 'https://') : '',
    isSeries: firstServerEpisodes.size > 1 && !hasFullMovie,
  };
}

/**
 * Appends crawled movies the catalog does not hold yet. A movie already there,
 * by its source page or by its stream url, is left as it is so hand edits stay.
 */
function addCrawledMovies(catalog, crawledMovies) {
  const knownSources = new Set(catalog.map((movie) => movie.source).filter(Boolean));
  const knownUrls = new Set(catalog.map((movie) => movie.url));

  const merged = [...catalog];
  for (const movie of crawledMovies) {
    if (knownSources.has(movie.source) || knownUrls.has(movie.url)) continue;
    knownSources.add(movie.source);
    knownUrls.add(movie.url);
    merged.push(movie);
  }
  return merged;
}

module.exports = { listPageUrl, readMovieList, readMovieDetails, readWatchPage, addCrawledMovies };
