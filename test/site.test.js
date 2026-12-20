'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { renderSite, visiblePageNumbers } = require('../lib/site');

const CONFIG = { siteTitle: 'Rạp Nhà', pageSize: 24 };
const SITE_ASSETS = ['style.css', 'nav.js', 'player.js', 'hls.light.min.js', 'robots.txt'];
const MOVIE_HOST = 'https://example.com/';

function makeMovies(count, genres, titlePrefix = 'Phim') {
  return Array.from({ length: count }, (unused, index) => {
    const number = String(index + 1).padStart(3, '0');
    return { title: `${titlePrefix} ${number}`, url: `${MOVIE_HOST}${titlePrefix}-${number}.mp4`, ext: 'mp4', genres };
  });
}

function pageByPath(pages, pagePath) {
  const page = pages.find((candidate) => candidate.path === pagePath);
  assert.ok(page, `page ${pagePath} was not generated`);
  return page.html;
}

function countCards(html) {
  return (html.match(/class="card"/g) || []).length;
}

test('renderSite splits the full list into pages of pageSize', () => {
  const pages = renderSite(makeMovies(50, ['Hành động']), CONFIG);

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

  const html = pageByPath(renderSite(movies, CONFIG), 'index.html');

  assert.ok(html.indexOf('Zeta') < html.indexOf('Alpha'));
  assert.ok(html.indexOf('Alpha') < html.indexOf('Mu'));
});

test('renderSite makes one paged list per genre holding only that genre', () => {
  const movies = [...makeMovies(30, ['Hành động']), ...makeMovies(3, ['Hài', 'Hành động'], 'Vui')];

  const pages = renderSite(movies, CONFIG);
  const comedy = pageByPath(pages, 'g/hai/index.html');
  const actionPageTwo = pageByPath(pages, 'g/hanh-dong/p2.html');

  assert.equal(countCards(comedy), 3);
  assert.equal(countCards(actionPageTwo), 33 - 24);
  assert.equal(comedy.includes('Phim 001'), false);
  assert.match(comedy, /<a class="on" href="\.\.\/\.\.\/g\/hai\/index\.html">Hài \(3\)<\/a>/);
  assert.match(comedy, /<a href="\.\.\/\.\.\/index\.html">Tất cả \(33\)<\/a>/);
  assert.match(comedy, /<a href="\.\.\/\.\.\/g\/hanh-dong\/index\.html">Hành động \(33\)<\/a>/);
});

test('renderSite merges genres that differ only in accents or case into one list', () => {
  const movies = [
    { title: 'A', url: `${MOVIE_HOST}a.mp4`, ext: 'mp4', genres: ['Hành động'] },
    { title: 'B', url: `${MOVIE_HOST}b.mp4`, ext: 'mp4', genres: ['hanh dong'] },
  ];

  const pages = renderSite(movies, CONFIG);

  assert.equal(countCards(pageByPath(pages, 'g/hanh-dong/index.html')), 2);
  assert.equal(pages.filter((page) => page.path.startsWith('g/')).length, 1);
});

test('every link and asset in every page points at a generated page or a site asset', () => {
  const movies = [
    ...makeMovies(60, ['Hành động', 'Viễn tưởng']),
    ...makeMovies(5, [], 'Khác'),
    { title: 'Phim HLS', url: `${MOVIE_HOST}hls/index.m3u8`, ext: 'm3u8', genres: ['Hài'] },
  ];
  const pages = renderSite(movies, CONFIG);
  const knownPaths = new Set([...pages.map((page) => page.path), ...SITE_ASSETS]);

  let checkedLinks = 0;
  for (const page of pages) {
    for (const match of page.html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      const target = match[1];
      if (target.startsWith(MOVIE_HOST) || target.startsWith('data:')) continue;
      const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(page.path), target));
      assert.ok(knownPaths.has(resolved), `${page.path} links to missing ${target}`);
      checkedLinks++;
    }
  }
  assert.ok(checkedLinks > pages.length);
});

test('every page tells search engines not to index it', () => {
  const movies = [...makeMovies(30, ['Hành động']), { title: 'Phim HLS', url: `${MOVIE_HOST}hls/index.m3u8`, ext: 'm3u8' }];
  const pages = renderSite(movies, CONFIG);

  for (const page of pages) {
    assert.ok(page.html.includes('<meta name="robots" content="noindex,nofollow">'), `${page.path} can be indexed`);
  }
});

test('the pager links to the previous and next page and marks the current one', () => {
  const pages = renderSite(makeMovies(60, []), CONFIG);
  const pageTwo = pageByPath(pages, 'p2.html');

  assert.match(pageTwo, /<a href="index\.html">‹ Trước<\/a>/);
  assert.match(pageTwo, /<span class="on">2<\/span>/);
  assert.match(pageTwo, /<a href="p3\.html">Sau ›<\/a>/);
  assert.equal(pageByPath(pages, 'index.html').includes('‹ Trước'), false);
  assert.equal(pageByPath(pages, 'p3.html').includes('Sau ›'), false);
});

test('a list that fits on one page has no pager', () => {
  const html = pageByPath(renderSite(makeMovies(5, []), CONFIG), 'index.html');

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

  const html = pageByPath(renderSite(movies, CONFIG), 'm/phim-a.html');

  assert.match(html, /<video id="v" src="https:\/\/example\.com\/Phim%20A\.mp4" data-player="native" controls autoplay/);
  assert.equal(html.includes('hls.light.min.js'), false);
  assert.match(html, /<h1>Phim A<\/h1>/);
  assert.match(html, /<a id="back" href="\.\.\/index\.html">/);
});

test('a movie with ext m3u8 plays in the HLS player and loads hls.js before player.js', () => {
  const movies = [{ title: 'Phim HLS', url: `${MOVIE_HOST}phim/index.m3u8?token=1`, ext: 'm3u8', genres: [] }];

  const html = pageByPath(renderSite(movies, CONFIG), 'm/phim-hls.html');

  assert.match(html, /<video id="v" src="[^"]+" data-player="hls" /);
  assert.match(html, /<script src="\.\.\/hls\.light\.min\.js"><\/script>\n<script src="\.\.\/player\.js"><\/script>/);
});

test('the player page carries the subtitle link only for a movie that has one', () => {
  const movies = [
    { title: 'Có phụ đề', url: `${MOVIE_HOST}a.mp4`, ext: 'mp4', genres: [], subtitle: `${MOVIE_HOST}a.srt?lang="vi"` },
    { title: 'Không phụ đề', url: `${MOVIE_HOST}b.mp4`, ext: 'mp4', genres: [] },
  ];

  const pages = renderSite(movies, CONFIG);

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

  const pages = renderSite(movies, CONFIG);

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

  const pages = renderSite(movies, CONFIG);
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

  const moviePaths = renderSite(movies, CONFIG).map((page) => page.path).filter((pagePath) => pagePath.startsWith('m/'));

  assert.deepEqual(moviePaths.sort(), ['m/phim-a-2.html', 'm/phim-a.html']);
});

test('a title made of symbols cannot place the player page outside the m folder', () => {
  const movies = [
    { title: '../../evil', url: `${MOVIE_HOST}1.mp4`, ext: 'mp4', genres: [] },
    { title: '../..', url: `${MOVIE_HOST}2.mp4`, ext: 'mp4', genres: [] },
  ];

  const moviePaths = renderSite(movies, CONFIG).map((page) => page.path).filter((pagePath) => pagePath.startsWith('m/'));

  assert.equal(moviePaths[0], 'm/evil.html');
  assert.match(moviePaths[1], /^m\/phim-[0-9a-f]{8}\.html$/);
});

test('movies whose titles have no slug each get their own page and leave other movies their slug', () => {
  const movies = [
    { title: '기생충', url: `${MOVIE_HOST}1.mp4`, ext: 'mp4', genres: [] },
    { title: '???', url: `${MOVIE_HOST}2.mp4`, ext: 'mp4', genres: [] },
    { title: 'Phim', url: `${MOVIE_HOST}3.mp4`, ext: 'mp4', genres: [] },
  ];
  const moviePathsOf = (catalog) => renderSite(catalog, CONFIG)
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

  const pages = renderSite(movies, CONFIG);
  const genrePages = pages.filter((page) => page.path.startsWith('g/'));
  const cardsByGenreChip = Object.fromEntries(
    genrePages.map((page) => [page.html.match(/class="on"[^>]*>([^<]+) \(\d+\)</)[1], countCards(page.html)]),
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

  const pages = renderSite(movies, CONFIG);
  const home = pageByPath(pages, 'index.html');

  assert.match(
    home,
    /<a class="card" href="m\/co-anh\.html"><img src="https:\/\/example\.com\/a\.jpg\?w=180&amp;h=&quot;270&quot;" width="180" height="270" loading="lazy" alt=""><b>Có ảnh<\/b><\/a>/,
  );
  assert.match(home, /<a class="card" href="m\/khong-anh\.html"><span><\/span><b>Không ảnh<\/b><\/a>/);
  assert.match(home, /<div class="list">/);
  assert.match(pageByPath(pages, 'g/hai/index.html'), /<img src="https:\/\/example\.com\/a\.jpg/);
});

test('a catalog without any thumbnail gets a text-only list', () => {
  const html = pageByPath(renderSite(makeMovies(3, []), CONFIG), 'index.html');

  assert.match(html, /<div class="list text">/);
  assert.match(html, /<a class="card" href="m\/phim-001\.html">Phim 001<\/a>/);
  assert.equal(html.includes('<img'), false);
  assert.equal(html.includes('<span></span>'), false);
});

test('an empty catalog still renders a home page that says there are no movies', () => {
  const pages = renderSite([], CONFIG);

  assert.deepEqual(pages.map((page) => page.path), ['index.html']);
  assert.match(pages[0].html, /Chưa có phim nào/);
});
