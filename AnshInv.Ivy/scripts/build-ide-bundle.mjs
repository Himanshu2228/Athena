import path from 'path';
import { fileURLToPath } from 'url';
import { build } from 'vite';
import react from '@vitejs/plugin-react';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const reactPnpmDir = path.resolve(
  root,
  '../Athena.IDE/node_modules/.pnpm/react-dom@19.2.6_react@19.2.6/node_modules'
);
const outDir = path.resolve(
  root,
  '../Athena.IDE/src/vs/workbench/contrib/athenaCustomisations/browser/media'
);

await build({
  configFile: false,
  plugins: [react()],
  root,
  base: './',
  build: {
    outDir,
    emptyOutDir: false,
    assetsInlineLimit: 4096,
    lib: {
      entry: path.join(root, 'ide-host.tsx'),
      formats: ['es'],
      fileName: () => 'ivy-host.js',
    },
    rollupOptions: {
      output: {
        entryFileNames: 'ivy-host.js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (normalized.includes('/ascii-main/src/pieces/')) {
            return 'ascii-rest-pieces';
          }
          if (normalized.includes('/ascii-magic-art-main/pieces/')) {
            return 'ascii-magic-pieces';
          }
        },
      },
    },
  },
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  resolve: {
    alias: {
      'react/jsx-runtime': path.join(reactPnpmDir, 'react/jsx-runtime.js'),
      'react/jsx-dev-runtime': path.join(reactPnpmDir, 'react/jsx-dev-runtime.js'),
      'react-dom/client': path.join(reactPnpmDir, 'react-dom/client.js'),
      'react-dom': path.join(reactPnpmDir, 'react-dom/index.js'),
      react: path.join(reactPnpmDir, 'react/index.js'),
      'lucide-react': path.join(root, 'node_modules/lucide-react'),
    },
  },
});

console.log('Vite built ivy-host.js into', outDir);
