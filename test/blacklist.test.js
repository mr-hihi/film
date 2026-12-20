'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readBlacklist, isBlacklisted } = require('../lib/blacklist');

function writeBlacklistFile(content) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'film-blacklist-')));
  const blacklistFile = path.join(dir, 'blacklist.json');
  fs.writeFileSync(blacklistFile, typeof content === 'string' ? content : JSON.stringify(content));
  return blacklistFile;
}

const MOVIE = {
  title: 'Phim Ấy (2024)',
  url: 'https://cdn.example/phim-ay/index.m3u8',
  source: 'https://phim.example/phim/phim-ay/',
};

test('readBlacklist returns the entries trimmed, in file order', () => {
  const blacklistFile = writeBlacklistFile([' Phim Ấy ', 'https://phim.example/phim/b/']);

  assert.deepEqual(readBlacklist(blacklistFile), ['Phim Ấy', 'https://phim.example/phim/b/']);
});

test('readBlacklist returns no entries when the file does not exist', () => {
  assert.deepEqual(readBlacklist(path.join(os.tmpdir(), 'film-no-such-folder', 'blacklist.json')), []);
});

test('readBlacklist rejects a file that is not valid JSON', () => {
  assert.throws(() => readBlacklist(writeBlacklistFile('[')), /is not valid JSON/);
});

test('readBlacklist rejects a file that is not an array', () => {
  assert.throws(() => readBlacklist(writeBlacklistFile({ title: 'Phim Ấy' })), /must hold a JSON array/);
});

test('readBlacklist names the first entry that is not a text', () => {
  assert.throws(() => readBlacklist(writeBlacklistFile(['Phim Ấy', { title: 'Phim B' }])), /Entry #2 /);
  assert.throws(() => readBlacklist(writeBlacklistFile(['  '])), /Entry #1 /);
});

test('isBlacklisted matches a movie by its page link or its stream link', () => {
  assert.equal(isBlacklisted([MOVIE.source], MOVIE), true);
  assert.equal(isBlacklisted([MOVIE.url], MOVIE), true);
  assert.equal(isBlacklisted(['https://phim.example/phim/phim-khac/'], MOVIE), false);
});

test('isBlacklisted matches a link written with or without its last slash', () => {
  assert.equal(isBlacklisted(['https://phim.example/phim/phim-ay'], MOVIE), true);
});

test('isBlacklisted matches a title in any letter case, with or without the year', () => {
  assert.equal(isBlacklisted(['phim ấy (2024)'], MOVIE), true);
  assert.equal(isBlacklisted(['PHIM ẤY'], MOVIE), true);
  assert.equal(isBlacklisted(['Phim Ấy (2023)'], MOVIE), false);
  assert.equal(isBlacklisted(['Phim'], MOVIE), false);
});

test('isBlacklisted matches a title typed with combining accents', () => {
  assert.equal(isBlacklisted(['Phim Ấy'.normalize('NFD')], MOVIE), true);
});

test('isBlacklisted checks only the fields it is given', () => {
  const blacklist = ['Phim Ấy', MOVIE.url];

  assert.equal(isBlacklisted(blacklist, { source: MOVIE.source }), false);
  assert.equal(isBlacklisted(blacklist, { title: MOVIE.title }), true);
  assert.equal(isBlacklisted(blacklist, { url: MOVIE.url }), true);
});

test('isBlacklisted matches nothing when the blacklist is empty', () => {
  assert.equal(isBlacklisted([], MOVIE), false);
});
