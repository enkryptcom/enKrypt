import '@/assets/tailwind.css';
import { createApp } from 'vue';
import App from './App.vue';
import router from './router';
import * as filters from './utils/filters';
import Vue3Lottie from 'vue3-lottie';
import { createPinia } from 'pinia';
//TEMP CHANGE - TAB Test
import openAction from '@/libs/utils/open-action';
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
// The wallet runs in a full tab. The background normally makes the toolbar
// icon open that tab directly (openActionOnClick), but if the toolbar popup
// still shows (background not restarted yet, popup state reset), hand off to
// the tab from here. `tabs.getCurrent()` is undefined inside a popup.

Browser.tabs.getCurrent().then(tab => {
  if (tab) {
    mount();
    return;
  }
  openAction().finally(() => window.close());
});
//remove upon test end
