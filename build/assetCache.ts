import { readFile, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { Plugin } from 'vite';

const TYPES: Record<string, string> = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
};

type Entry = { tag: string; body: Buffer; gzip?: Buffer };

/**
 * Serves the build's hashed `assets/` files from memory, compressed once, as immutable. The stock preview server reads
 * and gzips every file on every request with `no-cache`, so each page load re-sends about 4 MB of start-up code and
 * the single server process becomes the bottleneck when many windows open at once. A hashed name never changes
 * content, so a year of caching is safe; other files (index.html, pack.json) are left to the stock server.
 */
export function createAssetHandler(assetsDir: string, urlPrefix = '/assets/') {
  const root = resolve(assetsDir) + sep;
  const cache = new Map<string, Entry>();
  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || !req.url) return next();
    const pathname = req.url.split('?')[0] ?? '';
    if (!pathname.startsWith(urlPrefix)) return next();
    const name = pathname.slice(urlPrefix.length);
    const type = TYPES[extname(name).toLowerCase()];
    if (!type || name.includes('/') || name.includes('\\') || name.includes('%')) return next();
    const file = resolve(root, name);
    if (!file.startsWith(root)) return next();
    try {
      const info = await stat(file);
      if (!info.isFile()) return next();
      const tag = `"${info.size.toString(36)}-${Math.round(info.mtimeMs).toString(36)}"`;
      let entry = cache.get(file);
      if (entry?.tag !== tag) {
        entry = { tag, body: await readFile(file) };
        cache.set(file, entry);
      }
      const vary = res.getHeader('Vary');
      res.setHeader('Vary', vary ? `${String(vary)}, Accept-Encoding` : 'Accept-Encoding');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('ETag', tag);
      if (req.headers['if-none-match'] === tag) {
        res.statusCode = 304;
        res.end();
        return;
      }
      const gzip = /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
      const body = gzip ? (entry.gzip ??= gzipSync(entry.body)) : entry.body;
      res.statusCode = 200;
      res.setHeader('Content-Type', type);
      res.setHeader('Content-Length', body.length);
      if (gzip) res.setHeader('Content-Encoding', 'gzip');
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch {
      next();
    }
  };
}

/** Preview server only: the dev server serves source modules, which must not be cached. */
export function assetCachePlugin(): Plugin {
  return {
    name: 'bas-asset-cache',
    configurePreviewServer(server) {
      const outDir = resolve(server.config.root, server.config.build.outDir);
      server.middlewares.use(createAssetHandler(resolve(outDir, server.config.build.assetsDir), `${server.config.base}${server.config.build.assetsDir}/`));
    },
  };
}
