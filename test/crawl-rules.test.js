'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isSeriesToCrawl, isMovieToCrawl } = require('../lib/crawl-rules');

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

test('isSeriesToCrawl leaves out a horror series, in any letter case', () => {
  assert.equal(isSeriesToCrawl({ countries: ['Mỹ'], genres: ['Bí ẩn', 'Kinh Dị'], year: 2024 }), false);
  assert.equal(isSeriesToCrawl({ countries: ['Mỹ'], genres: ['kinh dị'] }), false);
  assert.equal(isSeriesToCrawl({ countries: ['Mỹ'], genres: ['Bí ẩn'], year: 2024 }), true);
});

test('isMovieToCrawl leaves out the Russian, Indian and Southeast Asian movies only, in any letter case', () => {
  for (const country of ['Nga', 'Ấn Độ', 'Thái Lan', 'thái lan', 'Indonesia', 'Malaysia', 'Philippines', 'Campuchia', 'Cambodia', 'Lào', 'Myanmar']) {
    assert.equal(isMovieToCrawl({ countries: [country] }), false, country);
  }
  for (const country of ['Âu Mỹ', 'Việt Nam', 'Singapore', 'Hàn Quốc', 'Quốc Gia Khác']) {
    assert.equal(isMovieToCrawl({ countries: [country] }), true, country);
  }
  assert.equal(isMovieToCrawl({ countries: undefined }), true);
});

test('isMovieToCrawl leaves out a movie from before 2000 and takes one whose year is unknown', () => {
  assert.equal(isMovieToCrawl({ countries: ['Âu Mỹ'], year: 1999 }), false);
  assert.equal(isMovieToCrawl({ countries: undefined, year: 1999 }), false);
  assert.equal(isMovieToCrawl({ countries: ['Âu Mỹ'], year: 2000 }), true);
  assert.equal(isMovieToCrawl({ countries: ['Âu Mỹ'], year: undefined }), true);
  assert.equal(isMovieToCrawl({ countries: ['Thái Lan'], year: 2024 }), false);
});

test('isMovieToCrawl keeps a movie made together with an English-speaking country', () => {
  assert.equal(isMovieToCrawl({ countries: ['Ấn Độ', 'Âu Mỹ'] }), true);
  assert.equal(isMovieToCrawl({ countries: ['Ấn Độ', 'Anh', 'Đức'] }), true);
  assert.equal(isMovieToCrawl({ countries: ['Singapore', 'Thái Lan'] }), false);
});

test('isMovieToCrawl leaves out a horror movie of any country, in any letter case', () => {
  assert.equal(isMovieToCrawl({ countries: ['Âu Mỹ'], genres: ['Bí ẩn', 'Kinh Dị'] }), false);
  assert.equal(isMovieToCrawl({ countries: undefined, genres: ['kinh dị'] }), false);
  assert.equal(isMovieToCrawl({ countries: ['Âu Mỹ'], genres: ['Hành Động', 'Bí ẩn'] }), true);
  assert.equal(isMovieToCrawl({ countries: ['Âu Mỹ'], genres: [] }), true);
});

test('a horror title that is also science, adventure, science fiction or action is crawled', () => {
  for (const genre of ['Khoa Học', 'Phiêu Lưu', 'Viễn Tưởng', 'Hành Động', 'hành động']) {
    assert.equal(isMovieToCrawl({ countries: ['Âu Mỹ'], genres: ['Kinh Dị', genre] }), true, genre);
    assert.equal(isSeriesToCrawl({ countries: ['Mỹ'], genres: ['Kinh Dị', genre], year: 2024 }), true, genre);
  }
  assert.equal(isMovieToCrawl({ countries: ['Thái Lan'], genres: ['Kinh Dị', 'Hành Động'] }), false);
});

test('isSeriesToCrawl leaves out a series made with a Southeast Asian country but Việt Nam and Singapore', () => {
  assert.equal(isSeriesToCrawl({ countries: ['Thái Lan', 'Trung Quốc'], year: 2026 }), false);
  assert.equal(isSeriesToCrawl({ countries: ['Hồng Kông', 'Malaysia'], year: 2026 }), false);
  assert.equal(isSeriesToCrawl({ countries: ['Singapore', 'Trung Quốc'], year: 2026 }), true);
  assert.equal(isSeriesToCrawl({ countries: ['Hàn Quốc', 'Việt Nam'], year: 2026 }), true);
  assert.equal(isSeriesToCrawl({ countries: ['Mỹ', 'Thái Lan'], year: 2026 }), true);
});
