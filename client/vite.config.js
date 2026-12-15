import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rolldownOptions: {
      output: {
        // Split vendor libraries and locale dictionaries into cacheable chunks
        // so the main application bundle stays below Vite's 500 kB threshold.
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /[\\/]node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/,
            },
            {
              name: 'vendor-data',
              test: /[\\/]node_modules[\\/](@tanstack|zod|react-hook-form|@hookform)[\\/]/,
            },
            {
              name: 'i18n-dictionaries',
              test: /[\\/]src[\\/]i18n[\\/]dictionaries[\\/]/,
            },
          ],
        },
      },
    },
  },
});
