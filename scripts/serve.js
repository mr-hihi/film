'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadConfig } = require('../lib/config');
const { createSiteServer } = require('../lib/server');

const config = loadConfig();
if (!fs.existsSync(path.join(config.distDir, 'index.html'))) {
  console.error(`No site in ${config.distDir} yet. Run "npm run build" first.`);
  process.exit(1);
}

const server = createSiteServer(config);
server.on('error', (error) => {
  console.error(`Server stopped with error: ${error.message}`);
  process.exit(1);
});
server.listen(config.port, () => {
  console.log(`Serving ${config.distDir}`);
  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const address of addresses) {
      if (address.family === 'IPv4' && !address.internal) {
        console.log(`Open on the TV: http://${address.address}:${config.port}/`);
      }
    }
  }
});
