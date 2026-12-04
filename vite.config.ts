import path from 'node:path';
import { defineConfig } from 'vite';

const EMPTY_TEXTURE = '\0pet-edition:empty-texture';
const FACAI_ID_ONLY = '\0tudou:facai-id';

export default defineConfig(({ mode }) => ({
  clearScreen: false,
  plugins: ['facai', 'tudou', 'duo'].includes(mode) ? [{
    name: 'pet-edition-exclude-assets',
    enforce: 'pre',
    resolveId(source) {
      if (source.startsWith('./assets/dafeiyu/') || (mode === 'facai' && source === './assets/tudou/reference.png')) {
        return EMPTY_TEXTURE;
      }
      if (mode === 'tudou' && source === './assets/orange-white-longhair/skin.json') {
        return FACAI_ID_ONLY;
      }
      return null;
    },
    load(id) {
      if (id === EMPTY_TEXTURE) return 'export default "";';
      if (id === FACAI_ID_ONLY) return 'export default { id: "orange-white-longhair" };';
      return null;
    },
  }] : [],
  build: {
    // Ensure compatibility with macOS 10.15 Catalina WKWebView (Safari 13-15) and Win7 WebView2 109
    target: ['safari13', 'chrome90'],
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
        menu: path.resolve(__dirname, 'menu.html'),
        obs: path.resolve(__dirname, 'obs.html'),
        ...(mode === 'duo' ? {
          wand: path.resolve(__dirname, 'wand.html'),
          fishing: path.resolve(__dirname, 'fishing.html'),
          fishingJournal: path.resolve(__dirname, 'fishing-journal.html'),
        } : {}),
      },
    },
  },
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
}));
