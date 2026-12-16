/// <reference types="vitest/config" />
import { resolve } from 'node:path';
import { defineConfig, type Plugin, type ViteDevServer, type PreviewServer } from 'vite';
import react from '@vitejs/plugin-react';
import { handleApiRequest } from './src/api/handler.ts';
import { relayDir, relayPlugin } from './server/relay.ts';
import { cspPlugin } from './build/csp.ts';
import { startupPreloadPlugin } from './build/startupPreload.ts';
import { assetCachePlugin } from './build/assetCache.ts';
import { createDeviceService } from './scripts/lib/device.ts';

function deviceStorage(): Plugin {
  // FR-329: a data folder inside a folder the server exposes could be downloaded over HTTP, so those are refused.
  const mount = (server: ViteDevServer | PreviewServer, servedRoots: string[]) => {
    const service = createDeviceService(process.env.BAS_DEVICE_DIR ?? relayDir(server.config.root), process.env.BAS_DEVICE_TEST_MODE === '1', {
      servedRoots, fixed: Boolean(process.env.BAS_DEVICE_DIR),
    });
    server.middlewares.use(service.handle);
    server.httpServer?.once('close', service.close);
  };
  return {
    name: 'bas-device-storage',
    configureServer: (server) => mount(server, [server.config.root]),
    configurePreviewServer: (server) => mount(server, [resolve(server.config.root, server.config.build.outDir)]),
  };
}

function localApi(): Plugin {
  const middleware = (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, next: () => void) => {
    if (!req.url || !req.url.startsWith('/api/')) return next();
    const url = new URL(req.url, 'http://127.0.0.1');
    const result = handleApiRequest(url.pathname, url.searchParams, req.headers['accept-language']);
    res.statusCode = result.status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Language', result.lang);
    res.end(JSON.stringify(result.body));
  };
  return {
    name: 'bas-local-api',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

type ModuleGraph = { getModuleInfo(id: string): { importedIds: readonly string[] } | null };

/**
 * The app's start-up modules (static imports of src/bootstrap.tsx) in one chunk instead of ~40 small ones.
 * Modules that src/main.tsx or src/state/settings.ts also need stay out: those run before device storage is ready or
 * before bootstrap, and a chunk runs all its modules when it loads. Modules only lazy screens use stay out too,
 * because screens read the pack when they run.
 */
function appStartChunk() {
  let start: Set<string> | null = null;
  const closure = (graph: ModuleGraph, root: string | undefined) => {
    const seen = new Set<string>();
    const stack = root ? [root] : [];
    while (stack.length) {
      const id = stack.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      stack.push(...(graph.getModuleInfo(id)?.importedIds ?? []));
    }
    return seen;
  };
  return (id: string, ctx: ModuleGraph) => {
    if (!start) {
      const root = resolve(import.meta.dirname, 'src').replace(/\\/g, '/');
      const boot = closure(ctx, `${root}/bootstrap.tsx`);
      const before = new Set([...closure(ctx, `${root}/main.tsx`), ...closure(ctx, `${root}/state/settings.ts`)]);
      start = new Set([...boot].filter((m) => !before.has(m)));
    }
    return start.has(id) ? 'app-start' : null;
  };
}

export default defineConfig({
  plugins: [react(), localApi(), relayPlugin(), deviceStorage(), cspPlugin(), startupPreloadPlugin(), assetCachePlugin()],
  server: { host: '127.0.0.1', port: 5173 },
  build: {
    rolldownOptions: {
      output: {
        // The UI framework is needed by every screen; one chunk instead of ~40 small ones keeps start-up to a few requests.
        codeSplitting: {
          groups: [
            { name: 'ui-vendor', priority: 2, test: /node_modules[\\/](@fluentui|@griffel|tabster|keyborg|@floating-ui|@swc[\\/]helpers|@emotion|react|react-dom|scheduler|use-sync-external-store)[\\/]/ },
            { name: appStartChunk(), debugName: 'app-start', priority: 1, includeDependenciesRecursively: false },
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
  },
});
