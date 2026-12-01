import { createServer, preview } from 'vite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ownerPlugin } from './ownership.mjs';

const safeInline = value => JSON.stringify(value).replaceAll('<', '\\u003c');

export async function startDonor(c) {
  const plugin = {
    name: 'actlift-donor-host',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        try {
          const url = new URL(req.url, 'http://localhost');
          if (url.pathname !== '/__actlift/') return next();
          const variant = c.variants.find(v => v.name === url.searchParams.get('case')) || c.variants[0];
          const script = '/'+c.entry.split('/').map(encodeURIComponent).join('/');
          const html = '<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>' +
            '<script>window.__ACTLIFT_PROPS__=' + safeInline(variant.props) + ';window.__ACTLIFT_EVENTS__=[];</script>' +
            '<script type="module" src="' + script + '"></script></body></html>';
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.end(await server.transformIndexHtml('/index.html', html));
        } catch (err) { next(err); }
      });
    }
  };
  const cacheDir = await mkdtemp(path.join(tmpdir(),'actlift-vite-'));
  let server;
  const close = async () => {
    try { if (server) await server.close(); }
    finally { await rm(cacheDir,{recursive:true,force:true,maxRetries:3,retryDelay:150}); }
  };
  try {
    server = await createServer({
    root: c.sourceRoot, cacheDir, configFile: false, envFile: false, logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, hmr: false, fs:{allow:[c.sourceRoot,cacheDir]} },
    plugins: [plugin, ownerPlugin(c.sourceRoot)],
    optimizeDeps: { entries: [c.entry] },
    });
    await server.listen();
  } catch (err) { await close(); throw err; }
  return { url: server.resolvedUrls.local[0] + '__actlift/', close };
}

export async function serveBuiltCapsule(root) {
  const server = await preview({ root, configFile: false, envFile: false, logLevel: 'error',
    preview: { host: '127.0.0.1', port: 0 } });
  return { url: server.resolvedUrls.local[0], close: () => server.close() };
}
