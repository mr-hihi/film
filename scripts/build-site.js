'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { loadConfig } = require('../lib/config');
const { readCatalog } = require('../lib/catalog');
const { renderSite } = require('../lib/site');

const SOURCE_DIR = path.join(__dirname, '..', 'src');
const SITE_ASSETS = ['style.css', 'nav.js', 'player.js', 'hls.light.min.js', 'robots.txt'];

const config = loadConfig();

let catalog;
try {
  catalog = readCatalog(config.catalogFile);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
const pages = renderSite(catalog, config);

// Start from an empty folder so pages of removed movies and genres do not linger.
fs.rmSync(config.distDir, { recursive: true, force: true });
for (const page of pages) {
  const pageFile = path.join(config.distDir, page.path);
  fs.mkdirSync(path.dirname(pageFile), { recursive: true });
  fs.writeFileSync(pageFile, page.html);
}
for (const asset of SITE_ASSETS) {
  fs.copyFileSync(path.join(SOURCE_DIR, asset), path.join(config.distDir, asset));
}

console.log(`Built ${pages.length} pages for ${catalog.length} movies into ${config.distDir}`);
