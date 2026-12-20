'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { pipeline } = require('node:stream');
const { resolveInside } = require('./safe-path');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
};

function statOrNull(filePath) {
  try {
    return fs.statSync(filePath);
  } catch (error) {
    return null;
  }
}

function sendStatus(response, status, headers = {}) {
  response.writeHead(status, headers);
  response.end();
}

function sendRequestedFile(request, response, distDir) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return sendStatus(response, 405, { Allow: 'GET, HEAD' });
  }

  const encodedPath = request.url.split('?')[0];
  let filePath = resolveInside(distDir, encodedPath);
  let stats = filePath && statOrNull(filePath);
  if (stats && stats.isDirectory() && encodedPath.endsWith('/')) {
    filePath = path.join(filePath, 'index.html');
    stats = statOrNull(filePath);
  }
  if (!stats || !stats.isFile()) return sendStatus(response, 404);

  const lastModified = stats.mtime.toUTCString();
  if (request.headers['if-modified-since'] === lastModified) return sendStatus(response, 304);

  response.writeHead(200, {
    'Content-Type': MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
    'Content-Length': stats.size,
    'Last-Modified': lastModified,
    // Revalidate every time, so a rebuilt page shows up on the TV without clearing its cache.
    'Cache-Control': 'no-cache',
  });
  if (request.method === 'HEAD' || stats.size === 0) return response.end();
  // A viewer who leaves aborts the request mid-file; pipeline closes the file either way.
  pipeline(fs.createReadStream(filePath), response, () => {});
}

/** Serves the built site (the pages and their scripts); movies stream from their own hosts. */
function createSiteServer({ distDir }) {
  return http.createServer((request, response) => {
    try {
      sendRequestedFile(request, response, distDir);
    } catch (error) {
      console.error(`Request ${request.method} ${request.url} failed with error: ${error.stack}`);
      if (!response.headersSent) sendStatus(response, 500);
      else response.destroy();
    }
  });
}

module.exports = { createSiteServer };
