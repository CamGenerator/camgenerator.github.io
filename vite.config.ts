import { defineConfig } from 'vitest/config';

// Configuration Vite (site) et Vitest (tests des calculs de src/core).
export default defineConfig({
  // Chemins relatifs : le site marche aussi depuis un sous-dossier (GitHub Pages).
  base: './',
  server: { port: 5173 },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
