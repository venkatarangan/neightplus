import { defineConfig } from 'vite';
export default defineConfig({
  server: { host: 'localhost', port: 1420, strictPort: true },
  build: { target: ['safari18', 'chrome105'] },
});
