'use strict';

const crypto = require('node:crypto');
const { slugify } = require('./slug');
const { playerForExt, HLS_PLAYER } = require('./players');
const { ENGLISH_SPEAKING_COUNTRIES, CHINESE_SPEAKING_COUNTRIES } = require('./countries');

// A section is one of the two top-level lists; its genre and country lists live in its folder.
const MOVIE_SECTION = { name: 'Phim chiếu rạp', folder: '' };
const SERIES_SECTION = { name: 'Phim dài tập', folder: 's/' };
const GENRE_FILTER = { folder: 'g/', unsluggablePrefix: 'the-loai', namesOf: (movie) => movie.genres || [] };
// The menu shows these countries only, in this order: each entry is the name shown, then the other names
// filed under it. Every other country shares the list named restName, so the menu stays short.
const COUNTRY_FILTER = {
  folder: 'c/',
  unsluggablePrefix: 'quoc-gia',
  namesOf: (movie) => movie.countries || [],
  mainNames: [ENGLISH_SPEAKING_COUNTRIES, ['Việt Nam'], ['Hàn Quốc'], CHINESE_SPEAKING_COUNTRIES],
  restName: 'Quốc gia khác',
};
const EPISODES_PER_RANGE = 100;
const UNSLUGGABLE_MOVIE_PREFIX = 'phim';
const PAGES_SHOWN_AROUND_CURRENT = 2;
const HLS_LIBRARY = 'hls.light.min.js';
const SEARCH_PAGE = 'search.html';
const SEARCH_SCRIPT = 'search.js';
const LOCK_PAGE = 'lock.html';
const LOCK_SCRIPT = 'lock.js';
const UNLOCKED_STORAGE_KEY = 'film-unlocked';
const DESCRIPTION_MAX_CHARS = 400;
const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);
}

function listPagePath(list, pageNumber) {
  const fileName = pageNumber === 1 ? 'index.html' : `p${pageNumber}.html`;
  return `${list.folder}${fileName}`;
}

/** The page that plays a movie, or the episode at that position of a series; cards link to the first episode. */
function playerPagePath(movie, episodeIndex = 0) {
  return episodeIndex === 0 ? `m/${movie.id}.html` : `m/${movie.id}/${episodeIndex + 1}.html`;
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
    const baseId = slugOrHashed(movie.title, UNSLUGGABLE_MOVIE_PREFIX, movie.url || movie.episodes[0].url);
    let id = baseId;
    for (let copy = 2; usedIds.has(id); copy++) id = `${baseId}-${copy}`;
    usedIds.add(id);
    return { ...movie, id };
  });
}

/**
 * One list per genre, or per country, of a section's movies. Names that slugify the same share a list, which
 * lives in its own folder under the section's. Genres are sorted by name. A filter with mainNames has a
 * list for each of those only, in their order, then one list for the movies of every other name.
 */
function groupMoviesByFilter(movies, filter, sectionFolder) {
  const slugOf = (name) => slugOrHashed(name, filter.unsluggablePrefix, name);
  const mainListBySlug = new Map();
  (filter.mainNames || []).forEach((names, order) => {
    for (const name of names) mainListBySlug.set(slugOf(name), { name: names[0], order });
  });
  const listOf = (name) => {
    if (!filter.mainNames) return { name, order: 0 };
    return mainListBySlug.get(slugOf(name)) || { name: filter.restName, order: filter.mainNames.length };
  };

  const listBySlug = new Map();
  for (const movie of movies) {
    for (const name of filter.namesOf(movie)) {
      const { name: listName, order } = listOf(name);
      const slug = slugOf(listName);
      if (!listBySlug.has(slug)) {
        listBySlug.set(slug, { name: listName, order, folder: `${sectionFolder}${filter.folder}${slug}/`, movies: [] });
      }
      const list = listBySlug.get(slug);
      // A movie named twice for one list, such as by two of the other countries, is already the last one added.
      if (list.movies[list.movies.length - 1] !== movie) list.movies.push(movie);
    }
  }
  return [...listBySlug.values()].sort(
    (listA, listB) => listA.order - listB.order || listA.name.localeCompare(listB.name, 'vi'),
  );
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

function renderRating(rating) {
  return `<i>★ ${rating.toFixed(1)}</i>`;
}

/** The description cut at a word, short enough for the info column of the player page to need no scrolling. */
function shortDescription(description) {
  if (description.length <= DESCRIPTION_MAX_CHARS) return description;
  const cut = description.slice(0, DESCRIPTION_MAX_CHARS);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).replace(/[\s.,;:!?…-]+$/, '')}…`;
}

/**
 * A script for the head of a page of a site that has a password: a browser that has not entered it goes to the
 * lock page, which sends it back to this page. Without JavaScript the page opens as it is.
 */
function renderLockRedirect(config, root) {
  if (!config.password) return '';
  const thisPage = 'encodeURIComponent(location.pathname+location.search+location.hash)';
  // Hidden first: the browser keeps drawing the page, and starts its video, until the lock page arrives.
  const openLockPage = `document.documentElement.style.display='none';location.replace('${root}${LOCK_PAGE}#'+${thisPage})`;
  return `<script>(function(){var unlocked;try{unlocked=sessionStorage.getItem('${UNLOCKED_STORAGE_KEY}')}catch(e){}if(unlocked!=='1'){${openLockPage}}})()</script>\n`;
}

function renderHead(title, root, lockRedirect = '') {
  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
${lockRedirect}<title>${escapeHtml(title)}</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="${root}style.css">
</head>`;
}

function renderListLink(list, isCurrent, root) {
  const current = isCurrent ? ' class="on"' : '';
  return `<a${current} href="${root}${listPagePath(list, 1)}">${escapeHtml(list.name)} (${list.movies.length})</a>`;
}

/** The first menu row of a page: the sections, then the search page. viewed is the section, or SEARCH_PAGE, shown. */
function renderMainMenu(sections, viewed, root) {
  const links = sections.map((section) => renderListLink(section.all, section === viewed, root));
  links.push(`<a${viewed === SEARCH_PAGE ? ' class="on"' : ''} href="${root}${SEARCH_PAGE}">Tìm kiếm</a>`);
  return `<div class="genres">\n${links.join('\n')}\n</div>`;
}

function renderPager(list, currentPage, pageCount, root) {
  if (pageCount === 1) return '';

  const pageLink = (pageNumber, label) => `<a href="${root}${listPagePath(list, pageNumber)}">${label}</a>`;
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

function renderCard(movie, root, showThumbnails, listPage) {
  // The list page rides along after "#": the player page reads it to link back to this page.
  const link = `<a class="card" href="${root}${playerPagePath(movie)}#${listPage}">`;
  const title = escapeHtml(movie.title);
  const facts = [];
  if (movie.rating !== undefined) facts.push(renderRating(movie.rating));
  if (movie.year !== undefined) facts.push(escapeHtml(movie.year));
  if (movie.episodes) facts.push(`${movie.episodes.length} tập`);
  const factLine = facts.length ? `<small>${facts.join(' · ')}</small>` : '';
  if (!showThumbnails) return `${link}${title}${factLine}</a>`;

  const thumbnail = movie.thumbnail
    ? `<img src="${escapeHtml(movie.thumbnail)}" width="180" height="270" loading="lazy" alt="">`
    : '<span></span>';
  return `${link}${thumbnail}<b>${title}</b>${factLine}</a>`;
}

function renderListPage({ config, sections, section, list, currentPage, pageCount, movies, showThumbnails }) {
  const listPage = listPagePath(list, currentPage);
  const root = pathToSiteRoot(listPage);
  const pageTitle = [list !== section.all && list.name, section.all.folder && section.all.name, config.siteTitle]
    .filter(Boolean)
    .join(' - ');

  const menuRow = (links) => (links.length ? `\n<div class="genres">\n${links.join('\n')}\n</div>` : '');
  const filterMenus = [section.genres, section.countries]
    .map((filterLists) => menuRow(filterLists.map((filterList) => renderListLink(filterList, filterList === list, root))))
    .join('');
  const cards = movies.map((movie) => renderCard(movie, root, showThumbnails, listPage));
  const movieList = movies.length
    ? `<div class="list${showThumbnails ? '' : ' text'}">\n${cards.join('\n')}\n</div>`
    : '<p class="empty">Chưa có phim nào. Thêm phim vào data/movies.json rồi chạy "npm run build".</p>';

  return `${renderHead(pageTitle, root, renderLockRedirect(config, root))}
<body>
<h1>${escapeHtml(config.siteTitle)}</h1>
${renderMainMenu(sections, section, root)}${filterMenus}
${movieList}
${renderPager(list, currentPage, pageCount, root)}
<script src="${root}nav.js"></script>
</body>
</html>
`;
}

/**
 * The episode numbers of a series as a grid of links, the playing one marked. A long series shows only the
 * range of episodes around the playing one, under links to the other ranges, so a page stays light.
 */
function renderEpisodeGrid(series, playingIndex, root) {
  const { episodes } = series;
  const episodeLink = (episodeIndex, label, isCurrent) => {
    const current = isCurrent ? ' class="on"' : '';
    return `<a${current} href="${root}${playerPagePath(series, episodeIndex)}">${escapeHtml(label)}</a>`;
  };

  const rangeStart = playingIndex - (playingIndex % EPISODES_PER_RANGE);
  const rangeLinks = [];
  for (let first = 0; episodes.length > EPISODES_PER_RANGE && first < episodes.length; first += EPISODES_PER_RANGE) {
    const last = Math.min(first + EPISODES_PER_RANGE, episodes.length) - 1;
    rangeLinks.push(episodeLink(first, `${episodes[first].name}–${episodes[last].name}`, first === rangeStart));
  }
  const episodeLinks = episodes
    .slice(rangeStart, rangeStart + EPISODES_PER_RANGE)
    .map((episode, offset) => episodeLink(rangeStart + offset, episode.name, rangeStart + offset === playingIndex));

  const ranges = rangeLinks.length ? `\n<div class="eps">\n${rangeLinks.join('\n')}\n</div>` : '';
  return `${ranges}\n<div class="eps" id="eps">\n${episodeLinks.join('\n')}\n</div>`;
}

/** The player page of a movie, or of the episode at episodeIndex of a series. */
function renderPlayerPage(movie, episodeIndex, config) {
  const root = pathToSiteRoot(playerPagePath(movie, episodeIndex));
  const episode = movie.episodes ? movie.episodes[episodeIndex] : null;
  const video = episode || movie;
  const player = playerForExt(movie.ext);
  // Only HLS movies pay for the library; an mp4 page stays as light as before.
  const hlsLibrary = player === HLS_PLAYER ? `<script src="${root}${HLS_LIBRARY}"></script>\n` : '';
  // player.js fetches the subtitle and attaches it: a <track> cannot read an .srt or a link on another host.
  const subtitle = video.subtitle ? ` data-subtitle="${escapeHtml(video.subtitle)}"` : '';
  const hasNextEpisode = episode && episodeIndex + 1 < movie.episodes.length;
  const nextEpisode = hasNextEpisode ? ` data-next="${root}${playerPagePath(movie, episodeIndex + 1)}"` : '';
  const pageTitle = episode ? `${movie.title} - Tập ${episode.name}` : movie.title;
  const section = movie.episodes ? SERIES_SECTION : MOVIE_SECTION;

  const facts = [];
  if (movie.year !== undefined) facts.push(`Năm sản xuất: ${escapeHtml(movie.year)}`);
  if ((movie.countries || []).length) facts.push(`Quốc gia: ${escapeHtml(movie.countries.join(', '))}`);
  if (movie.rating !== undefined) facts.push(`Đánh giá: ${renderRating(movie.rating)}/10`);
  if ((movie.genres || []).length) facts.push(`Thể loại: ${escapeHtml(movie.genres.join(', '))}`);
  const factLines = facts.length ? `\n<p class="facts">${facts.join('<br>')}</p>` : '';
  const description = movie.description ? `\n<p>${escapeHtml(shortDescription(movie.description))}</p>` : '';
  const episodeGrid = episode ? renderEpisodeGrid(movie, episodeIndex, root) : '';

  return `${renderHead(`${pageTitle} - ${config.siteTitle}`, root, renderLockRedirect(config, root))}
<body class="watch">
<div class="info">
<a id="back" href="${root}${listPagePath(section, 1)}" data-root="${root}" data-movie="${movie.id}">‹ Danh sách</a>
<h1>${escapeHtml(movie.title)}</h1>${episodeGrid}${factLines}${description}
</div>
<video id="v" src="${escapeHtml(video.url)}" data-player="${player}"${subtitle}${nextEpisode} controls autoplay preload="metadata" tabindex="0"></video>
${hlsLibrary}<script src="${root}nav.js"></script>
<script src="${root}player.js"></script>
</body>
</html>
`;
}

/**
 * The search page, the one page that does nothing without JavaScript: a static site has no server to ask. It
 * carries every movie and series as JSON, and search.js draws the cards of those whose title matches what is typed.
 */
function renderSearchPage({ config, sections, showThumbnails }) {
  const movies = sections.flatMap((section) =>
    section.all.movies.map((movie, index) => {
      // A result opens the movie as its card in the section's list does, so the way back is that list page.
      const listPage = listPagePath(section.all, Math.floor(index / config.pageSize) + 1);
      return {
        title: movie.title,
        href: `${playerPagePath(movie)}#${listPage}`,
        thumbnail: movie.thumbnail,
        rating: movie.rating,
        year: movie.year,
        episodeCount: movie.episodes ? movie.episodes.length : undefined,
      };
    }),
  );
  const catalog = { showThumbnails, maxResults: config.pageSize, movies };
  // "<" is written as an escape, so no title can close the script element.
  const catalogJson = JSON.stringify(catalog).replace(/</g, '\\u003c');

  return `${renderHead(`Tìm kiếm - ${config.siteTitle}`, '', renderLockRedirect(config, ''))}
<body>
<h1>${escapeHtml(config.siteTitle)}</h1>
${renderMainMenu(sections, SEARCH_PAGE, '')}
<input class="search" id="search" placeholder="Gõ tên phim" autocomplete="off">
<noscript><p class="empty">Trang tìm kiếm cần JavaScript.</p></noscript>
<p class="empty" id="notice"></p>
<div class="list${showThumbnails ? '' : ' text'}" id="results"></div>
<script id="catalog" type="application/json">${catalogJson}</script>
<script src="nav.js"></script>
<script src="${SEARCH_SCRIPT}"></script>
</body>
</html>
`;
}

/** The page that asks for the site password; lock.js checks it and returns the viewer to the page they were opening. */
function renderLockPage(config) {
  return `${renderHead(config.siteTitle, '')}
<body class="lock">
<h1>${escapeHtml(config.siteTitle)}</h1>
<form id="lock" data-password="${escapeHtml(config.password)}" data-unlocked-key="${UNLOCKED_STORAGE_KEY}">
<label for="password">Nhập mật khẩu để vào</label>
<input id="password" type="password" autocomplete="off">
<button>Vào</button>
<p id="notice"></p>
</form>
<script src="${LOCK_SCRIPT}"></script>
</body>
</html>
`;
}

/**
 * Renders the site as [{ path, html }] with paths relative to the site root: the paged list of movies (the
 * home page) and of series, one paged list per genre and per country of each, a player page per movie and per episode,
 * the search page, and the lock page when the site has a password. Movies and series keep the order they have in their catalog files.
 */
function renderSite(movies, series, config) {
  const playable = withUniquePageIds([...movies, ...series]);
  const makeSection = (section, sectionMovies) => ({
    all: { ...section, movies: sectionMovies },
    genres: groupMoviesByFilter(sectionMovies, GENRE_FILTER, section.folder),
    countries: groupMoviesByFilter(sectionMovies, COUNTRY_FILTER, section.folder),
  });
  const sections = [makeSection(MOVIE_SECTION, playable.slice(0, movies.length))];
  if (series.length) sections.push(makeSection(SERIES_SECTION, playable.slice(movies.length)));
  // A catalog without any thumbnail gets the plain text list instead of rows of blank tiles.
  const showThumbnails = playable.some((movie) => movie.thumbnail);

  const pages = [];
  for (const section of sections) {
    for (const list of [section.all, ...section.genres, ...section.countries]) {
      const pageCount = Math.max(1, Math.ceil(list.movies.length / config.pageSize));
      for (let currentPage = 1; currentPage <= pageCount; currentPage++) {
        const firstIndex = (currentPage - 1) * config.pageSize;
        pages.push({
          path: listPagePath(list, currentPage),
          html: renderListPage({
            config,
            sections,
            section,
            list,
            currentPage,
            pageCount,
            movies: list.movies.slice(firstIndex, firstIndex + config.pageSize),
            showThumbnails,
          }),
        });
      }
    }
  }
  for (const movie of playable) {
    const videoCount = movie.episodes ? movie.episodes.length : 1;
    for (let episodeIndex = 0; episodeIndex < videoCount; episodeIndex++) {
      pages.push({ path: playerPagePath(movie, episodeIndex), html: renderPlayerPage(movie, episodeIndex, config) });
    }
  }
  pages.push({ path: SEARCH_PAGE, html: renderSearchPage({ config, sections, showThumbnails }) });
  if (config.password) pages.push({ path: LOCK_PAGE, html: renderLockPage(config) });
  return pages;
}

module.exports = { renderSite, visiblePageNumbers };
