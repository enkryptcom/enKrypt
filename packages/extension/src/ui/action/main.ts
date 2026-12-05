import '@/assets/tailwind.css';
import { createApp } from 'vue';
import App from './App.vue';
import router from './router';
import * as filters from './utils/filters';
import Vue3Lottie from 'vue3-lottie';
import { createPinia } from 'pinia';
//TEMP CHANGE - TAB Test
import openAction, { getViewMode, isSidePanel } from '@/libs/utils/open-action';
import Browser from 'webextension-polyfill';
//remove upon test end

global.WeakMap = WeakMap;

if (import.meta.env.DEV) {
  globalThis.__ENKRYPT_DEBUG_LOG_CONF__ = import.meta.env.VITE_DEBUG_LOG;
}
//TEMP CHANGE - TAB Test
//remove mount upon test end
const mount = () => {
  const app = createApp(App);
  const pinia = createPinia();

  app.use(router).use(Vue3Lottie, { name: 'vue3lottie' }).use(pinia);

  app.config.globalProperties.$filters = filters;
  app.mount('#app');
};

//TEMP CHANGE - TAB Test
// The wallet runs in the browser's side panel, in the toolbar popup when the
// user picked popup mode, or in a full tab (tab mode, or no side panel); the
// mode is picked in the header's view menu. If the popup shows in another
// mode (background not restarted yet, popup state reset), hand off to the
// tab from here.
// `tabs.getCurrent()` is undefined inside a popup and inside the side panel,
// so the side panel is recognised by its `?context=` flag.

// The app fills the viewport (h-screen); a popup sizes to its document, so
// give it the classic popup size.
const POPUP_SIZE = { width: '360px', height: '600px' };

Promise.all([Browser.tabs.getCurrent(), getViewMode()]).then(([tab, mode]) => {
  if (tab || isSidePanel()) {
    mount();
    return;
  }
  if (mode === 'popup') {
    Object.assign(document.documentElement.style, POPUP_SIZE);
    mount();
    return;
  }
  openAction().finally(() => window.close());
});
//remove upon test end
