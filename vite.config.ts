import { alphaTab } from '@coderline/alphatab-vite';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// https://vite.dev/config/
export default defineConfig({
  assetsInclude: ['**/*.wasm'],
  plugins: [react(), tailwindcss(), alphaTab({ assetOutputDir: false })],
  build: {
    chunkSizeWarningLimit: 1800,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'three-vendor',
              priority: 20,
              test: /[\\/]node_modules[\\/](three|@react-three|troika|three-stdlib)[\\/]/,
            },
            {
              name: 'react-vendor',
              priority: 20,
              test: /[\\/]node_modules[\\/](react|react-dom|zustand|lucide-react|idb-keyval)[\\/]/,
            },
            {
              name: 'export-studio',
              priority: 10,
              test: /[\\/](node_modules[\\/]mp4-muxer|src[\\/](core|components)[\\/]export)[\\/]/,
            },
          ],
        },
      },
    },
  },
});
