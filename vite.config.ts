import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin, type UserConfig } from 'vite';
import { resolveRuntimeMode } from './src/app/runtime-mode.ts';

const mobileBase = '/im/';
const nonNavigation = /^(?:@|(?:assets|src|node_modules|api|services|account|esm|dynamicdata|uploads?)(?:\/|$))/i;

function mobileNavigation(): Plugin {
  return {
    name: 'imw-dev-navigation',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const url = request.url ?? '';
        const [path = ''] = url.split('?', 1);
        if (request.method !== 'GET' && request.method !== 'HEAD') return next();

        const query = url.slice(path.length);
        if (path === '/im') {
          response.writeHead(308, { Location: `${mobileBase}${query}` });
          response.end();
          return;
        }

        if (!path.startsWith(mobileBase) || !request.headers.accept?.includes('text/html')) return next();
        const destination = request.headers['sec-fetch-dest'];
        if (destination && destination !== 'document' && destination !== 'iframe') return next();
        let relative: string;
        try {
          relative = decodeURIComponent(path.slice(mobileBase.length));
        } catch {
          return next();
        }
        if (!nonNavigation.test(relative) && !/[.\\]/.test(relative)) {
          request.url = `${mobileBase}index.html${query}`;
        }
        next();
      });
    },
  };
}

function clientManifest(mode: 'demo' | 'live', draftRecovery: boolean): Plugin {
  return {
    name: 'imw-client-manifest',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'imw-manifest.json',
        source: JSON.stringify({ schemaVersion: 1, mode, basePath: mobileBase, draftRecovery }, null, 2) + '\n',
      });
    },
  };
}

export default defineConfig(async ({ mode, command }): Promise<UserConfig> => {
  const runtime = resolveRuntimeMode(mode);
  const draftRecovery = runtime === 'live' && process.env.VITE_IMW_DRAFT_RECOVERY === 'true';
  const browserFixtures = process.env.IMW_BROWSER_FIXTURES === '1';
  if (browserFixtures && (command !== 'serve' || runtime !== 'demo')) {
    throw new Error('Browser fixtures require the demo dev server');
  }
  const fixturePlugin = browserFixtures
    ? (await import('./tests/browser/fixture-context-plugin.ts')).fixtureContextPlugin()
    : undefined;
  return {
    base: mobileBase,
    appType: 'mpa',
    build: { outDir: runtime === 'demo' ? 'dist-demo' : 'dist' },
    server: {
      host: '127.0.0.1',
      port: 5174,
      strictPort: true,
      watch: { ignored: ['**/.local/**', '**/dist/**', '**/dist-demo/**'] },
      ...(browserFixtures && { hmr: false }),
    },
    define: {
      __IMW_BROWSER_FIXTURES__: browserFixtures,
      __IMW_TRIAL_BUILD_ID__: JSON.stringify(''),
      __IMW_DRAFT_RECOVERY__: draftRecovery,
    },
    plugins: [react(), mobileNavigation(), clientManifest(runtime, draftRecovery), fixturePlugin],
  };
});
