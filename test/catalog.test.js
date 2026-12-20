'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readCatalog } = require('../lib/catalog');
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
  const messy = { title: '  Phim A ', url: ' https://example.com/a ', ext: '.MP4', genres: [' Hài '], year: 2020 };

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
    [{ ...VALID_MOVIE, thumbnail: '' }, /Movie #2 \("Phim A"\) in .* has an empty "thumbnail"/],
    [{ ...VALID_MOVIE, thumbnail: 5 }, /has an empty "thumbnail"/],
    [{ ...VALID_MOVIE, subtitle: ' ' }, /Movie #2 \("Phim A"\) in .* has an empty "subtitle"/],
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

test('playerForExt picks the HLS player for m3u8 and the native player for video files', () => {
  assert.equal(playerForExt('m3u8'), 'hls');
  assert.equal(playerForExt('.M3U8'), 'hls');
  for (const ext of ['mp4', 'm4v', 'webm', 'mkv', 'mov']) assert.equal(playerForExt(ext), 'native', ext);
  assert.equal(playerForExt('avi'), undefined);
  assert.equal(playerForExt('toString'), undefined);
});
