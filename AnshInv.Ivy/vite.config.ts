import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  root: path.resolve(__dirname),
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsInlineLimit: 4096,
    lib: {
      entry: path.resolve(__dirname, 'addonEntry.ts'),
      formats: ['es'],
      fileName: () => 'ansh-customisations.js',
    },
    rollupOptions: {
      output: {
        entryFileNames: 'ansh-customisations.js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
  resolve: {
    alias: {
      // Exact aliases so react/jsx-runtime maps cleanly without matching react prefix first.
      'react/jsx-runtime': path.resolve(__dirname, 'runtime-shims/react-jsx-runtime.ts'),
      'react/jsx-dev-runtime': path.resolve(__dirname, 'runtime-shims/react-jsx-runtime.ts'),
      'lucide-react': path.resolve(__dirname, 'runtime-shims/lucide-react.ts'),
      react: path.resolve(__dirname, 'runtime-shims/react.ts'),
    },
  },
});

