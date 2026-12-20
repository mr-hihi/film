'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { createSiteServer } = require('../lib/server');

async function startSite() {
  const rootDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'film-server-')));
  const distDir = path.join(rootDir, 'dist');
  fs.mkdirSync(path.join(distDir, 'g', 'hai'), { recursive: true });
  fs.writeFileSync(path.join(distDir, 'index.html'), '<h1>home</h1>');
  fs.writeFileSync(path.join(distDir, 'g', 'hai', 'index.html'), '<h1>hai</h1>');
  fs.writeFileSync(path.join(distDir, 'player.js'), 'var player;');
  fs.writeFileSync(path.join(distDir, 'empty.css'), '');
  fs.writeFileSync(path.join(rootDir, 'secret.txt'), 'secret');

  const server = createSiteServer({ distDir });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, port: server.address().port };
}

function request(port, requestPath, { method = 'GET', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const outgoing = http.request({ host: '127.0.0.1', port, path: requestPath, method, headers }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks).toString() });
      });
    });
    outgoing.on('error', reject);
    outgoing.end();
  });
}

test('the site server', async (t) => {
  const { server, port } = await startSite();
  t.after(() => server.close());

  await t.test('serves the home page at / and a folder index at a trailing slash', async () => {
    const home = await request(port, '/');
    const genre = await request(port, '/g/hai/');

    assert.equal(home.status, 200);
    assert.equal(home.headers['content-type'], 'text/html; charset=utf-8');
    assert.equal(home.body, '<h1>home</h1>');
    assert.equal(genre.body, '<h1>hai</h1>');
  });

  await t.test('serves a script with its content type and length', async () => {
    const response = await request(port, '/player.js');

    assert.equal(response.status, 200);
    assert.equal(response.headers['content-type'], 'application/javascript; charset=utf-8');
    assert.equal(response.headers['content-length'], '11');
    assert.equal(response.body, 'var player;');
  });

  await t.test('ignores the query string when locating a page', async () => {
    const response = await request(port, '/index.html?from=tv');

    assert.equal(response.status, 200);
  });

  await t.test('answers a HEAD request with headers and no body', async () => {
    const response = await request(port, '/index.html', { method: 'HEAD' });

    assert.equal(response.status, 200);
    assert.equal(response.headers['content-length'], '13');
    assert.equal(response.body, '');
  });

  await t.test('serves an empty file as an empty 200', async () => {
    const response = await request(port, '/empty.css');

    assert.equal(response.status, 200);
    assert.equal(response.body, '');
  });

  await t.test('answers 304 when the browser already holds the current copy', async () => {
    const first = await request(port, '/index.html');
    const second = await request(port, '/index.html', { headers: { 'If-Modified-Since': first.headers['last-modified'] } });

    assert.equal(first.headers['cache-control'], 'no-cache');
    assert.equal(second.status, 304);
    assert.equal(second.body, '');
  });

  await t.test('does not serve files outside the site folder', async () => {
    const escapes = [
      '/../secret.txt',
      '/g/../../secret.txt',
      '/..%2Fsecret.txt',
      '/%2e%2e/secret.txt',
      '/g/%2e%2e%2f%2e%2e%2fsecret.txt',
      '/%00',
      '/%E0%A4%A',
    ];
    for (const requestPath of escapes) {
      const response = await request(port, requestPath);
      assert.equal(response.status, 404, requestPath);
      assert.equal(response.body.includes('secret'), false, requestPath);
    }
  });

  await t.test('answers 404 for a missing file and for a folder without a trailing slash', async () => {
    assert.equal((await request(port, '/missing.html')).status, 404);
    assert.equal((await request(port, '/g/hai')).status, 404);
  });

  await t.test('rejects methods other than GET and HEAD', async () => {
    const response = await request(port, '/index.html', { method: 'POST' });

    assert.equal(response.status, 405);
  });
});
