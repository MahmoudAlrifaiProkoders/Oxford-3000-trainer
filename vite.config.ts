import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Supports both local dev ('./') and GitHub Pages subpaths (e.g. BASE_PATH="/repo-name/").
const base = process.env.BASE_PATH || './';

export default defineConfig({
  plugins: [react()],
  base,
});
