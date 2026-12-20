'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = {
  siteTitle: 'Rạp Nhà',
  pageSize: 24,
  port: 8080,
  password: '',
};

function configFileFromArgs(argv) {
  const flagIndex = argv.indexOf('--config');
  if (flagIndex === -1) return path.join(__dirname, '..', 'config.json');
  const configFile = argv[flagIndex + 1];
  if (!configFile) throw new Error('--config needs a path to a config.json');
  return path.resolve(configFile);
}

/**
 * Loads config.json. The movie list and the built site are always resolved
 * against the folder that holds the config file.
 */
function loadConfig(argv = process.argv) {
  const configFile = configFileFromArgs(argv);
  const settings = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(configFile, 'utf8')) };
  if (!Number.isInteger(settings.pageSize) || settings.pageSize < 1) {
    throw new Error(`"pageSize" in ${configFile} must be a positive whole number`);
  }
  if (typeof settings.password !== 'string') {
    throw new Error(`"password" in ${configFile} must be text in quotes, like "0000"`);
  }

  const rootDir = path.dirname(configFile);
  return {
    ...settings,
    rootDir,
    catalogFile: path.join(rootDir, 'data', 'movies.json'),
    seriesFile: path.join(rootDir, 'data', 'series.json'),
    blacklistFile: path.join(rootDir, 'data', 'blacklist.json'),
    distDir: path.join(rootDir, 'dist'),
  };
}

module.exports = { loadConfig };
