'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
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
} = require('../lib/motchill');

const LIST_URL = 'https://phim.example/danh-sach/phim-chieu-rap/';

const LIST_PAGE = `
<ul class="menu"><li><a href="https://phim.example/phim/trong-menu/">Menu</a></li></ul>
<div class="list-films film-new">
  <ul>
    <li class="item">
      <span class="label">Tập 6 Vietsub</span>
      <a href="https://phim.example/phim/phim-a/" title="Phim A">
        <img class="img-film lazy" data-original="/wp-content/uploads/phim-a-thumb.webp" alt="Phim A" />
      </a>
      <div class="name"><span><a href="https://phim.example/phim/phim-a/">Phim A 2026</a></span></div>
    </li>
    <li class="item">
      <span class="label">Full Vietsub</span>
      <a href="https://phim.example/phim/phim-b/" title="Phim B"><i class="icon-play"></i></a>
    </li>
    <li class="item">
      <span class="label">Hoàn Tất (24/24) Vietsub + Thuyết Minh</span>
      <a href="https://phim.example/phim/phim-c/" title="Phim C"><i class="icon-play"></i></a>
    </li>
  </ul>
</div>
<ul> <li><a aria-current="page" class="page-numbers current">1</a></li>
<li><a class="page-numbers" href="https://phim.example/danh-sach/phim-chieu-rap/page/2/">2</a></li>
<li><a class="page-numbers" href="https://phim.example/danh-sach/phim-chieu-rap/page/27/">27</a></li></ul>
<ul class="list-film"><li><a href="https://phim.example/phim/o-cot-ben/">Cột bên</a></li></ul>`;

function movieSchemaBlock(schema) {
  return `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...schema })}</script>`;
}

const MOVIE_PAGE = `
<script type="application/ld+json">{ "@type": "Movie", broken</script>
${movieSchemaBlock({ '@type': 'BreadcrumbList', description: 'Không phải phim' })}
${movieSchemaBlock({
    '@type': 'Movie',
    description: '<p>Chú chó &#039;GOHAN&#039;\n phiêu dạt.</p>',
    aggregateRating: { '@type': 'AggregateRating', ratingValue: 8.9985367281241, bestRating: '10', ratingCount: 3417 },
  })}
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
    `<a class="" href="https://phim.example/xem-phim/phim-a/tap-${number}-sv-0/">\n  ${number}\n</a>`,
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
    {
      pageUrl: 'https://phim.example/phim/phim-a/',
      poster: 'https://phim.example/wp-content/uploads/phim-a-thumb.webp',
      latestEpisodeNumber: 6,
    },
    { pageUrl: 'https://phim.example/phim/phim-b/', poster: '', latestEpisodeNumber: undefined },
    { pageUrl: 'https://phim.example/phim/phim-c/', poster: '', latestEpisodeNumber: 24 },
  ]);
  assert.equal(list.lastPageNumber, 27);
});

test('readMovieList reports one page and no movies when the list is missing', () => {
  assert.deepEqual(readMovieList('<p>Không có phim</p>', LIST_URL), { movies: [], lastPageNumber: 1 });
});

test('readMovieDetails reads the title, year, genres, rating, description and watch page', () => {
  assert.deepEqual(readMovieDetails(MOVIE_PAGE, 'https://phim.example/phim/phim-a/'), {
    title: 'Tom & Jerry: Chuyến Đi',
    year: 2026,
    countries: ['Mỹ'],
    genres: ['Hành Động', 'Hài'],
    rating: 9,
    description: "Chú chó 'GOHAN' phiêu dạt.",
    watchPageUrl: 'https://phim.example/xem-phim/phim-a/tap-full-sv-0/',
  });
});

test('readMovieDetails rounds the rating to one decimal and gives none to a movie without votes', () => {
  const ratingOf = (aggregateRating) => readMovieDetails(movieSchemaBlock({ '@type': 'Movie', aggregateRating }), LIST_URL).rating;

  assert.equal(ratingOf({ ratingValue: 8.4499, ratingCount: 12 }), 8.4);
  assert.equal(ratingOf({ ratingValue: '9.75', ratingCount: '3' }), 9.8);
  assert.equal(ratingOf({ ratingValue: 0, ratingCount: 0 }), undefined);
  assert.equal(ratingOf({ ratingValue: 55, ratingCount: 4 }), undefined);
  assert.equal(ratingOf(undefined), undefined);
});

test('readMovieDetails leaves out what a movie page does not have', () => {
  assert.deepEqual(readMovieDetails('<h1><span class="title">Sắp chiếu</span></h1>', 'https://phim.example/phim/x/'), {
    title: 'Sắp chiếu',
    year: undefined,
    countries: undefined,
    genres: [],
    rating: undefined,
    description: undefined,
    watchPageUrl: '',
  });
});

function listedEpisode(number) {
  return { name: number, watchPageUrl: `https://phim.example/xem-phim/phim-a/tap-${number}-sv-0/` };
}

test('readWatchPage picks the direct HLS link over the embedded player and tells a series from a movie', () => {
  assert.deepEqual(readWatchPage(watchPage(['full'])), {
    streamUrl: 'https://cdn.example/a/index.m3u8?x=1&y=2',
    isSeries: false,
    episodes: [listedEpisode('full')],
  });
  assert.equal(readWatchPage(watchPage(['01', '02', '03'])).isSeries, true);
  assert.equal(readWatchPage(watchPage(['full', 'thuyet-minh'])).isSeries, false);
});

test('readWatchPage lists the episodes of the first server once each, in page order', () => {
  assert.deepEqual(readWatchPage(watchPage(['01', '02', '03'])).episodes, ['01', '02', '03'].map(listedEpisode));
});

test('readWatchPage skips a server with an empty link and one that serves motchill pages only', () => {
  const emptyMain = '<a data-id="1" data-link="" data-type="m3u8" data-source="main" class="streaming-server btn">VIP #1</a>';
  const motchillOnly = '<a data-id="1" data-link="https://vs.example/b/master.m3u8" data-type="m3u8" data-source="vs" class="streaming-server btn">VIP #2</a>';
  const other = '<a data-id="1" data-link="https://cdn.example/c/index.m3u8" data-type="m3u8" data-source="other" class="streaming-server btn">VIP #3</a>';

  assert.equal(readWatchPage(`${emptyMain}\n${motchillOnly}`).streamUrl, '');
  assert.equal(readWatchPage(`${emptyMain}\n${motchillOnly}\n${other}`).streamUrl, 'https://cdn.example/c/index.m3u8');
});

test('readMovieDetails reads the rating and description of a series page too', () => {
  const seriesPage = movieSchemaBlock({
    '@type': 'TVSeries',
    description: 'Nhiều tập.',
    aggregateRating: { ratingValue: 9.9, ratingCount: 10999 },
  });

  const details = readMovieDetails(seriesPage, LIST_URL);

  assert.equal(details.rating, 9.9);
  assert.equal(details.description, 'Nhiều tập.');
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

test('addCrawledMovies appends new series, which have no url of their own', () => {
  const catalog = [{ title: 'Bộ A', source: 'https://phim.example/phim/bo-a/', episodes: [{ name: '1', url: 'u1' }] }];
  const crawledSeries = [
    { title: 'Bộ A mới', source: 'https://phim.example/phim/bo-a/', episodes: [{ name: '1', url: 'u1' }] },
    { title: 'Bộ B', source: 'https://phim.example/phim/bo-b/', episodes: [{ name: '1', url: 'u2' }] },
    { title: 'Bộ C', source: 'https://phim.example/phim/bo-c/', episodes: [{ name: '1', url: 'u3' }] },
  ];

  assert.deepEqual(addCrawledMovies(catalog, crawledSeries), [...catalog, crawledSeries[1], crawledSeries[2]]);
});

test('isSeriesToCrawl takes the English-speaking, Korean, Chinese-speaking and Japanese series only', () => {
  for (const country of ['Âu Mỹ', 'Mỹ', 'Anh', 'Canada', 'Úc', 'Hàn Quốc', 'Trung Quốc', 'Hồng Kông', 'Đài Loan', 'Nhật Bản']) {
    assert.equal(isSeriesToCrawl({ countries: [country], year: 2024 }), true, country);
  }
  for (const country of ['Thái Lan', 'Việt Nam', 'Pháp', 'Ấn Độ', 'Quốc Gia Khác']) {
    assert.equal(isSeriesToCrawl({ countries: [country], year: 2024 }), false, country);
  }
});

test('isSeriesToCrawl needs one such country among those of a series, in any letter case', () => {
  assert.equal(isSeriesToCrawl({ countries: ['Pháp', 'Mỹ'] }), true);
  assert.equal(isSeriesToCrawl({ countries: ['hàn quốc'] }), true);
  assert.equal(isSeriesToCrawl({ countries: ['Pháp', 'Thái Lan'] }), false);
  assert.equal(isSeriesToCrawl({ countries: [] }), false);
  assert.equal(isSeriesToCrawl({ countries: undefined }), false);
});

test('isSeriesToCrawl leaves out a series from before 2000 and takes one whose year is unknown', () => {
  assert.equal(isSeriesToCrawl({ countries: ['Mỹ'], year: 1999 }), false);
  assert.equal(isSeriesToCrawl({ countries: ['Mỹ'], year: 2000 }), true);
  assert.equal(isSeriesToCrawl({ countries: ['Mỹ'], year: undefined }), true);
  assert.equal(isSeriesToCrawl({ countries: ['Thái Lan'], year: undefined }), false);
});

test('hasEveryReleasedEpisode compares the episodes held with the number the list page shows', () => {
  const series = { title: 'Bộ A', episodes: [{ name: '01', url: 'u1' }, { name: '02', url: 'u2' }] };

  assert.equal(hasEveryReleasedEpisode(series, 2), true);
  assert.equal(hasEveryReleasedEpisode(series, 3), false);
  assert.equal(hasEveryReleasedEpisode(series, undefined), false);
});

test('findNewEpisodes returns the listed episodes whose name the series does not hold', () => {
  const series = { title: 'Bộ A', episodes: [{ name: '01', url: 'u1' }, { name: '03', url: 'u3' }] };

  assert.deepEqual(findNewEpisodes(series, ['01', '02', '03', '04'].map(listedEpisode)), [listedEpisode('02'), listedEpisode('04')]);
});

test('addNewEpisodes adds the episodes a series lacks after the ones it has and keeps those as they are', () => {
  const series = { title: 'Bộ A', source: 's', episodes: [{ name: '1', url: 'sửa tay' }, { name: '2', url: 'u2' }] };
  const crawledEpisodes = [
    { name: '1', url: 'u1-mới' },
    { name: 'Tên khác', url: 'u2' },
    { name: '3', url: 'u3', subtitle: 'p3' },
  ];

  assert.deepEqual(addNewEpisodes(series, crawledEpisodes), { ...series, episodes: [...series.episodes, crawledEpisodes[2]] });
  assert.equal(addNewEpisodes(series, crawledEpisodes.slice(0, 2)), series);
});

test('lacksDetails is true while a movie misses its year, rating or description', () => {
  const complete = { title: 'A', year: 2024, countries: ['Mỹ'], rating: 0, description: 'Nội dung' };

  assert.equal(lacksDetails(complete), false);
  assert.equal(lacksDetails({ ...complete, rating: undefined }), true);
  assert.equal(lacksDetails({ title: 'A' }), true);
});

test('fillMissingDetails fills only the fields a movie lacks and keeps the ones it has', () => {
  const movie = { title: 'Tên đã sửa tay', url: 'https://cdn.example/a.m3u8', rating: 7, source: 'https://phim.example/phim/a/' };
  const details = { title: 'A', year: 2024, countries: ['Mỹ', 'Anh'], genres: ['Hài'], rating: 9.5, description: 'Nội dung', watchPageUrl: '' };

  assert.deepEqual(fillMissingDetails(movie, details), { ...movie, year: 2024, countries: ['Mỹ', 'Anh'], description: 'Nội dung' });
});

test('fillMissingDetails takes the year out of a title the crawler wrote as "Name (year)"', () => {
  const details = { title: 'Phim A', year: 2024, genres: [], rating: undefined, description: undefined, watchPageUrl: '' };

  assert.deepEqual(fillMissingDetails({ title: 'Phim A (2024)', url: 'u' }, details), { title: 'Phim A', url: 'u', year: 2024 });
  assert.equal(fillMissingDetails({ title: 'Phim A (2023)', url: 'u', year: 2023 }, details).title, 'Phim A (2023)');
  assert.equal(fillMissingDetails({ title: 'Phim A: bản dài (2024)', url: 'u' }, details).title, 'Phim A: bản dài (2024)');
});

test('fillMissingDetails returns the same movie when its page adds nothing', () => {
  const movie = { title: 'Phim A', url: 'u', year: 2024 };
  const details = { title: 'Phim A', year: 2020, genres: [], rating: undefined, description: undefined, watchPageUrl: '' };

  assert.equal(fillMissingDetails(movie, details), movie);
});
