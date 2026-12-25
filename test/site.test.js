'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { renderSite, visiblePageNumbers } = require('../lib/site');

const CONFIG = { siteTitle: 'Rạp Nhà', pageSize: 24 };
const SITE_ASSETS = ['style.css', 'nav.js', 'player.js', 'search.js', 'lock.js', 'hls.light.min.js', 'robots.txt'];
const MOVIE_HOST = 'https://example.com/';

function makeMovies(count, genres, titlePrefix = 'Phim') {
  return Array.from({ length: count }, (unused, index) => {
    const number = String(index + 1).padStart(3, '0');
    return { title: `${titlePrefix} ${number}`, url: `${MOVIE_HOST}${titlePrefix}-${number}.mp4`, ext: 'mp4', genres };
  });
}

function makeSeries(title, episodeCount, genres = []) {
  const episodes = Array.from({ length: episodeCount }, (unused, index) => ({
    name: String(index + 1),
    url: `${MOVIE_HOST}${title}/${index + 1}/index.m3u8`,
  }));
  return { title, ext: 'm3u8', genres, episodes };
}

function pageByPath(pages, pagePath) {
  const page = pages.find((candidate) => candidate.path === pagePath);
  assert.ok(page, `page ${pagePath} was not generated`);
  return page.html;
}

function countCards(html) {
  return (html.match(/class="card"/g) || []).length;
}

/** What the search page hands to search.js. */
function searchCatalogOf(pages) {
  const catalogJson = pageByPath(pages, 'search.html').match(/<script id="catalog" type="application\/json">(.*)<\/script>/)[1];
  return JSON.parse(catalogJson);
}

test('renderSite splits the full list into pages of pageSize', () => {
  const pages = renderSite(makeMovies(50, ['Hành động']), [], CONFIG);

  assert.equal(countCards(pageByPath(pages, 'index.html')), 24);
  assert.equal(countCards(pageByPath(pages, 'p2.html')), 24);
  assert.equal(countCards(pageByPath(pages, 'p3.html')), 2);
  assert.equal(pages.some((page) => page.path === 'p4.html'), false);
});

test('renderSite lists movies in the order of the catalog file', () => {
  const movies = [
    { title: 'Zeta', url: `${MOVIE_HOST}z.mp4`, ext: 'mp4', genres: [] },
    { title: 'Alpha', url: `${MOVIE_HOST}a.mp4`, ext: 'mp4', genres: [] },
    { title: 'Mu', url: `${MOVIE_HOST}m.mp4`, ext: 'mp4', genres: [] },
  ];

  const html = pageByPath(renderSite(movies, [], CONFIG), 'index.html');

  assert.ok(html.indexOf('Zeta') < html.indexOf('Alpha'));
  assert.ok(html.indexOf('Alpha') < html.indexOf('Mu'));
});

test('renderSite makes one paged list per genre holding only that genre', () => {
  const movies = [...makeMovies(30, ['Hành động']), ...makeMovies(3, ['Hài', 'Hành động'], 'Vui')];

  const pages = renderSite(movies, [], CONFIG);
  const comedy = pageByPath(pages, 'g/hai/index.html');
  const actionPageTwo = pageByPath(pages, 'g/hanh-dong/p2.html');

  assert.equal(countCards(comedy), 3);
  assert.equal(countCards(actionPageTwo), 33 - 24);
  assert.equal(comedy.includes('Phim 001'), false);
  assert.match(comedy, /<a class="on" href="\.\.\/\.\.\/g\/hai\/index\.html">Hài \(3\)<\/a>/);
  assert.match(comedy, /<a class="on" href="\.\.\/\.\.\/index\.html">Phim chiếu rạp \(33\)<\/a>/);
  assert.match(comedy, /<a href="\.\.\/\.\.\/g\/hanh-dong\/index\.html">Hành động \(33\)<\/a>/);
});

test('renderSite merges genres that differ only in accents or case into one list', () => {
  const movies = [
    { title: 'A', url: `${MOVIE_HOST}a.mp4`, ext: 'mp4', genres: ['Hành động'] },
    { title: 'B', url: `${MOVIE_HOST}b.mp4`, ext: 'mp4', genres: ['hanh dong'] },
  ];

  const pages = renderSite(movies, [], CONFIG);

  assert.equal(countCards(pageByPath(pages, 'g/hanh-dong/index.html')), 2);
  assert.equal(pages.filter((page) => page.path.startsWith('g/')).length, 1);
});

test('every link and asset in every page points at a generated page or a site asset', () => {
  const movies = [
    ...makeMovies(60, ['Hành động', 'Viễn tưởng']),
    ...makeMovies(5, [], 'Khác'),
    { title: 'Phim HLS', url: `${MOVIE_HOST}hls/index.m3u8`, ext: 'm3u8', genres: ['Hài'] },
  ];
  const series = [
    makeSeries('Bộ ngắn', 3, ['Hài']),
    { ...makeSeries('Bộ dài', 230, ['Cổ trang']), language: 'Vietsub', otherVersions: [{ language: 'Thuyết Minh', episodes: makeSeries('TM', 120).episodes }] },
  ];
  const pages = renderSite(movies, series, CONFIG);
  const knownPaths = new Set([...pages.map((page) => page.path), ...SITE_ASSETS]);

  let checkedLinks = 0;
  for (const page of pages) {
    for (const match of page.html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      const target = match[1].split('#')[0];
      if (target.startsWith(MOVIE_HOST) || target.startsWith('data:')) continue;
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(page.path), target));
      assert.ok(knownPaths.has(resolved), `${page.path} links to missing ${target}`);
      checkedLinks++;
    }
  }
  assert.ok(checkedLinks > pages.length);
});

test('a card link carries the list page it is on, for the player page to link back to', () => {
  const pages = renderSite(makeMovies(30, ['Hài']), [], CONFIG);

  assert.match(pageByPath(pages, 'index.html'), /<a class="card" href="m\/phim-001\.html#index\.html">/);
  assert.match(pageByPath(pages, 'p2.html'), /<a class="card" href="m\/phim-025\.html#p2\.html">/);
  assert.match(
    pageByPath(pages, 'g/hai/p2.html'),
    /<a class="card" href="\.\.\/\.\.\/m\/phim-025\.html#g\/hai\/p2\.html">/,
  );
  for (const page of pages) {
    for (const cardLink of page.html.matchAll(/class="card"[^>]* href="[^"#]+#([^"]+)"/g)) {
      assert.equal(cardLink[1], page.path);
    }
  }
});

test('every page tells search engines not to index it', () => {
  const movies = [...makeMovies(30, ['Hành động']), { title: 'Phim HLS', url: `${MOVIE_HOST}hls/index.m3u8`, ext: 'm3u8' }];
  const pages = renderSite(movies, [], CONFIG);

  for (const page of pages) {
    assert.ok(page.html.includes('<meta name="robots" content="noindex,nofollow">'), `${page.path} can be indexed`);
  }
});

test('the pager links to the previous and next page and marks the current one', () => {
  const pages = renderSite(makeMovies(60, []), [], CONFIG);
  const pageTwo = pageByPath(pages, 'p2.html');

  assert.match(pageTwo, /<a href="index\.html">‹ Trước<\/a>/);
  assert.match(pageTwo, /<span class="on">2<\/span>/);
  assert.match(pageTwo, /<a href="p3\.html">Sau ›<\/a>/);
  assert.equal(pageByPath(pages, 'index.html').includes('‹ Trước'), false);
  assert.equal(pageByPath(pages, 'p3.html').includes('Sau ›'), false);
});

test('a list that fits on one page has no pager', () => {
  const html = pageByPath(renderSite(makeMovies(5, []), [], CONFIG), 'index.html');

  assert.equal(html.includes('class="pages"'), false);
});

test('visiblePageNumbers keeps the first, last and nearby pages and marks gaps', () => {
  assert.deepEqual(visiblePageNumbers(1, 3), [1, 2, 3]);
  assert.deepEqual(visiblePageNumbers(10, 20), [1, null, 8, 9, 10, 11, 12, null, 20]);
  assert.deepEqual(visiblePageNumbers(1, 20), [1, 2, 3, null, 20]);
  assert.deepEqual(visiblePageNumbers(20, 20), [1, null, 18, 19, 20]);
});

test('a movie with a video-file ext plays in the native player without hls.js', () => {
  const movies = [{ title: 'Phim A', url: `${MOVIE_HOST}Phim%20A.mp4`, ext: 'mp4', genres: [] }];

  const html = pageByPath(renderSite(movies, [], CONFIG), 'm/phim-a.html');

  assert.match(html, /<video id="v" src="https:\/\/example\.com\/Phim%20A\.mp4" data-player="native" controls autoplay/);
  assert.equal(html.includes('hls.light.min.js'), false);
  assert.match(html, /<h1>Phim A<\/h1>/);
  assert.match(html, /<a id="back" href="\.\.\/index\.html" data-root="\.\.\/" data-movie="phim-a">/);
});

test('the player page shows the year, rating, genres and description beside the video', () => {
  const movies = [{
    title: 'Phim A',
    url: `${MOVIE_HOST}a.mp4`,
    ext: 'mp4',
    genres: ['Hài', 'Tâm lý'],
    year: 2024,
    rating: 9,
    description: 'Một <b>gia đình</b> & căn nhà lạ.',
  }];

  const html = pageByPath(renderSite(movies, [], CONFIG), 'm/phim-a.html');

  assert.match(
    html,
    /<div class="info">\n<a id="back" [^>]+>‹ Danh sách<\/a>\n<h1>Phim A<\/h1>\n<p class="facts">Năm sản xuất: 2024<br>Đánh giá: <i>★ 9\.0<\/i>\/10<br>Thể loại: Hài, Tâm lý<\/p>\n<p>Một &lt;b&gt;gia đình&lt;\/b&gt; &amp; căn nhà lạ\.<\/p>\n<\/div>\n<video /,
  );
});

test('the player page leaves out the facts and description a movie does not have', () => {
  const movies = [{ title: 'Phim A', url: `${MOVIE_HOST}a.mp4`, ext: 'mp4', genres: [] }];

  const html = pageByPath(renderSite(movies, [], CONFIG), 'm/phim-a.html');

  assert.match(html, /<h1>Phim A<\/h1>\n<\/div>/);
  assert.equal(html.includes('<p'), false);
});

test('the player page cuts a long description at a word and marks the cut', () => {
  const sentence = 'Chuyện kể về một gia đình nhỏ, ';
  const movies = [{ title: 'Phim A', url: `${MOVIE_HOST}a.mp4`, ext: 'mp4', genres: [], description: sentence.repeat(20).trim() }];

  const shown = pageByPath(renderSite(movies, [], CONFIG), 'm/phim-a.html').match(/<p>(.*)<\/p>/)[1];

  assert.ok(shown.length <= 401, `description has ${shown.length} characters`);
  assert.ok(shown.length > 350);
  assert.match(shown, /[^\s,]…$/);
  assert.ok(sentence.repeat(20).startsWith(shown.slice(0, -1)));
  assert.match(shown.slice(0, -1), /(Chuyện|kể|về|một|gia|đình|nhỏ)$/);
});

test('a movie with ext m3u8 plays in the HLS player and loads hls.js before player.js', () => {
  const movies = [{ title: 'Phim HLS', url: `${MOVIE_HOST}phim/index.m3u8?token=1`, ext: 'm3u8', genres: [] }];

  const html = pageByPath(renderSite(movies, [], CONFIG), 'm/phim-hls.html');

  assert.match(html, /<video id="v" src="[^"]+" data-player="hls" /);
  assert.match(
    html,
    /<script src="\.\.\/hls\.light\.min\.js"><\/script>\n<script src="\.\.\/nav\.js"><\/script>\n<script src="\.\.\/player\.js"><\/script>/,
  );
});

test('the player page carries the subtitle link only for a movie that has one', () => {
  const movies = [
    { title: 'Có phụ đề', url: `${MOVIE_HOST}a.mp4`, ext: 'mp4', genres: [], subtitle: `${MOVIE_HOST}a.srt?lang="vi"` },
    { title: 'Không phụ đề', url: `${MOVIE_HOST}b.mp4`, ext: 'mp4', genres: [] },
  ];

  const pages = renderSite(movies, [], CONFIG);

  assert.match(
    pageByPath(pages, 'm/co-phu-de.html'),
    /<video id="v" src="[^"]+" data-player="native" data-subtitle="https:\/\/example\.com\/a\.srt\?lang=&quot;vi&quot;" controls/,
  );
  assert.equal(pageByPath(pages, 'm/khong-phu-de.html').includes('data-subtitle'), false);
});

test('the player follows ext, not the shape of the link', () => {
  const movies = [
    { title: 'HLS không đuôi', url: `${MOVIE_HOST}stream?id=7`, ext: 'm3u8', genres: [] },
    { title: 'MP4 có chữ m3u8', url: `${MOVIE_HOST}m3u8/a.m3u8.mp4`, ext: 'mp4', genres: [] },
  ];

  const pages = renderSite(movies, [], CONFIG);

  assert.match(pageByPath(pages, 'm/hls-khong-duoi.html'), /data-player="hls"/);
  assert.match(pageByPath(pages, 'm/hls-khong-duoi.html'), /hls\.light\.min\.js/);
  assert.match(pageByPath(pages, 'm/mp4-co-chu-m3u8.html'), /data-player="native"/);
  assert.equal(pageByPath(pages, 'm/mp4-co-chu-m3u8.html').includes('hls.light.min.js'), false);
});

test('text from the catalog is escaped in the page', () => {
  const movies = [{
    title: '<script>alert(1)</script> & "Bạn"',
    url: `${MOVIE_HOST}a.mp4?x="y"`,
    ext: 'mp4',
    genres: ['<b>X</b>'],
  }];

  const pages = renderSite(movies, [], CONFIG);
  const allHtml = pages.map((page) => page.html).join('\n');

  assert.equal(allHtml.includes('<script>alert(1)'), false);
  assert.equal(allHtml.includes('<b>X</b>'), false);
  assert.ok(allHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Bạn&quot;'));
  assert.ok(allHtml.includes('src="https://example.com/a.mp4?x=&quot;y&quot;"'));
});

test('two movies with the same title get separate player pages', () => {
  const movies = [
    { title: 'Phim A', url: `${MOVIE_HOST}1.mp4`, ext: 'mp4', genres: [] },
    { title: 'Phim A', url: `${MOVIE_HOST}2.mp4`, ext: 'mp4', genres: [] },
  ];

  const moviePaths = renderSite(movies, [], CONFIG).map((page) => page.path).filter((pagePath) => pagePath.startsWith('m/'));

  assert.deepEqual(moviePaths.sort(), ['m/phim-a-2.html', 'm/phim-a.html']);
});

test('a title made of symbols cannot place the player page outside the m folder', () => {
  const movies = [
    { title: '../../evil', url: `${MOVIE_HOST}1.mp4`, ext: 'mp4', genres: [] },
    { title: '../..', url: `${MOVIE_HOST}2.mp4`, ext: 'mp4', genres: [] },
  ];

  const moviePaths = renderSite(movies, [], CONFIG).map((page) => page.path).filter((pagePath) => pagePath.startsWith('m/'));

  assert.equal(moviePaths[0], 'm/evil.html');
  assert.match(moviePaths[1], /^m\/phim-[0-9a-f]{8}\.html$/);
});

test('movies whose titles have no slug each get their own page and leave other movies their slug', () => {
  const movies = [
    { title: '기생충', url: `${MOVIE_HOST}1.mp4`, ext: 'mp4', genres: [] },
    { title: '???', url: `${MOVIE_HOST}2.mp4`, ext: 'mp4', genres: [] },
    { title: 'Phim', url: `${MOVIE_HOST}3.mp4`, ext: 'mp4', genres: [] },
  ];
  const moviePathsOf = (catalog) => renderSite(catalog, [], CONFIG)
    .filter((page) => page.path.startsWith('m/'))
    .map((page) => [page.html.match(/<h1>(.*)<\/h1>/)[1], page.path]);

  const pathByTitle = Object.fromEntries(moviePathsOf(movies));
  const pathByTitleReordered = Object.fromEntries(moviePathsOf([...movies].reverse()));

  assert.equal(pathByTitle.Phim, 'm/phim.html');
  assert.match(pathByTitle['기생충'], /^m\/phim-[0-9a-f]{8}\.html$/);
  assert.match(pathByTitle['???'], /^m\/phim-[0-9a-f]{8}\.html$/);
  assert.notEqual(pathByTitle['기생충'], pathByTitle['???']);
  assert.deepEqual(pathByTitleReordered, pathByTitle);
});

test('genres whose names have no slug stay separate lists and do not swallow other genres', () => {
  const movies = [
    { title: 'A', url: `${MOVIE_HOST}a.mp4`, ext: 'mp4', genres: ['动作'] },
    { title: 'B', url: `${MOVIE_HOST}b.mp4`, ext: 'mp4', genres: ['喜剧'] },
    { title: 'C', url: `${MOVIE_HOST}c.mp4`, ext: 'mp4', genres: ['Khác'] },
    { title: 'D', url: `${MOVIE_HOST}d.mp4`, ext: 'mp4', genres: ['动作'.normalize('NFD')] },
  ];

  const pages = renderSite(movies, [], CONFIG);
  const genrePages = pages.filter((page) => page.path.startsWith('g/'));
  const cardsByGenreChip = Object.fromEntries(
    // The first marked chip is the section; the genre comes after it.
    genrePages.map((page) => [[...page.html.matchAll(/class="on"[^>]*>([^<]+) \(\d+\)</g)].pop()[1], countCards(page.html)]),
  );

  assert.deepEqual(cardsByGenreChip, { '动作': 2, '喜剧': 1, 'Khác': 1 });
  assert.equal(countCards(pageByPath(pages, 'g/khac/index.html')), 1);
  assert.equal(genrePages.filter((page) => /^g\/the-loai-[0-9a-f]{8}\/index\.html$/.test(page.path)).length, 2);
});

test('a card shows the movie thumbnail, or a blank tile when that movie has none', () => {
  const movies = [
    { title: 'Có ảnh', url: `${MOVIE_HOST}a.mp4`, ext: 'mp4', genres: ['Hài'], thumbnail: `${MOVIE_HOST}a.jpg?w=180&h="270"` },
    { title: 'Không ảnh', url: `${MOVIE_HOST}b.mp4`, ext: 'mp4', genres: ['Hài'] },
  ];

  const pages = renderSite(movies, [], CONFIG);
  const home = pageByPath(pages, 'index.html');

  assert.match(
    home,
    /<a class="card" href="m\/co-anh\.html#index\.html"><img src="https:\/\/example\.com\/a\.jpg\?w=180&amp;h=&quot;270&quot;" width="180" height="270" loading="lazy" alt=""><b>Có ảnh<\/b><\/a>/,
  );
  assert.match(home, /<a class="card" href="m\/khong-anh\.html#index\.html"><span><\/span><b>Không ảnh<\/b><\/a>/);
  assert.match(home, /<div class="list">/);
  assert.match(pageByPath(pages, 'g/hai/index.html'), /<img src="https:\/\/example\.com\/a\.jpg/);
});

test('a catalog without any thumbnail gets a text-only list', () => {
  const html = pageByPath(renderSite(makeMovies(3, []), [], CONFIG), 'index.html');

  assert.match(html, /<div class="list text">/);
  assert.match(html, /<a class="card" href="m\/phim-001\.html#index\.html">Phim 001<\/a>/);
  assert.equal(html.includes('<img'), false);
  assert.equal(html.includes('<span></span>'), false);
});

test('a card shows the rating and the year of a movie that has them', () => {
  const rated = { title: 'Có điểm', url: `${MOVIE_HOST}a.mp4`, ext: 'mp4', genres: [], rating: 8.46, year: 2024 };
  const yearOnly = { title: 'Chỉ có năm', url: `${MOVIE_HOST}b.mp4`, ext: 'mp4', genres: [], year: 2020 };
  const unrated = { title: 'Zero', url: `${MOVIE_HOST}c.mp4`, ext: 'mp4', genres: [], rating: 0 };
  const poster = { thumbnail: `${MOVIE_HOST}a.jpg` };

  const textList = pageByPath(renderSite([rated, yearOnly, unrated], [], CONFIG), 'index.html');
  const tileList = pageByPath(renderSite([{ ...rated, ...poster }, yearOnly], [], CONFIG), 'index.html');

  assert.match(textList, /">Có điểm<small><i>★ 8\.5<\/i> · 2024<\/small><\/a>/);
  assert.match(textList, /">Chỉ có năm<small>2020<\/small><\/a>/);
  assert.match(textList, /">Zero<small><i>★ 0\.0<\/i><\/small><\/a>/);
  assert.match(tileList, /<b>Có điểm<\/b><small><i>★ 8\.5<\/i> · 2024<\/small><\/a>/);
  assert.match(tileList, /<span><\/span><b>Chỉ có năm<\/b><small>2020<\/small><\/a>/);
});

test('an empty catalog still renders a home page that says there are no movies', () => {
  const pages = renderSite([], [], CONFIG);

  assert.deepEqual(pages.map((page) => page.path), ['index.html', 'search.html']);
  assert.match(pages[0].html, /Chưa có phim nào/);
});

test('the home page lists only movies, and series get their own list with their own genres', () => {
  const movies = [...makeMovies(2, ['Hài']), ...makeMovies(1, ['Kinh dị'], 'Ma')];
  const series = [makeSeries('Bộ A', 2, ['Hài']), makeSeries('Bộ B', 3, ['Cổ trang'])];

  const pages = renderSite(movies, series, CONFIG);
  const home = pageByPath(pages, 'index.html');
  const seriesList = pageByPath(pages, 's/index.html');
  const seriesComedy = pageByPath(pages, 's/g/hai/index.html');

  assert.equal(countCards(home), 3);
  assert.equal(home.includes('Bộ A'), false);
  assert.match(home, /<a class="on" href="index\.html">Phim chiếu rạp \(3\)<\/a>\n<a href="s\/index\.html">Phim dài tập \(2\)<\/a>/);
  assert.match(home, /<a href="g\/hai\/index\.html">Hài \(2\)<\/a>/);
  assert.equal(home.includes('Cổ trang'), false);

  assert.equal(countCards(seriesList), 2);
  assert.match(seriesList, /<title>Phim dài tập - Rạp Nhà<\/title>/);
  assert.match(seriesList, /<a href="\.\.\/index\.html">Phim chiếu rạp \(3\)<\/a>\n<a class="on" href="\.\.\/s\/index\.html">Phim dài tập \(2\)<\/a>/);
  assert.match(seriesList, /<a href="\.\.\/s\/g\/hai\/index\.html">Hài \(1\)<\/a>/);
  assert.equal(seriesList.includes('Kinh dị'), false);

  assert.equal(countCards(seriesComedy), 1);
  assert.match(seriesComedy, /<title>Hài - Phim dài tập - Rạp Nhà<\/title>/);
  assert.match(seriesComedy, /<a class="on" href="\.\.\/\.\.\/\.\.\/s\/index\.html">Phim dài tập \(2\)<\/a>/);
  assert.equal(countCards(pageByPath(pages, 'g/hai/index.html')), 2);
});

test('a site without series has no series list', () => {
  const pages = renderSite(makeMovies(2, ['Hài']), [], CONFIG);

  assert.equal(pages.some((page) => page.path.startsWith('s/')), false);
  assert.equal(pageByPath(pages, 'index.html').includes('Phim dài tập'), false);
});

test('a series card shows the number of episodes and opens the first episode', () => {
  const series = [{ ...makeSeries('Bộ A', 12), year: 2026, rating: 9 }];

  const html = pageByPath(renderSite([], series, CONFIG), 's/index.html');

  assert.match(html, /<a class="card" href="\.\.\/m\/bo-a\.html#s\/index\.html">Bộ A<small><i>★ 9\.0<\/i> · 2026 · 12 tập<\/small><\/a>/);
});

test('each episode has a player page with the episode numbers as a grid, the playing one marked', () => {
  const series = [{ ...makeSeries('Bộ A', 3, ['Hài']), year: 2026 }];
  series[0].episodes[1].subtitle = `${MOVIE_HOST}2.vtt`;

  const pages = renderSite([], series, CONFIG);
  const first = pageByPath(pages, 'm/bo-a.html');
  const second = pageByPath(pages, 'm/bo-a/2.html');
  const last = pageByPath(pages, 'm/bo-a/3.html');

  assert.match(
    first,
    /<a id="back" href="\.\.\/s\/index\.html" data-root="\.\.\/" data-movie="bo-a">‹ Danh sách<\/a>\n<h1>Bộ A<\/h1>\n<div class="eps" id="eps">\n<a class="on" href="\.\.\/m\/bo-a\.html">1<\/a>\n<a href="\.\.\/m\/bo-a\/2\.html">2<\/a>\n<a href="\.\.\/m\/bo-a\/3\.html">3<\/a>\n<\/div>\n<p class="facts">Năm sản xuất: 2026<br>Thể loại: Hài<\/p>\n<\/div>/,
  );
  assert.match(first, /<video id="v" src="https:\/\/example\.com\/Bộ A\/1\/index\.m3u8" data-player="hls" data-next="\.\.\/m\/bo-a\/2\.html" controls/);

  assert.match(second, /<title>Bộ A - Tập 2 - Rạp Nhà<\/title>/);
  assert.match(second, /<a id="back" href="\.\.\/\.\.\/s\/index\.html" data-root="\.\.\/\.\.\/" data-movie="bo-a">/);
  assert.match(second, /<a href="\.\.\/\.\.\/m\/bo-a\.html">1<\/a>\n<a class="on" href="\.\.\/\.\.\/m\/bo-a\/2\.html">2<\/a>/);
  assert.match(second, /src="https:\/\/example\.com\/Bộ A\/2\/index\.m3u8" data-player="hls" data-subtitle="https:\/\/example\.com\/2\.vtt" data-next="\.\.\/\.\.\/m\/bo-a\/3\.html"/);
  assert.match(second, /<script src="\.\.\/\.\.\/hls\.light\.min\.js">/);

  assert.equal(last.includes('data-next'), false);
  assert.equal(last.includes('data-subtitle'), false);
});

test('a long series shows the episodes around the playing one and links to the other ranges', () => {
  const pages = renderSite([], [makeSeries('Bộ dài', 230)], CONFIG);
  const html = pageByPath(pages, 'm/bo-dai/150.html');
  const grid = html.match(/<div class="eps" id="eps">\n([\s\S]*?)\n<\/div>/)[1].split('\n');

  assert.equal(grid.length, 100);
  assert.equal(grid[0], '<a href="../../m/bo-dai/101.html">101</a>');
  assert.equal(grid[49], '<a class="on" href="../../m/bo-dai/150.html">150</a>');
  assert.equal(grid[99], '<a href="../../m/bo-dai/200.html">200</a>');
  assert.match(
    html,
    /<div class="eps">\n<a href="\.\.\/\.\.\/m\/bo-dai\.html">1–100<\/a>\n<a class="on" href="\.\.\/\.\.\/m\/bo-dai\/101\.html">101–200<\/a>\n<a href="\.\.\/\.\.\/m\/bo-dai\/201\.html">201–230<\/a>\n<\/div>/,
  );
  assert.equal(pageByPath(pages, 'm/bo-dai/230.html').match(/<div class="eps" id="eps">\n([\s\S]*?)\n<\/div>/)[1].split('\n').length, 30);
  assert.equal(pageByPath(renderSite([], [makeSeries('Vừa', 100)], CONFIG), 'm/vua.html').includes('<div class="eps">'), false);
});

test('a movie and a series with the same title get separate player pages, and an episode name is escaped', () => {
  const movies = [{ title: 'Trùng tên', url: `${MOVIE_HOST}a.mp4`, ext: 'mp4', genres: [] }];
  const series = [{ title: 'Trùng tên', ext: 'mp4', genres: [], episodes: [{ name: '<1>', url: `${MOVIE_HOST}b.mp4` }] }];

  const pages = renderSite(movies, series, CONFIG);

  assert.match(pageByPath(pages, 'm/trung-ten.html'), /src="https:\/\/example\.com\/a\.mp4"/);
  assert.match(pageByPath(pages, 'm/trung-ten-2.html'), /<a class="on" href="\.\.\/m\/trung-ten-2\.html">&lt;1&gt;<\/a>/);
});

test('a site without a password has no lock page and no page sends the viewer to one', () => {
  const pages = renderSite(makeMovies(3, ['Hài']), [], CONFIG);

  assert.equal(pages.some((page) => page.path === 'lock.html'), false);
  for (const page of pages) assert.equal(page.html.includes('lock.html'), false, `${page.path} is locked`);
});

test('every page of a site with a password sends a viewer who has not entered it to the lock page', () => {
  const movies = [...makeMovies(30, ['Hài']), { title: 'Phim HLS', url: `${MOVIE_HOST}hls/index.m3u8`, ext: 'm3u8' }];
  const pages = renderSite(movies, [makeSeries('Bộ ngắn', 2)], { ...CONFIG, password: '0000' });

  const sentToLockPageFrom = (pagePath) => /location\.replace\('([^']*)lock\.html#'/.exec(pageByPath(pages, pagePath));
  assert.equal(sentToLockPageFrom('index.html')[1], '');
  assert.equal(sentToLockPageFrom('g/hai/p2.html')[1], '../../');
  assert.equal(sentToLockPageFrom('m/phim-001.html')[1], '../');
  assert.equal(sentToLockPageFrom('m/bo-ngan/2.html')[1], '../../');
  for (const page of pages) {
    if (page.path !== 'lock.html') assert.ok(sentToLockPageFrom(page.path), `${page.path} opens without the password`);
  }
});

test('the lock page carries the password for lock.js and does not send the viewer to itself', () => {
  const pages = renderSite(makeMovies(1, []), [], { ...CONFIG, password: 'a"b<c' });
  const lockPage = pageByPath(pages, 'lock.html');

  assert.match(lockPage, /<form id="lock" data-password="a&quot;b&lt;c" data-unlocked-key="[a-z-]+">/);
  assert.match(lockPage, /<script src="lock\.js"><\/script>/);
  assert.equal(lockPage.includes('location.replace'), false);
});

function withCountries(movies, countries) {
  return movies.map((movie) => ({ ...movie, countries }));
}

test('each section gets one paged list per main country, shown as a menu row under the genres', () => {
  const movies = [
    ...withCountries(makeMovies(1, ['Hài'], 'Trung'), ['Trung Quốc']),
    ...withCountries(makeMovies(2, [], 'Hàn'), ['Hàn Quốc']),
    ...withCountries(makeMovies(1, [], 'Hợp tác'), ['hàn quốc', 'Việt Nam']),
    ...makeMovies(1, [], 'Không rõ'),
  ];
  const series = withCountries([makeSeries('Bộ Hàn', 2)], ['Hàn Quốc']);

  const pages = renderSite(movies, series, CONFIG);
  const home = pageByPath(pages, 'index.html');
  const koreanMovies = pageByPath(pages, 'c/han-quoc/index.html');
  const koreanSeries = pageByPath(pages, 's/c/han-quoc/index.html');

  assert.match(
    home,
    /<a href="g\/hai\/index\.html">Hài \(1\)<\/a>\n<\/div>\n<div class="genres">\n<a href="c\/viet-nam\/index\.html">Việt Nam \(1\)<\/a>\n<a href="c\/han-quoc\/index\.html">Hàn Quốc \(3\)<\/a>\n<a href="c\/trung-quoc\/index\.html">Trung Quốc \(1\)<\/a>\n<\/div>/,
  );
  assert.equal(countCards(koreanMovies), 3);
  assert.equal(koreanMovies.includes('Không rõ'), false);
  assert.match(koreanMovies, /<title>Hàn Quốc - Rạp Nhà<\/title>/);
  assert.match(koreanMovies, /<a class="on" href="\.\.\/\.\.\/c\/han-quoc\/index\.html">Hàn Quốc \(3\)<\/a>/);
  assert.match(koreanMovies, /<a class="card" href="\.\.\/\.\.\/m\/han-001\.html#c\/han-quoc\/index\.html">/);

  assert.equal(countCards(koreanSeries), 1);
  assert.match(koreanSeries, /<title>Hàn Quốc - Phim dài tập - Rạp Nhà<\/title>/);
  assert.equal(koreanSeries.includes('Trung Quốc'), false);
});

test('a main country takes the countries filed under it, and every other country shares one list, shown last', () => {
  const movies = [
    ...withCountries(makeMovies(1, [], 'Âu Mỹ'), ['Âu Mỹ']),
    ...withCountries(makeMovies(1, [], 'Anh'), ['Anh']),
    ...withCountries(makeMovies(1, [], 'Mỹ'), ['Mỹ']),
    ...withCountries(makeMovies(1, [], 'Cả hai'), ['Canada', 'Âu Mỹ']),
    ...withCountries(makeMovies(2, [], 'Hồng Kông'), ['Hồng Kông']),
    ...withCountries(makeMovies(1, [], 'Đài'), ['Đài Loan', 'Trung Quốc']),
    ...withCountries(makeMovies(20, [], 'Nhật'), ['Nhật Bản']),
    ...withCountries(makeMovies(1, [], 'Chung'), ['Peru', 'Áo']),
    ...withCountries(makeMovies(1, [], 'Lẫn'), ['Âu Mỹ', 'Quốc Gia Khác']),
  ];

  const pages = renderSite(movies, [], CONFIG);
  const others = pageByPath(pages, 'c/quoc-gia-khac/index.html');

  assert.match(
    pageByPath(pages, 'index.html'),
    /<div class="genres">\n<a href="c\/au-my\/index\.html">Âu Mỹ \(5\)<\/a>\n<a href="c\/trung-quoc\/index\.html">Trung Quốc \(3\)<\/a>\n<a href="c\/quoc-gia-khac\/index\.html">Quốc gia khác \(22\)<\/a>\n<\/div>/,
  );
  assert.equal(countCards(pageByPath(pages, 'c/au-my/index.html')), 5);
  assert.equal(countCards(others), 22);
  assert.equal((others.match(/Chung 001/g) || []).length, 1);
  assert.deepEqual(
    [...new Set(pages.map((page) => page.path).filter((pagePath) => pagePath.startsWith('c/')).map((pagePath) => pagePath.split('/')[1]))],
    ['au-my', 'trung-quoc', 'quoc-gia-khac'],
  );
});

test('genres are never merged, however few movies they have', () => {
  const pages = renderSite(makeMovies(1, ['Hiếm']), [], CONFIG);

  assert.equal(countCards(pageByPath(pages, 'g/hiem/index.html')), 1);
});

test('the player page shows the countries of a movie that has them', () => {
  const movies = [{ title: 'Phim A', url: `${MOVIE_HOST}a.mp4`, ext: 'mp4', genres: ['Hài'], year: 2024, countries: ['Hàn Quốc', '<Mỹ>'] }];

  const html = pageByPath(renderSite(movies, [], CONFIG), 'm/phim-a.html');

  assert.match(html, /<p class="facts">Năm sản xuất: 2024<br>Quốc gia: Hàn Quốc, &lt;Mỹ&gt;<br>Thể loại: Hài<\/p>/);
});

test('a fullscreen video drops its focus outline, with the prefixed and the standard selector in separate rules', () => {
  const rules = fs.readFileSync(path.join(__dirname, '..', 'src', 'style.css'), 'utf8').split('\n');

  // One rule for both would be dropped whole by a Chromium that does not know ":fullscreen".
  assert.ok(rules.includes('video:-webkit-full-screen{outline:0}'));
  assert.ok(rules.includes('video:fullscreen{outline:0}'));
});

test('the main menu of every list page links to the search page, which marks itself and shows no filter', () => {
  const pages = renderSite(makeMovies(30, ['Hài']), [makeSeries('Bộ A', 2, ['Cổ trang'])], CONFIG);
  const searchPage = pageByPath(pages, 'search.html');

  assert.match(
    pageByPath(pages, 'index.html'),
    /<a href="s\/index\.html">Phim dài tập \(1\)<\/a>\n<a href="search\.html">Tìm kiếm<\/a>\n<\/div>/,
  );
  assert.match(pageByPath(pages, 'g/hai/p2.html'), /<a href="\.\.\/\.\.\/search\.html">Tìm kiếm<\/a>/);
  assert.match(pageByPath(pages, 's/index.html'), /<a href="\.\.\/search\.html">Tìm kiếm<\/a>/);
  assert.match(searchPage, /<title>Tìm kiếm - Rạp Nhà<\/title>/);
  assert.match(
    searchPage,
    /<a href="index\.html">Phim chiếu rạp \(30\)<\/a>\n<a href="s\/index\.html">Phim dài tập \(1\)<\/a>\n<a class="on" href="search\.html">Tìm kiếm<\/a>\n<\/div>\n<input class="search" id="search" /,
  );
  assert.equal(searchPage.includes('Cổ trang'), false);
  assert.match(searchPage, /<script src="nav\.js"><\/script>\n<script src="search\.js"><\/script>/);
});

test('the search page carries every movie and series, each opened by the link of its card in its section list', () => {
  const pages = renderSite(makeMovies(30, ['Hài']), [makeSeries('Bộ A', 2), makeSeries('Bộ B', 3)], CONFIG);
  const { movies } = searchCatalogOf(pages);

  assert.equal(movies.length, 32);
  assert.equal(movies[0].href, 'm/phim-001.html#index.html');
  assert.equal(movies[24].href, 'm/phim-025.html#p2.html');
  assert.equal(movies[31].href, 'm/bo-b.html#s/index.html');
  for (const movie of movies) {
    const listPage = movie.href.split('#')[1];
    const cardLink = `<a class="card" href="${'../'.repeat(listPage.split('/').length - 1)}${movie.href}">`;
    assert.ok(pageByPath(pages, listPage).includes(cardLink), `${listPage} has no card opening ${movie.href}`);
  }
});

test('the search page carries what a card shows, and as many results to show as a list page has movies', () => {
  const movies = [
    { title: 'Đủ cả', url: `${MOVIE_HOST}a.mp4`, ext: 'mp4', genres: ['Hài'], thumbnail: `${MOVIE_HOST}a.jpg`, rating: 8.46, year: 2024, description: 'Dài' },
    { title: 'Chỉ có tên', url: `${MOVIE_HOST}b.mp4`, ext: 'mp4', genres: [] },
  ];

  const withPosters = renderSite(movies, [makeSeries('Bộ A', 12)], { ...CONFIG, pageSize: 10 });
  const withoutPosters = renderSite(movies.slice(1), [], CONFIG);

  assert.deepEqual(searchCatalogOf(withPosters), {
    showThumbnails: true,
    maxResults: 10,
    movies: [
      { title: 'Đủ cả', href: 'm/du-ca.html#index.html', thumbnail: `${MOVIE_HOST}a.jpg`, rating: 8.46, year: 2024 },
      { title: 'Chỉ có tên', href: 'm/chi-co-ten.html#index.html' },
      { title: 'Bộ A', href: 'm/bo-a.html#s/index.html', episodeCount: 12 },
    ],
  });
  assert.match(pageByPath(withPosters, 'search.html'), /<div class="list" id="results"><\/div>/);
  assert.equal(searchCatalogOf(withoutPosters).showThumbnails, false);
  assert.match(pageByPath(withoutPosters, 'search.html'), /<div class="list text" id="results"><\/div>/);
});

test('a title cannot close the script element that carries the movies of the search page', () => {
  const title = '</script><script>alert(1)</script><!--';
  const pages = renderSite([{ title, url: `${MOVIE_HOST}a.mp4`, ext: 'mp4', genres: [] }], [], CONFIG);

  assert.equal(pageByPath(pages, 'search.html').includes('</script><script>alert(1)'), false);
  assert.equal(pageByPath(pages, 'search.html').includes('<!--'), false);
  assert.equal(searchCatalogOf(pages).movies[0].title, title);
});

const IN_THREE_LANGUAGES = {
  title: 'Phim A',
  url: `${MOVIE_HOST}a-sub.mp4`,
  subtitle: `${MOVIE_HOST}a.vtt`,
  ext: 'mp4',
  genres: ['Hài'],
  language: 'Vietsub',
  otherVersions: [{ language: 'Lồng Tiếng', url: `${MOVIE_HOST}a-lt.mp4` }, { language: 'Thuyết Minh', url: `${MOVIE_HOST}a-tm.mp4` }],
};

test('each section gets a Vietsub list and a Thuyết Minh list, which takes Lồng Tiếng too, as its first filter row', () => {
  const movies = [
    IN_THREE_LANGUAGES,
    { title: 'Phim B', url: `${MOVIE_HOST}b.mp4`, ext: 'mp4', genres: [], language: 'Lồng Tiếng' },
    { title: 'Phim C', url: `${MOVIE_HOST}c.mp4`, ext: 'mp4', genres: [], language: 'Vietsub' },
    { title: 'Phim D', url: `${MOVIE_HOST}d.mp4`, ext: 'mp4', genres: [], language: 'Engsub' },
    { title: 'Phim E', url: `${MOVIE_HOST}e.mp4`, ext: 'mp4', genres: [] },
  ];
  const series = [{ ...makeSeries('Bộ A', 2), language: 'Thuyết Minh' }];

  const pages = renderSite(movies, series, CONFIG);
  const voiced = pageByPath(pages, 'l/thuyet-minh/index.html');

  assert.match(
    pageByPath(pages, 'index.html'),
    /Tìm kiếm<\/a>\n<\/div>\n<div class="genres">\n<a href="l\/vietsub\/index\.html">Vietsub \(2\)<\/a>\n<a href="l\/thuyet-minh\/index\.html">Thuyết Minh \(2\)<\/a>\n<\/div>\n<div class="genres">\n<a href="g\/hai\//,
  );
  assert.equal(countCards(voiced), 2);
  assert.match(voiced, /<title>Thuyết Minh - Rạp Nhà<\/title>/);
  assert.match(voiced, /<a class="on" href="\.\.\/\.\.\/l\/thuyet-minh\/index\.html">/);
  assert.equal(countCards(pageByPath(pages, 'index.html')), 5);
  assert.match(pageByPath(pages, 's/index.html'), /<div class="genres">\n<a href="\.\.\/s\/l\/thuyet-minh\/index\.html">Thuyết Minh \(1\)<\/a>\n<\/div>/);
  assert.deepEqual(
    pages.map((page) => page.path).filter((pagePath) => /^(s\/)?l\//.test(pagePath)),
    ['l/vietsub/index.html', 'l/thuyet-minh/index.html', 's/l/thuyet-minh/index.html'],
  );
});

test('a card opens the version of the list it is on: the voiced one from Thuyết Minh, the first one elsewhere', () => {
  const pages = renderSite([IN_THREE_LANGUAGES], [], CONFIG);

  assert.match(pageByPath(pages, 'index.html'), /<a class="card" href="m\/phim-a\.html#index\.html">/);
  assert.match(pageByPath(pages, 'g/hai/index.html'), /<a class="card" href="\.\.\/\.\.\/m\/phim-a\.html#/);
  assert.match(pageByPath(pages, 'l/vietsub/index.html'), /<a class="card" href="\.\.\/\.\.\/m\/phim-a\.html#l\/vietsub\/index\.html">/);
  assert.match(
    pageByPath(pages, 'l/thuyet-minh/index.html'),
    /<a class="card" href="\.\.\/\.\.\/m\/phim-a\/thuyet-minh\.html#l\/thuyet-minh\/index\.html">/,
  );
});

test('each version of a movie has a player page of its own, linked to the others', () => {
  const pages = renderSite([IN_THREE_LANGUAGES], [], CONFIG);
  const subtitled = pageByPath(pages, 'm/phim-a.html');
  const voiced = pageByPath(pages, 'm/phim-a/thuyet-minh.html');

  assert.match(subtitled, /<video id="v" src="https:\/\/example\.com\/a-sub\.mp4" data-player="native" data-subtitle="/);
  assert.match(
    voiced,
    /<h1>Phim A<\/h1>\n<div class="genres">\n<a href="\.\.\/\.\.\/m\/phim-a\.html">Vietsub<\/a>\n<a href="\.\.\/\.\.\/m\/phim-a\/long-tieng\.html">Lồng Tiếng<\/a>\n<a class="on" href="\.\.\/\.\.\/m\/phim-a\/thuyet-minh\.html">Thuyết Minh<\/a>\n<\/div>\n<p class="facts">Ngôn ngữ: Thuyết Minh<br>/,
  );
  assert.match(voiced, /<video id="v" src="https:\/\/example\.com\/a-tm\.mp4" data-player="native" controls/);
  assert.match(voiced, /<a id="back" href="\.\.\/\.\.\/index\.html" data-root="\.\.\/\.\.\/" data-movie="phim-a">/);
});

test('a movie in one language names it and has no links to other versions', () => {
  const html = pageByPath(renderSite([{ ...IN_THREE_LANGUAGES, otherVersions: undefined }], [], CONFIG), 'm/phim-a.html');

  assert.match(html, /<h1>Phim A<\/h1>\n<p class="facts">Ngôn ngữ: Vietsub<br>Thể loại: Hài<\/p>/);
});

test('a version of a series has its own episodes, and changing the version stays at the episode playing', () => {
  const series = [{
    ...makeSeries('Bộ A', 3),
    language: 'Vietsub',
    otherVersions: [{ language: 'Thuyết Minh', episodes: [{ name: '2', url: `${MOVIE_HOST}tm2` }, { name: '1', url: `${MOVIE_HOST}tm1` }] }],
  }];

  const pages = renderSite([], series, CONFIG);
  const versionLinkOf = (pagePath, language) => pageByPath(pages, pagePath).match(new RegExp(`href="([^"]+)">${language}</a>`))[1];
  const voicedFirst = pageByPath(pages, 'm/bo-a/thuyet-minh.html');

  assert.match(voicedFirst, /src="https:\/\/example\.com\/tm2" data-player="hls" data-next="\.\.\/\.\.\/m\/bo-a\/thuyet-minh\/2\.html"/);
  assert.equal(pageByPath(pages, 'm/bo-a/thuyet-minh/2.html').includes('data-next'), false);
  assert.equal(versionLinkOf('m/bo-a.html', 'Thuyết Minh'), '../m/bo-a/thuyet-minh/2.html');
  assert.equal(versionLinkOf('m/bo-a/2.html', 'Thuyết Minh'), '../../m/bo-a/thuyet-minh.html');
  assert.equal(versionLinkOf('m/bo-a/3.html', 'Thuyết Minh'), '../../m/bo-a/thuyet-minh.html');
  assert.equal(versionLinkOf('m/bo-a/thuyet-minh/2.html', 'Vietsub'), '../../../m/bo-a.html');
  assert.match(pageByPath(pages, 's/l/thuyet-minh/index.html'), /<small>2 tập<\/small>/);
  assert.match(pageByPath(pages, 's/l/vietsub/index.html'), /<small>3 tập<\/small>/);
});

test('player.js accepts every list page a card can carry after "#"', () => {
  const script = fs.readFileSync(path.join(__dirname, '..', 'src', 'player.js'), 'utf8');
  const listPageAfterHash = new RegExp(script.match(/LIST_PAGE_AFTER_HASH = \/(.*)\/;/)[1]);
  const movies = [...makeMovies(30, ['Hài']), { ...IN_THREE_LANGUAGES, countries: ['Việt Nam'] }];
  const pages = renderSite(movies, [{ ...makeSeries('Bộ A', 2), language: 'Vietsub' }], CONFIG);

  for (const page of pages) {
    for (const cardLink of page.html.matchAll(/class="card" href="[^"#]+(#[^"]+)"/g)) assert.match(cardLink[1], listPageAfterHash);
  }
});
