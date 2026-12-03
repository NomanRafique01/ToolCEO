const path = require('path');
const { exec } = require('child_process');
const express = require('express');
const { createApiRouter, apiErrorHandler } = require('./routes');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', createApiRouter());
  app.use('/api', (req, res) => {
    res.status(404).json({ code: 'NOT_FOUND', error: 'Unknown API route.' });
  });
  app.use(apiErrorHandler);
  app.use('/shared', express.static(path.join(__dirname, '..', 'shared'), { etag: false, maxAge: 0 }));
  app.use(express.static(path.join(__dirname, '..', 'public'), { etag: false, maxAge: 0, index: 'index.html' }));
  return app;
}

function listen(app, port) {
  return new Promise((resolve, reject) => {
    const server = app.listen(port);
    server.once('listening', () => {
      const address = server.address();
      const actualPort = address && typeof address === 'object' ? address.port : port;
      resolve({ server, port: actualPort });
    });
    server.once('error', reject);
  });
}

async function start(preferredPort = 3000) {
  const app = createApp();
  const explicitPort = process.env.PORT ? Number(process.env.PORT) : null;
  if (explicitPort) {
    const { server, port } = await listen(app, explicitPort);
    const url = `http://localhost:${port}`;
    console.log(`Slice Cutter running at ${url}`);
    return { server, url, port };
  }
  if (preferredPort === 0) {
    const { server, port } = await listen(app, 0);
    const url = `http://localhost:${port}`;
    console.log(`Slice Cutter running at ${url}`);
    return { server, url, port };
  }

  let lastError = null;
  for (let port = preferredPort; port < preferredPort + 20; port += 1) {
    try {
      const listening = await listen(app, port);
      const url = `http://localhost:${listening.port}`;
      if (listening.port !== preferredPort) {
        console.log(`Port ${preferredPort} is already in use.`);
      }
      console.log(`Slice Cutter running at ${url}`);
      return { server: listening.server, url, port: listening.port };
    } catch (err) {
      lastError = err;
      if (!err || err.code !== 'EADDRINUSE') throw err;
    }
  }
  throw lastError || new Error(`No free port found from ${preferredPort} to ${preferredPort + 19}.`);
}

function openBrowser(url) {
  const command = process.platform === 'win32'
    ? `cmd /c start "" "${url}"`
    : process.platform === 'darwin'
      ? `open "${url}"`
      : `xdg-open "${url}"`;
  exec(command, (err) => {
    if (err) console.error(`Could not open the browser. Go to ${url}`);
  });
}

if (require.main === module) {
  start(Number(process.env.PORT) || 3000).then(({ url }) => {
    openBrowser(url);
  }).catch((err) => {
    console.error(err && err.code === 'EADDRINUSE'
      ? 'No free local port was available for Slice Cutter.'
      : err);
    process.exit(1);
  });
}

module.exports = { createApp, start };
