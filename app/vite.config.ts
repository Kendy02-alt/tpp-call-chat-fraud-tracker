import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages serves the site from /<repo-name>/
export default defineConfig({
  base: '/tpp-call-chat-fraud-tracker/',
  plugins: [react()],
});
