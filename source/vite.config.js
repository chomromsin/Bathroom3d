import { defineConfig } from 'vite';

// One classic script instead of modules: the built page then also runs straight
// from a folder (file://), where browsers refuse to load modules.
const classic = {
  name: 'classic-script', apply: 'build',
  transformIndexHtml: { order: 'post', handler: (html) => html.replace(/<script type="module" crossorigin src=/g, '<script defer src=').replace(/<link rel="stylesheet" crossorigin/g, '<link rel="stylesheet"') },
};

export default defineConfig({
  base: './',
  define: { __BUILD__: JSON.stringify(new Date().toISOString().slice(0, 16)) },
  plugins: [classic],
  build: {
    outDir: '../site', emptyOutDir: true, target: ['es2021', 'safari15.4'], chunkSizeWarningLimit: 2500, assetsInlineLimit: 0, modulePreload: false,
    cssCodeSplit: false,
    license: { fileName: 'licenses.md' },   // the notice three.js (MIT) asks for; the one of the fonts is public/licenses-fonts.txt
    rolldownOptions: { output: { format: 'iife', codeSplitting: false }, transform: { define: { 'import.meta': '{}' } } },
  },
  server: { host: '127.0.0.1' },
  preview: { host: '127.0.0.1' },
});
