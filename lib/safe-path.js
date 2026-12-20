'use strict';

const path = require('node:path');

/**
 * Maps a URL-encoded relative path onto a file under rootDir.
 * Returns null when the path cannot be decoded or would leave rootDir.
 */
function resolveInside(rootDir, encodedPath) {
  let relativePath;
  try {
    relativePath = decodeURIComponent(encodedPath);
  } catch (error) {
    return null;
  }
  if (relativePath.includes('\0')) return null;

  const filePath = path.join(rootDir, relativePath);
  const isInsideRoot = filePath === rootDir || filePath.startsWith(rootDir + path.sep);
  return isInsideRoot ? filePath : null;
}

module.exports = { resolveInside };
