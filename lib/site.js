'use strict';

const crypto = require('node:crypto');
const { slugify } = require('./slug');
const { playerForExt, HLS_PLAYER } = require('./players');

const ALL_MOVIES_LABEL = 'Tất cả';
const UNSLUGGABLE_GENRE_PREFIX = 'the-loai';
const UNSLUGGABLE_MOVIE_PREFIX = 'phim';
const PAGES_SHOWN_AROUND_CURRENT = 2;
const HLS_LIBRARY = 'hls.light.min.js';
const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);
}

function listPagePath(genreSlug, pageNumber) {
  const fileName = pageNumber === 1 ? 'index.html' : `p${pageNumber}.html`;
  return genreSlug ? `g/${genreSlug}/${fileName}` : fileName;
}

function moviePagePath(movie) {
  return `m/${movie.id}.html`;
}

function pathToSiteRoot(pagePath) {
  return '../'.repeat(pagePath.split('/').length - 1);
}

/**
 * A slug for a name, never empty: a name without Latin letters or digits has
 * no slug of its own, so it gets the prefix plus a hash of distinctText.
 * A shared fallback would merge every such name into one page.
 */
function slugOrHashed(name, prefix, distinctText) {
  const hash = crypto.createHash('sha1').update(distinctText.normalize('NFC')).digest('hex').slice(0, 8);
  return slugify(name) || `${prefix}-${hash}`;
}

function withUniquePageIds(movies) {
  const usedIds = new Set();
  return movies.map((movie) => {
    const baseId = slugOrHashed(movie.title, UNSLUGGABLE_MOVIE_PREFIX, movie.url);
    let id = baseId;
    for (let copy = 2; usedIds.has(id); copy++) id = `${baseId}-${copy}`;
    usedIds.add(id);
    return { ...movie, id };
  });
}

function groupMoviesByGenre(movies) {
  const genreBySlug = new Map();
  for (const movie of movies) {
    for (const name of movie.genres || []) {
      const slug = slugOrHashed(name, UNSLUGGABLE_GENRE_PREFIX, name);
      if (!genreBySlug.has(slug)) genreBySlug.set(slug, { name, slug, movies: [] });
      const genre = genreBySlug.get(slug);
      if (!genre.movies.includes(movie)) genre.movies.push(movie);
    }
  }
  return [...genreBySlug.values()].sort((genreA, genreB) => genreA.name.localeCompare(genreB.name, 'vi'));
}

/** Page numbers to show in the pager; null marks a gap of skipped pages. */
function visiblePageNumbers(currentPage, pageCount) {
  const pageNumbers = [];
  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
    const isFirstOrLast = pageNumber === 1 || pageNumber === pageCount;
    const isNearCurrent = Math.abs(pageNumber - currentPage) <= PAGES_SHOWN_AROUND_CURRENT;
    if (isFirstOrLast || isNearCurrent) pageNumbers.push(pageNumber);
    else if (pageNumbers[pageNumbers.length - 1] !== null) pageNumbers.push(null);
  }
  return pageNumbers;
}

function renderHead(title, root) {
  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${escapeHtml(title)}</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="${root}style.css">
</head>`;
}

function renderPager(list, currentPage, pageCount, root) {
  if (pageCount === 1) return '';

  const pageLink = (pageNumber, label) => `<a href="${root}${listPagePath(list.slug, pageNumber)}">${label}</a>`;
  const parts = [];
  if (currentPage > 1) parts.push(pageLink(currentPage - 1, '‹ Trước'));
  for (const pageNumber of visiblePageNumbers(currentPage, pageCount)) {
    if (pageNumber === null) parts.push('<span>…</span>');
    else if (pageNumber === currentPage) parts.push(`<span class="on">${pageNumber}</span>`);
    else parts.push(pageLink(pageNumber, pageNumber));
  }
  if (currentPage < pageCount) parts.push(pageLink(currentPage + 1, 'Sau ›'));
  return `<div class="pages">\n${parts.join('\n')}\n</div>`;
}

function renderCard(movie, root, showThumbnails) {
  const moviePage = `${root}${moviePagePath(movie)}`;
  const title = escapeHtml(movie.title);
  if (!showThumbnails) return `<a class="card" href="${moviePage}">${title}</a>`;

  const thumbnail = movie.thumbnail
    ? `<img src="${escapeHtml(movie.thumbnail)}" width="180" height="270" loading="lazy" alt="">`
    : '<span></span>';
  return `<a class="card" href="${moviePage}">${thumbnail}<b>${title}</b></a>`;
}

function renderListPage({ config, lists, list, currentPage, pageCount, movies, showThumbnails }) {
  const root = pathToSiteRoot(listPagePath(list.slug, currentPage));
  const pageTitle = list.slug ? `${list.name} - ${config.siteTitle}` : config.siteTitle;

  const genreLinks = lists.map((genre) => {
    const current = genre === list ? ' class="on"' : '';
    return `<a${current} href="${root}${listPagePath(genre.slug, 1)}">${escapeHtml(genre.name)} (${genre.movies.length})</a>`;
  });
  const cards = movies.map((movie) => renderCard(movie, root, showThumbnails));
  const movieList = movies.length
    ? `<div class="list${showThumbnails ? '' : ' text'}">\n${cards.join('\n')}\n</div>`
    : '<p class="empty">Chưa có phim nào. Thêm phim vào data/movies.json rồi chạy "npm run build".</p>';

  return `${renderHead(pageTitle, root)}
<body>
<h1>${escapeHtml(config.siteTitle)}</h1>
<div class="genres">
${genreLinks.join('\n')}
</div>
${movieList}
${renderPager(list, currentPage, pageCount, root)}
<script src="${root}nav.js"></script>
</body>
</html>
`;
}

function renderMoviePage(movie, config) {
  const root = pathToSiteRoot(moviePagePath(movie));
  const player = playerForExt(movie.ext);
  // Only HLS movies pay for the library; an mp4 page stays as light as before.
  const hlsLibrary = player === HLS_PLAYER ? `<script src="${root}${HLS_LIBRARY}"></script>\n` : '';
  // player.js fetches the subtitle and attaches it: a <track> cannot read an .srt or a link on another host.
  const subtitle = movie.subtitle ? ` data-subtitle="${escapeHtml(movie.subtitle)}"` : '';

  return `${renderHead(`${movie.title} - ${config.siteTitle}`, root)}
<body class="watch">
<div class="bar"><a id="back" href="${root}index.html">‹ Danh sách</a><h1>${escapeHtml(movie.title)}</h1></div>
<video id="v" src="${escapeHtml(movie.url)}" data-player="${player}"${subtitle} controls autoplay preload="metadata" tabindex="0"></video>
${hlsLibrary}<script src="${root}player.js"></script>
</body>
</html>
`;
}

/**
 * Renders paged movie lists (all movies, then one per genre) and one player
 * page per movie, as [{ path, html }] with paths relative to the site root.
 * Movies keep the order they have in the catalog.
 */
function renderSite(catalog, config) {
  const movies = withUniquePageIds(catalog);
  const lists = [{ name: ALL_MOVIES_LABEL, slug: '', movies }, ...groupMoviesByGenre(movies)];
  // A catalog without any thumbnail gets the plain text list instead of rows of blank tiles.
  const showThumbnails = movies.some((movie) => movie.thumbnail);

  const pages = [];
  for (const list of lists) {
    const pageCount = Math.max(1, Math.ceil(list.movies.length / config.pageSize));
    for (let currentPage = 1; currentPage <= pageCount; currentPage++) {
      const firstIndex = (currentPage - 1) * config.pageSize;
      pages.push({
        path: listPagePath(list.slug, currentPage),
        html: renderListPage({
          config,
          lists,
          list,
          currentPage,
          pageCount,
          movies: list.movies.slice(firstIndex, firstIndex + config.pageSize),
          showThumbnails,
        }),
      });
    }
  }
  for (const movie of movies) {
    pages.push({ path: moviePagePath(movie), html: renderMoviePage(movie, config) });
  }
  return pages;
}

module.exports = { renderSite, visiblePageNumbers };
