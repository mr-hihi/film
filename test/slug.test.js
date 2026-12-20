'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { slugify } = require('../lib/slug');

test('slugify turns a Vietnamese name into a lowercase ASCII slug', () => {
  assert.equal(slugify('Hành Động'), 'hanh-dong');
  assert.equal(slugify('Đường Đua'), 'duong-dua');
  assert.equal(slugify('Khoa học - Viễn tưởng'), 'khoa-hoc-vien-tuong');
});

test('slugify gives the same slug for composed and decomposed Unicode', () => {
  assert.equal(slugify('Tình cảm'.normalize('NFD')), slugify('Tình cảm'.normalize('NFC')));
});

test('slugify drops punctuation at both ends and returns an empty slug for symbols only', () => {
  assert.equal(slugify('  (Phim) Mới!  '), 'phim-moi');
  assert.equal(slugify('???'), '');
});
