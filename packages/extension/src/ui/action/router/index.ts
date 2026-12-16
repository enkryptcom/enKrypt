import { createRouter, createWebHashHistory } from 'vue-router';
import NetworkActivity from '@action/modules/network-activity/ViewNetworkActivity.vue';
import NetworkAssets from '@action/modules/network-assets/ViewNetworkAssets.vue';
import NetworkDApps from '@action/modules/network-dapps/ViewNetworkDapps.vue';
import NetworkNFTs from '@action/modules/network-nfts/ViewNetworkNfts.vue';
import LockScreen from '@action/views/lock-screen/index.vue';
import Intro from '@action/views/intro/index.vue';
import Swap from '@action/views/swap/index.vue';
import SwapBestOffer from '@action/views/swap/views/swap-best-offer/index.vue';
import VerifyTransaction from '@action/modules/send/ViewVerifyTransaction.vue';
import SendTransaction from '@action/modules/send/ViewSendTransaction.vue';

const routes = {
  intro: {
    path: '/',
    components: {
      view: Intro,
    },
    name: 'intro-screen',
  },
  locked: {
    path: '/locked',
    components: {
      view: LockScreen,
    },
    name: 'lock-screen',
  },
  activity: {
    path: '/activity/:id?',
    components: {
      view: NetworkActivity,
    },
    name: 'activity',
  },
  assets: {
    path: '/assets/:id?',
    components: {
      view: NetworkAssets,
    },
    name: 'assets',
  },
  dapps: {
    path: '/dapps/:id?',
    components: {
      view: NetworkDApps,
    },
    name: 'dapps',
  },
  nfts: {
    path: '/nfts/:id?',
    components: {
      view: NetworkNFTs,
    },
    name: 'nfts',
  },
  send: {
    path: '/send/:id/:isToken/:tokenData?',
    components: {
      view: SendTransaction,
    },
    name: 'send-transaction',
  },
  verify: {
    path: '/verify-transaction/:id?',
    components: {
      view: VerifyTransaction,
    },
    name: 'verify-transaction',
  },
  swap: {
    path: '/swap/:id?',
    components: {
      view: Swap,
    },
    name: 'swap',
  },
  swapBestOffer: {
    path: '/swap-best-offer/:id?',
    components: {
      view: SwapBestOffer,
    },
    name: 'swap-best-offer',
  },
  swapBestOfferHW: {
    path: '/swap-best-offer-hw/:id?',
    component: SwapBestOffer,
    name: 'swap-best-offer-hw',
  },
};

export default createRouter({
  history: createWebHashHistory(),
  routes: Object.values(routes),
});

export { routes };
