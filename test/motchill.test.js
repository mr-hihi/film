'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { listPageUrl, readMovieList, readMovieDetails, readWatchPage, addCrawledMovies } = require('../lib/motchill');

const LIST_URL = 'https://phim.example/danh-sach/phim-chieu-rap/';

const LIST_PAGE = `
<ul class="menu"><li><a href="https://phim.example/phim/trong-menu/">Menu</a></li></ul>
<div class="list-films film-new">
  <ul>
    <li class="item">
      <a href="https://phim.example/phim/phim-a/" title="Phim A">
        <img class="img-film lazy" data-original="/wp-content/uploads/phim-a-thumb.webp" alt="Phim A" />
      </a>
      <div class="name"><span><a href="https://phim.example/phim/phim-a/">Phim A 2026</a></span></div>
    </li>
    <li class="item">
      <a href="https://phim.example/phim/phim-b/" title="Phim B"><i class="icon-play"></i></a>
    </li>
  </ul>
</div>
<ul> <li><a aria-current="page" class="page-numbers current">1</a></li>
<li><a class="page-numbers" href="https://phim.example/danh-sach/phim-chieu-rap/page/2/">2</a></li>
<li><a class="page-numbers" href="https://phim.example/danh-sach/phim-chieu-rap/page/27/">27</a></li></ul>
<ul class="list-film"><li><a href="https://phim.example/phim/o-cot-ben/">Cột bên</a></li></ul>`;

const MOVIE_PAGE = `
<a class="btn-see btn btn-danger btn-stream-link" href="https://phim.example/xem-phim/phim-a/tap-full-sv-0/" title="Xem phim">Xem phim</a>
<h1>
  <span class="title">Tom &amp; Jerry: Chuy&#7871;n &#x110;i</span>
</h1>
<dl class="col">
  <dt>Năm sản xuất:</dt>
  <dd>2026</dd>
  <dt>Quốc gia:</dt>
  <dd><a href="https://phim.example/quoc-gia/my/">Mỹ</a>, </dd>
  <dt>Thể loại:</dt>
  <dd>
    <a href="https://phim.example/the-loai/hanh-dong/" title="Hành Động">Hành Động</a>, <a href="https://phim.example/the-loai/hai/">Hài</a>, </dd>
  <dt>Diễn viên:</dt>
  <dd><a href="https://phim.example/dien-vien/x/">X</a></dd>
</dl>`;

function watchPage(episodeNumbers) {
  const episodes = episodeNumbers.flatMap((number) => [
    `<a class="" href="https://phim.example/xem-phim/phim-a/tap-${number}-sv-0/">${number}</a>`,
    `<a class="" href="https://phim.example/xem-phim/phim-a/tap-${number}-sv-1/">${number}</a>`,
  ]);
  return `
<a data-id="full" data-link="https://player.example/player/?url=https://cdn.example/a/index.m3u8" data-type="embed" data-source="embed" class="streaming-server btn">VIP #3</a>
<a data-id="full" data-link="http://cdn.example/a/index.m3u8?x=1&amp;y=2" data-type="m3u8" data-source="main" class="streaming-server btn">VIP #1</a>
${episodes.join('\n')}`;
}

test('listPageUrl adds the page number after the first page', () => {
  assert.equal(listPageUrl('https://phim.example/danh-sach/phim-chieu-rap', 1), LIST_URL);
  assert.equal(listPageUrl(LIST_URL, 3), `${LIST_URL}page/3/`);
});

test('readMovieList returns only the movies of the main list, with absolute poster urls', () => {
  const list = readMovieList(LIST_PAGE, LIST_URL);

  assert.deepEqual(list.movies, [
    { pageUrl: 'https://phim.example/phim/phim-a/', poster: 'https://phim.example/wp-content/uploads/phim-a-thumb.webp' },
    { pageUrl: 'https://phim.example/phim/phim-b/', poster: '' },
  ]);
  assert.equal(list.lastPageNumber, 27);
});

test('readMovieList reports one page and no movies when the list is missing', () => {
  assert.deepEqual(readMovieList('<p>Không có phim</p>', LIST_URL), { movies: [], lastPageNumber: 1 });
});

test('readMovieDetails reads the title, year, genres and watch page', () => {
  assert.deepEqual(readMovieDetails(MOVIE_PAGE, 'https://phim.example/phim/phim-a/'), {
    title: 'Tom & Jerry: Chuyến Đi',
    year: 2026,
    genres: ['Hành Động', 'Hài'],
    watchPageUrl: 'https://phim.example/xem-phim/phim-a/tap-full-sv-0/',
  });
});

test('readMovieDetails leaves out what a movie page does not have', () => {
  assert.deepEqual(readMovieDetails('<h1><span class="title">Sắp chiếu</span></h1>', 'https://phim.example/phim/x/'), {
    title: 'Sắp chiếu',
    year: undefined,
    genres: [],
    watchPageUrl: '',
  });
});

test('readWatchPage picks the direct HLS link over the embedded player and tells a series from a movie', () => {
  assert.deepEqual(readWatchPage(watchPage(['full'])), {
    streamUrl: 'https://cdn.example/a/index.m3u8?x=1&y=2',
    isSeries: false,
  });
  assert.equal(readWatchPage(watchPage(['01', '02', '03'])).isSeries, true);
  assert.equal(readWatchPage(watchPage(['full', 'thuyet-minh'])).isSeries, false);
});

test('readWatchPage returns no stream when the page only has an embedded player', () => {
  const html = '<a data-link="https://player.example/?url=x.m3u8" data-type="embed" class="streaming-server btn">VIP</a>';

  assert.equal(readWatchPage(html).streamUrl, '');
});

test('addCrawledMovies appends new movies and keeps a movie the catalog already holds as it is', () => {
  const catalog = [
    { title: 'Tên đã sửa tay', url: 'https://cdn.example/a.m3u8', source: 'https://phim.example/phim/a/' },
    { title: 'Thêm tay', url: 'https://cdn.example/b.m3u8' },
  ];
  const crawledMovies = [
    { title: 'A', url: 'https://cdn.example/a-moi.m3u8', source: 'https://phim.example/phim/a/' },
    { title: 'B', url: 'https://cdn.example/b.m3u8', source: 'https://phim.example/phim/b/' },
    { title: 'C', url: 'https://cdn.example/c.m3u8', source: 'https://phim.example/phim/c/' },
    { title: 'C lặp', url: 'https://cdn.example/c.m3u8', source: 'https://phim.example/phim/c-2/' },
  ];

  assert.deepEqual(addCrawledMovies(catalog, crawledMovies), [...catalog, crawledMovies[2]]);
});
