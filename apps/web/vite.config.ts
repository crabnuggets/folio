import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** Writes dist/sw.js from service-worker.js with the app shell's files and a version that
 * changes when any of them does. The home-screen icons are left out: only the system uses them. */
function serviceWorker(): Plugin {
  return {
    name: 'folio-service-worker', apply: 'build', enforce: 'post',
    generateBundle(_options, bundle) {
      const hash = createHash('sha256');
      const shell: string[] = [];
      for (const name of Object.keys(bundle).sort()) {
        const file = bundle[name]!;
        hash.update(name).update(file.type === 'asset' ? file.source : file.code);
        // Every browser that runs a service worker reads woff2, so the woff copies stay on the network.
        if (!name.endsWith('.woff')) shell.push(`/${name}`);
      }
      for (const entry of readdirSync('public', { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1)) {
        if (!entry.isFile()) continue;
        hash.update(entry.name).update(readFileSync(`public/${entry.name}`));
        shell.push(`/${entry.name}`);
      }
      const source = readFileSync('service-worker.js', 'utf8');
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: source
        .replace("'__SHELL__'", JSON.stringify(shell))
        .replace('__VERSION__', hash.update(source).update(shell.join()).digest('hex').slice(0, 16)) });
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  server: { proxy: { '/api/v1': process.env.FOLIO_API_PROXY_TARGET ?? 'http://localhost:8080', '/auth/config': process.env.FOLIO_API_PROXY_TARGET ?? 'http://localhost:8080' } },
  test: { environment: 'jsdom', include: ['tests/**/*.test.{ts,tsx}'], restoreMocks: true },
});
