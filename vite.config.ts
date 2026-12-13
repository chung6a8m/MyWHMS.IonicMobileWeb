import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { resolveRuntimeMode } from './src/app/runtime-mode.ts';

function clientManifest(mode: 'demo' | 'live'): Plugin {
  return {
    name: 'imw-client-manifest',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'imw-manifest.json',
        source: JSON.stringify({ schemaVersion: 1, mode, basePath: '/im/' }, null, 2) + '\n',
      });
    },
  };
}

export default defineConfig(async ({ mode, command }) => {
  const runtime = resolveRuntimeMode(mode);
  const browserFixtures = process.env.IMW_BROWSER_FIXTURES === '1';
  if (browserFixtures && (command !== 'serve' || runtime !== 'demo')) {
    throw new Error('Browser fixtures require the demo dev server');
  }
  const fixturePlugin = browserFixtures
    ? (await import('./tests/browser/fixture-context-plugin.ts')).fixtureContextPlugin()
    : undefined;
  return {
    base: '/im/',
    build: { outDir: runtime === 'demo' ? 'dist-demo' : 'dist' },
    server: { host: '127.0.0.1', port: 5174, strictPort: true, ...(browserFixtures && { hmr: false }) },
    define: { __IMW_BROWSER_FIXTURES__: browserFixtures },
    plugins: [react(), clientManifest(runtime), fixturePlugin],
  };
});
