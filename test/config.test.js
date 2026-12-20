'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadConfig } = require('../lib/config');

function loadConfigHolding(settings) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'film-config-'));
  const configFile = path.join(folder, 'config.json');
  fs.writeFileSync(configFile, JSON.stringify(settings));
  try {
    return loadConfig(['node', 'build-site.js', '--config', configFile]);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

test('a config without a password leaves the site open', () => {
  assert.equal(loadConfigHolding({}).password, '');
});

test('a password is kept as written, leading zeros included', () => {
  assert.equal(loadConfigHolding({ password: '0000' }).password, '0000');
});

test('a password that is not text stops with a message naming the field', () => {
  assert.throws(() => loadConfigHolding({ password: 1234 }), /"password" in .*config\.json must be text/);
});
