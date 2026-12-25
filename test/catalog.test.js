'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readCatalog, readSeriesCatalog } = require('../lib/catalog');
const { playerForExt } = require('../lib/players');

function writeCatalogFile(content) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'film-catalog-')));
  const catalogFile = path.join(dir, 'movies.json');
  fs.writeFileSync(catalogFile, typeof content === 'string' ? content : JSON.stringify(content));
  return catalogFile;
}

const VALID_MOVIE = { title: 'Phim A', url: 'https://example.com/a.mp4', ext: 'mp4', genres: ['Hài'] };

test('readCatalog returns the movies in file order with their four fields', () => {
  const second = { title: 'Phim B', url: 'https://example.com/b/index.m3u8', ext: 'm3u8', genres: ['Hành động', 'Hài'] };

  const movies = readCatalog(writeCatalogFile([VALID_MOVIE, second]));

  assert.deepEqual(movies, [VALID_MOVIE, second]);
});

test('readCatalog tidies ext and text, and drops fields outside the format', () => {
  const messy = { title: '  Phim A ', url: ' https://example.com/a ', ext: '.MP4', genres: [' Hài '], source: 'https://example.com/phim/a/' };

  const [movie] = readCatalog(writeCatalogFile([messy]));

  assert.deepEqual(movie, { title: 'Phim A', url: 'https://example.com/a', ext: 'mp4', genres: ['Hài'] });
});

test('readCatalog keeps the thumbnail and subtitle links of a movie that has them', () => {
  const withLinks = { ...VALID_MOVIE, thumbnail: ' https://example.com/a.jpg ', subtitle: ' https://example.com/a.srt ' };

  const [movie, plainMovie] = readCatalog(writeCatalogFile([withLinks, VALID_MOVIE]));

  assert.equal(movie.thumbnail, 'https://example.com/a.jpg');
  assert.equal(movie.subtitle, 'https://example.com/a.srt');
  assert.equal('thumbnail' in plainMovie, false);
  assert.equal('subtitle' in plainMovie, false);
});

test('readCatalog keeps the year, rating and description of a movie that has them', () => {
  const withDetails = { ...VALID_MOVIE, year: 2024, rating: 0, description: ' Một gia đình nhỏ. ' };

  const [movie, plainMovie] = readCatalog(writeCatalogFile([withDetails, VALID_MOVIE]));

  assert.deepEqual(movie, { ...VALID_MOVIE, year: 2024, rating: 0, description: 'Một gia đình nhỏ.' });
  assert.deepEqual(plainMovie, VALID_MOVIE);
});

test('readCatalog keeps the countries of a movie that has them', () => {
  const withCountries = { ...VALID_MOVIE, countries: [' Hàn Quốc ', 'Mỹ'] };

  const [movie, plainMovie, emptyList] = readCatalog(writeCatalogFile([withCountries, VALID_MOVIE, { ...VALID_MOVIE, countries: [] }]));

  assert.deepEqual(movie.countries, ['Hàn Quốc', 'Mỹ']);
  assert.equal('countries' in plainMovie, false);
  assert.equal('countries' in emptyList, false);
});

test('readCatalog keeps the language of a movie and its versions in other languages, spelled as the menu shows them', () => {
  const inTwoLanguages = {
    ...VALID_MOVIE,
    language: ' vietsub ',
    otherVersions: [{ language: 'thuyết minh', url: ' https://example.com/a-tm.mp4 ', subtitle: ' https://example.com/a.vtt ', note: 'x' }],
  };

  const [movie, plainMovie, emptyList] = readCatalog(writeCatalogFile([inTwoLanguages, VALID_MOVIE, { ...VALID_MOVIE, otherVersions: [] }]));

  assert.deepEqual(movie, {
    ...VALID_MOVIE,
    language: 'Vietsub',
    otherVersions: [{ language: 'Thuyết Minh', url: 'https://example.com/a-tm.mp4', subtitle: 'https://example.com/a.vtt' }],
  });
  assert.deepEqual(plainMovie, VALID_MOVIE);
  assert.deepEqual(emptyList, VALID_MOVIE);
});

test('readCatalog treats a movie without genres as having none', () => {
  const [movie] = readCatalog(writeCatalogFile([{ title: 'Phim A', url: 'https://example.com/a.mp4', ext: 'mp4' }]));

  assert.deepEqual(movie.genres, []);
});

test('readCatalog returns no movies when the file does not exist', () => {
  assert.deepEqual(readCatalog(path.join(os.tmpdir(), 'film-no-such-catalog.json')), []);
});

test('readCatalog names the movie and the problem when a movie does not fit the format', () => {
  const cases = [
    [{ ...VALID_MOVIE, title: '' }, /Movie #2 in .* needs a "title"/],
    [{ ...VALID_MOVIE, url: undefined }, /Movie #2 \("Phim A"\) in .* needs a "url"/],
    [{ ...VALID_MOVIE, ext: undefined }, /Movie #2 \("Phim A"\) in .* needs an "ext" \(one of: mp4, .*m3u8\)/],
    [{ ...VALID_MOVIE, ext: 'avi' }, /Movie #2 \("Phim A"\) in .* has ext "avi", which no player handles/],
    [{ ...VALID_MOVIE, ext: 'constructor' }, /has ext "constructor", which no player handles/],
    [{ ...VALID_MOVIE, genres: 'Hài' }, /Movie #2 \("Phim A"\) in .* needs "genres" as an array/],
    [{ ...VALID_MOVIE, genres: ['Hài', 3] }, /needs "genres" as an array/],
    [{ ...VALID_MOVIE, countries: 'Mỹ' }, /Movie #2 \("Phim A"\) in .* needs "countries" as an array/],
    [{ ...VALID_MOVIE, thumbnail: '' }, /Movie #2 \("Phim A"\) in .* has an empty "thumbnail"/],
    [{ ...VALID_MOVIE, thumbnail: 5 }, /has an empty "thumbnail"/],
    [{ ...VALID_MOVIE, subtitle: ' ' }, /Movie #2 \("Phim A"\) in .* has an empty "subtitle"/],
    [{ ...VALID_MOVIE, description: '' }, /Movie #2 \("Phim A"\) in .* has an empty "description"/],
    [{ ...VALID_MOVIE, year: '2024' }, /Movie #2 \("Phim A"\) in .* needs "year" as a whole number/],
    [{ ...VALID_MOVIE, year: 2024.5 }, /needs "year" as a whole number/],
    [{ ...VALID_MOVIE, rating: '9' }, /Movie #2 \("Phim A"\) in .* needs "rating" as a number from 0 to 10/],
    [{ ...VALID_MOVIE, rating: 11 }, /needs "rating" as a number from 0 to 10/],
    [{ ...VALID_MOVIE, language: 'Tiếng Pháp' }, /Movie #2 \("Phim A"\) in .* has an unknown "language" \(use one of: Vietsub, Thuyết Minh, /],
    [{ ...VALID_MOVIE, otherVersions: [{ language: 'Vietsub', url: 'u' }] }, /has "otherVersions", so it needs a "language" of its own/],
    [{ ...VALID_MOVIE, language: 'Vietsub', otherVersions: 'Thuyết Minh' }, /needs "otherVersions" as an array/],
    [{ ...VALID_MOVIE, language: 'Vietsub', otherVersions: ['u'] }, /has version #1 in "otherVersions", which must be an object/],
    [{ ...VALID_MOVIE, language: 'Vietsub', otherVersions: [{ url: 'u' }] }, /has version #1 in "otherVersions", which needs a "language"/],
    [{ ...VALID_MOVIE, language: 'Vietsub', otherVersions: [{ language: 'VIETSUB', url: 'u' }] }, /which is a second one in "Vietsub"/],
    [{ ...VALID_MOVIE, language: 'Vietsub', otherVersions: [{ language: 'Lồng Tiếng' }] }, /has version #1 in "otherVersions", which needs a "url"/],
    ['just a link', /Movie #2 in .* must be an object/],
  ];
  for (const [badMovie, expectedError] of cases) {
    assert.throws(() => readCatalog(writeCatalogFile([VALID_MOVIE, badMovie])), expectedError);
  }
});

test('readCatalog rejects a file that is not a JSON array', () => {
  assert.throws(() => readCatalog(writeCatalogFile('[{ "title": "Phim A", }]')), /movies\.json is not valid JSON/);
  assert.throws(() => readCatalog(writeCatalogFile({ movies: [] })), /must hold a JSON array of movies/);
});

const VALID_SERIES = {
  title: 'Bộ A',
  ext: 'm3u8',
  genres: ['Hài'],
  episodes: [{ name: '1', url: 'https://example.com/a/1.m3u8' }, { name: '2', url: 'https://example.com/a/2.m3u8' }],
};

test('readSeriesCatalog returns the series in file order with their episodes and drops fields outside the format', () => {
  const messy = {
    title: ' Bộ B ',
    ext: '.M3U8',
    countries: [' Trung Quốc '],
    year: 2026,
    rating: 9.9,
    description: ' Nhiều tập. ',
    thumbnail: ' https://example.com/b.jpg ',
    subtitle: 'https://example.com/b.vtt',
    source: 'https://example.com/phim/b/',
    episodes: [
      { name: ' 01 ', url: ' https://example.com/b/1.m3u8 ', subtitle: ' https://example.com/b/1.vtt ', note: 'x' },
      { url: 'https://example.com/b/2.m3u8' },
    ],
  };

  const series = readSeriesCatalog(writeCatalogFile([VALID_SERIES, messy]));

  assert.deepEqual(series, [VALID_SERIES, {
    title: 'Bộ B',
    ext: 'm3u8',
    genres: [],
    countries: ['Trung Quốc'],
    year: 2026,
    rating: 9.9,
    description: 'Nhiều tập.',
    thumbnail: 'https://example.com/b.jpg',
    episodes: [
      { name: '01', url: 'https://example.com/b/1.m3u8', subtitle: 'https://example.com/b/1.vtt' },
      { name: '2', url: 'https://example.com/b/2.m3u8' },
    ],
  }]);
});

test('readSeriesCatalog numbers the episodes of a version in another language by their position too', () => {
  const inTwoLanguages = {
    ...VALID_SERIES,
    language: 'Vietsub',
    otherVersions: [{ language: 'Lồng tiếng', episodes: [{ url: ' https://example.com/a/lt-1.m3u8 ' }] }],
  };

  const [series] = readSeriesCatalog(writeCatalogFile([inTwoLanguages]));

  assert.deepEqual(series.otherVersions, [{ language: 'Lồng Tiếng', episodes: [{ name: '1', url: 'https://example.com/a/lt-1.m3u8' }] }]);
});

test('readSeriesCatalog returns no series when the file does not exist', () => {
  assert.deepEqual(readSeriesCatalog(path.join(os.tmpdir(), 'film-no-such-series.json')), []);
});

test('readSeriesCatalog names the series and the problem when a series does not fit the format', () => {
  const [firstEpisode] = VALID_SERIES.episodes;
  const cases = [
    [{ ...VALID_SERIES, title: '' }, /Series #2 in .* needs a "title"/],
    [{ ...VALID_SERIES, ext: 'avi' }, /Series #2 \("Bộ A"\) in .* has ext "avi", which no player handles/],
    [{ ...VALID_SERIES, rating: 11 }, /needs "rating" as a number from 0 to 10/],
    [{ ...VALID_SERIES, episodes: undefined }, /Series #2 \("Bộ A"\) in .* needs "episodes" as an array/],
    [{ ...VALID_SERIES, episodes: [] }, /needs "episodes" as an array .* with at least one episode/],
    [{ ...VALID_SERIES, episodes: [firstEpisode, 'https://example.com/a/2.m3u8'] }, /has episode #2, which must be an object/],
    [{ ...VALID_SERIES, episodes: [firstEpisode, { name: '2' }] }, /Series #2 \("Bộ A"\) in .* has episode #2, which needs a "url"/],
    [{ ...VALID_SERIES, episodes: [{ ...firstEpisode, name: 1 }] }, /has episode #1, which needs "name" as text/],
    [{ ...VALID_SERIES, episodes: [{ ...firstEpisode, subtitle: '' }] }, /has episode #1, which has an empty "subtitle"/],
    [
      { ...VALID_SERIES, language: 'Vietsub', otherVersions: [{ language: 'Thuyết Minh', episodes: [{ name: '1' }] }] },
      /has version #1 in "otherVersions", which has episode #1, which needs a "url"/,
    ],
    ['just a link', /Series #2 in .* must be an object/],
  ];
  for (const [badSeries, expectedError] of cases) {
    assert.throws(() => readSeriesCatalog(writeCatalogFile([VALID_SERIES, badSeries])), expectedError);
  }
  assert.throws(() => readSeriesCatalog(writeCatalogFile({ series: [] })), /must hold a JSON array of series/);
});

test('playerForExt picks the HLS player for m3u8 and the native player for video files', () => {
  assert.equal(playerForExt('m3u8'), 'hls');
  assert.equal(playerForExt('.M3U8'), 'hls');
  for (const ext of ['mp4', 'm4v', 'webm', 'mkv', 'mov']) assert.equal(playerForExt(ext), 'native', ext);
  assert.equal(playerForExt('avi'), undefined);
  assert.equal(playerForExt('toString'), undefined);
});
