'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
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

/** A watch page with one block of episode links per server; names tells what an episode is called when that is not its number. */
function watchPage(blocks) {
  const blockHtml = blocks.map(([heading, episodeNumbers, names = {}], server) => `
<div class="control-box clear">
  <div class="server-episode-block">
    <i class="fa fa-film"></i> ${heading}:
  </div>
  <div class="list-episode">
    ${episodeNumbers.map((number) => `<a class="" href="https://phim.example/xem-phim/phim-a/tap-${number}-sv-${server}/">\n ${names[number] || number}\n</a>`).join('\n')}
  </div>
</div>`);
  return `
<a data-id="full" data-link="https://player.example/player/?url=https://cdn.example/a/index.m3u8" data-type="embed" data-source="embed" class="streaming-server btn">VIP #3</a>
<a data-id="full" data-link="http://cdn.example/a/index.m3u8?x=1&amp;y=2" data-type="m3u8" data-source="main" class="streaming-server btn">VIP #1</a>
${blockHtml.join('\n')}
<div class="details"><a href="https://phim.example/phim/phim-a/">Phim A</a></div>`;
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
      languages: ['Vietsub'],
    },
    { pageUrl: 'https://phim.example/phim/phim-b/', poster: '', latestEpisodeNumber: undefined, languages: ['Vietsub'] },
    { pageUrl: 'https://phim.example/phim/phim-c/', poster: '', latestEpisodeNumber: 24, languages: ['Vietsub', 'Thuyết Minh'] },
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

function listedEpisode(number, server = 0) {
  return { name: number, watchPageUrl: `https://phim.example/xem-phim/phim-a/tap-${number}-sv-${server}/` };
}

test('readWatchPage picks the direct HLS link over the embedded player and tells a series from a movie', () => {
  assert.deepEqual(readWatchPage(watchPage([['Vietsub', ['full']]])), {
    streamUrl: 'https://cdn.example/a/index.m3u8?x=1&y=2',
    isSeries: false,
    versions: [{ language: 'Vietsub', episodes: [listedEpisode('full')] }],
  });
  assert.equal(readWatchPage(watchPage([['Vietsub', ['01', '02', '03']]])).isSeries, true);
  assert.equal(readWatchPage(watchPage([['Vietsub', ['01']], ['Thuyết Minh', ['01', '02']]])).isSeries, true);
});

test('readWatchPage lists the episodes of each language, whatever the number of its server', () => {
  const html = watchPage([['Vietsub', ['01', '02']], ['Lồng Tiếng', ['01']]]);

  assert.deepEqual(readWatchPage(html).versions, [
    { language: 'Vietsub', episodes: [listedEpisode('01'), listedEpisode('02')] },
    { language: 'Lồng Tiếng', episodes: [listedEpisode('01', 1)] },
  ]);
  assert.deepEqual(readWatchPage(html.replaceAll('-sv-1/', '-sv-2/').replaceAll('-sv-0/', '-sv-1/')).versions, [
    { language: 'Vietsub', episodes: [listedEpisode('01', 1), listedEpisode('02', 1)] },
    { language: 'Lồng Tiếng', episodes: [listedEpisode('01', 2)] },
  ]);
});

test('readWatchPage makes one version of the blocks in one language, an episode both have taken from the first', () => {
  const html = watchPage([['Vietsub', ['01', '02']], ['Thuyết Minh VIEON', ['01']], ['Thuyết Minh TV360', ['01', '02']]]);

  assert.deepEqual(readWatchPage(html).versions[1], {
    language: 'Thuyết Minh',
    episodes: [listedEpisode('01', 1), listedEpisode('02', 2)],
  });
  assert.equal(readWatchPage(html).versions.length, 2);
});

test('readWatchPage reads a movie whose one block names each dub as an episode', () => {
  const html = watchPage([['Vietsub + Thuyết Minh', ['full', 'thuyet-minh'], { full: 'Full', 'thuyet-minh': 'Thuyết Minh' }]]);

  assert.deepEqual(readWatchPage(html).versions, [
    { language: 'Vietsub', episodes: [{ ...listedEpisode('full'), name: 'Full' }] },
    { language: 'Thuyết Minh', episodes: [{ ...listedEpisode('thuyet-minh'), name: 'Thuyết Minh' }] },
  ]);
  assert.equal(readWatchPage(html).isSeries, false);
});

test('readWatchPage puts the "Full" source of a movie before its other one', () => {
  const watched = readWatchPage(watchPage([['Vietsub', ['01', 'full']], ['Lồng Tiếng', ['full']]]));

  assert.equal(watched.isSeries, false);
  assert.deepEqual(
    watched.versions.map((version) => version.episodes),
    [[listedEpisode('full'), listedEpisode('01')], [listedEpisode('full', 1)]],
  );
});

test('readWatchPage takes a page of numbered episodes for a series even when it lists a "Full" one too', () => {
  const watched = readWatchPage(watchPage([['Vietsub', ['01', '02', 'full']]]));

  assert.equal(watched.isSeries, true);
  assert.deepEqual(watched.versions[0].episodes, ['01', '02', 'full'].map((number) => listedEpisode(number)));
});

test('readWatchPage counts a block in no known language only when the page has no other', () => {
  assert.deepEqual(readWatchPage(watchPage([['Raw', ['full']]])).versions, [{ language: undefined, episodes: [listedEpisode('full')] }]);
  assert.deepEqual(
    readWatchPage(watchPage([['Raw', ['full']], ['Vietsub', ['full']]])).versions,
    [{ language: 'Vietsub', episodes: [listedEpisode('full', 1)] }],
  );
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

test('addCrawledMovies knows a title by its page after the site has moved to another domain', () => {
  const catalog = [{ title: 'Bộ A', source: 'https://phim.example/phim/bo-a/', episodes: [{ name: '1', url: 'u1' }] }];
  const fromNewDomain = [{ title: 'Bộ A', source: 'https://phim-moi.example/phim/bo-a/', episodes: [{ name: '1', url: 'u1' }] }];

  assert.deepEqual(addCrawledMovies(catalog, fromNewDomain), catalog);
  assert.equal(isSameMoviePage(catalog[0].source, fromNewDomain[0].source), true);
  assert.equal(isSameMoviePage(catalog[0].source, 'https://phim.example/phim/bo-a-2/'), false);
  assert.equal(isSameMoviePage(undefined, undefined), false);
});

const SERIES_A = {
  title: 'Bộ A',
  language: 'Vietsub',
  episodes: [{ name: '01', url: 'v1' }, { name: '02', url: 'v2' }],
  otherVersions: [{ language: 'Thuyết Minh', episodes: [{ name: '01', url: 't1' }] }],
};
const MOVIE_A = { title: 'Phim A', language: 'Vietsub', url: 'v', otherVersions: [{ language: 'Lồng Tiếng', url: 'l' }] };

test('hasEveryListedVersion compares the languages and episodes held with those the list label names', () => {
  const holdsAll = (title, latestEpisodeNumber, languages) => hasEveryListedVersion(title, { latestEpisodeNumber, languages });

  assert.equal(holdsAll(SERIES_A, 2, ['Vietsub']), true);
  assert.equal(holdsAll(SERIES_A, 3, ['Vietsub']), false);
  assert.equal(holdsAll(SERIES_A, undefined, ['Vietsub']), false);
  assert.equal(holdsAll(SERIES_A, 2, ['Vietsub', 'Thuyết Minh']), false);
  assert.equal(holdsAll(SERIES_A, 1, ['Vietsub', 'Thuyết Minh']), true);
  assert.equal(holdsAll(SERIES_A, 2, []), true);

  assert.equal(holdsAll(MOVIE_A, undefined, ['Vietsub', 'Lồng Tiếng']), true);
  assert.equal(holdsAll(MOVIE_A, undefined, ['Vietsub', 'Thuyết Minh']), false);
  assert.equal(holdsAll({ title: 'Chưa rõ', url: 'u' }, undefined, ['Vietsub']), false);
});

test('nameFirstVersion gives a title without a language that of the first listed version', () => {
  const listedVersions = [{ language: 'Lồng Tiếng', episodes: [] }, { language: 'Vietsub', episodes: [] }];
  const unnamed = { title: 'Phim A', url: 'u' };

  assert.deepEqual(Object.entries(nameFirstVersion(unnamed, listedVersions)), [['title', 'Phim A'], ['language', 'Lồng Tiếng'], ['url', 'u']]);
  assert.equal(nameFirstVersion(MOVIE_A, listedVersions), MOVIE_A);
  assert.equal(nameFirstVersion(unnamed, []), unnamed);
  assert.equal(nameFirstVersion(unnamed, [{ language: undefined, episodes: [] }]), unnamed);
});

test('findMissingVersions returns the languages a title lacks and the episodes each held one lacks', () => {
  const listed = (language, server, numbers) => ({ language, episodes: numbers.map((number) => listedEpisode(number, server)) });

  assert.deepEqual(
    findMissingVersions(SERIES_A, [
      listed('Vietsub', 0, ['01', '02']), listed('Thuyết Minh', 1, ['01', '02']), listed('Lồng Tiếng', 2, ['01']),
    ]),
    [listed('Thuyết Minh', 1, ['02']), listed('Lồng Tiếng', 2, ['01'])],
  );
  assert.deepEqual(
    findMissingVersions(MOVIE_A, [listed('Vietsub', 0, ['full']), listed('Thuyết Minh', 1, ['full'])]),
    [listed('Thuyết Minh', 1, ['full'])],
  );
});

test('addCrawledVersions adds the new episodes and languages after what a series has, which stays as it is', () => {
  const grown = addCrawledVersions(SERIES_A, [
    { language: 'Vietsub', episodes: [{ name: '01', url: 'v1-mới' }, { name: 'Tên khác', url: 'v2' }, { name: '03', url: 'v3' }] },
    { language: 'Thuyết Minh', episodes: [{ name: '02', url: 't2' }] },
    { language: 'Lồng Tiếng', episodes: [{ name: '01', url: 'l1' }] },
  ]);

  assert.deepEqual(grown, {
    ...SERIES_A,
    episodes: [...SERIES_A.episodes, { name: '03', url: 'v3' }],
    otherVersions: [
      { language: 'Thuyết Minh', episodes: [{ name: '01', url: 't1' }, { name: '02', url: 't2' }] },
      { language: 'Lồng Tiếng', episodes: [{ name: '01', url: 'l1' }] },
    ],
  });
});

test('addCrawledVersions gives a movie its new languages and returns the same title when there is nothing new', () => {
  const voiced = { language: 'Thuyết Minh', url: 't' };

  assert.deepEqual(addCrawledVersions(MOVIE_A, [voiced]).otherVersions, [...MOVIE_A.otherVersions, voiced]);
  assert.equal(addCrawledVersions(MOVIE_A, [{ language: 'Vietsub', url: 'v-mới' }, { language: 'Lồng Tiếng', url: 'l-mới' }]), MOVIE_A);
  assert.equal(addCrawledVersions(SERIES_A, [{ language: 'Thuyết Minh', episodes: [{ name: '01', url: 't1' }] }]), SERIES_A);
  assert.equal(addCrawledVersions(SERIES_A, []), SERIES_A);
});

test('lacksDetails is true while a movie misses its language, year, rating or description', () => {
  const complete = { title: 'A', language: 'Vietsub', year: 2024, countries: ['Mỹ'], rating: 0, description: 'Nội dung' };

  assert.equal(lacksDetails(complete), false);
  assert.equal(lacksDetails({ ...complete, rating: undefined }), true);
  assert.equal(lacksDetails({ ...complete, language: undefined }), true);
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
