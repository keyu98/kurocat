import path from 'node:path';
import { defineConfig } from 'vite';

const EMPTY_TEXTURE = '\0pet-edition:empty-texture';
const EMPTY_PROJECTION = '\0pet-edition:empty-projection';
const SKIN_ID = '\0pet-edition:skin-id:';

export default defineConfig(({ mode }) => ({
  clearScreen: false,
  plugins: ['facai', 'tudou', 'duo', 'hachiware'].includes(mode) ? [{
    name: 'pet-edition-exclude-assets',
    enforce: 'pre',
    resolveId(source) {
      if (source.startsWith('./assets/dafeiyu/') ||
          (['facai', 'hachiware'].includes(mode) && source === './assets/tudou/reference.png')) {
        return EMPTY_TEXTURE;
      }
      if (mode === 'hachiware' && source === './assets/tudou/reference-projection.json') {
        return EMPTY_PROJECTION;
      }
      const unusedSkin = /^\.\/assets\/(tudou|orange-white-longhair|tudou-facai)\/skin\.json$/.exec(source);
      if (mode === 'hachiware' && unusedSkin) return SKIN_ID + unusedSkin[1];
      if (mode === 'tudou' && source === './assets/orange-white-longhair/skin.json') {
        return SKIN_ID + 'orange-white-longhair';
      }
      return null;
    },
    load(id) {
      if (id === EMPTY_TEXTURE) return 'export default "";';
      if (id === EMPTY_PROJECTION) return 'export default {};';
      if (id.startsWith(SKIN_ID)) return `export default { id: ${JSON.stringify(id.slice(SKIN_ID.length))} };`;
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
        ...(mode === 'duo' || mode === 'hachiware' ? {
          screenshot: path.resolve(__dirname, 'screenshot.html'),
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
