import { defineConfig } from 'vite';
import { buildCatalogue } from './tools/beatmap-catalogue.mjs';

export default defineConfig(({ mode }) => ({
  base: mode === 'capacitor' ? './' : mode === 'ghpages' ? '/rhythm-game-001/' : '/',
  define: { __CATALOGUE__: JSON.stringify(buildCatalogue()) },
}));
