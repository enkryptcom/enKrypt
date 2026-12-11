<template>
  <div class="h-full w-full overflow-y-auto bg-background-default">
    <div class="flex min-h-full flex-col gap-3 px-2 py-3 pb-20">
      <!-- Same balance card as the Assets tab: total portfolio value, the
           native balance and the number of other tokens. -->
      <network-activity-total
        :crypto-amount="cryptoAmount"
        :total-value="totalPortfolioValue"
        :change24h="portfolioChange24h"
        @refresh="refreshBalances"
        :tokens-count="otherTokensCount"
        :token-price="tokenPrice"
        :price-change-percentage="priceChangePercentage"
        :sparkline="sparkline"
        :symbol="props.network.currencyName"
        :subnetwork="props.subnetwork"
        :network="props.network"
        :address="props.accountInfo.selectedAccount?.address ?? ''"
        v-bind="$attrs"
      />
      <div
        v-if="activities.length"
        class="bg-background-alternative rounded-16 w-full flex flex-col py-3 px-2"
      >
        <network-activity-transaction
          v-for="(item, index) in activities"
          :key="index + `${forceUpdateVal}`"
          :activity="item"
          :network="network"
        />
      </div>
      <network-activity-loading
        v-if="activities.length === 0"
        :is-empty="isNoActivity"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import NetworkActivityTotal from './components/network-activity-total.vue';
import NetworkActivityTransaction from './components/network-activity-transaction.vue';
import {
  computed,
  onMounted,
  onUnmounted,
  PropType,
  ref,
  toRaw,
  toRef,
  watch,
} from 'vue';
import { AccountsHeaderData } from '../../types/account';
import accountInfoComposable from '@action/composables/account-info';
import useNetworkAssets from '@action/composables/network-assets';
import { BaseNetwork } from '@/types/base-network';

import {
  Activity,
  ActivityStatus,
  ActivityType,
  BTCRawInfo,
  EthereumRawInfo,
  SubscanExtrinsicInfo,
  SwapRawInfo,
  KadenaRawInfo,
  SOLRawInfo,
  MassaRawInfo,
} from '@/types/activity';
import NetworkActivityLoading from './components/network-activity-loading.vue';
import { ProviderName } from '@/types/provider';
import ActivityState from '@/libs/activity-state';
import Swap, {
  SupportedNetworkName,
  TransactionStatus,
  WalletIdentifier,
} from '@enkryptcom/swap';
import EvmAPI from '@/providers/ethereum/libs/api';
import type Web3Eth from 'web3-eth';
import { OperationStatus } from '@massalabs/massa-web3';

const props = defineProps({
  network: {
    type: Object as PropType<BaseNetwork>,
    default: () => ({}),
  },
  accountInfo: {
    type: Object as PropType<AccountsHeaderData>,
    default: () => ({}),
  },
  subnetwork: {
    type: String,
    default: '',
  },
});

// The token list is only needed for the balance card's total.
const { assetsForTotal, updateAssets } = useNetworkAssets(
  toRef(props, 'network'),
  toRef(props, 'accountInfo'),
  toRef(props, 'subnetwork'),
);

const {
  cryptoAmount,
  totalPortfolioValue,
  portfolioChange24h,
  otherTokensCount,
  tokenPrice,
  priceChangePercentage,
  sparkline,
  updateFiatValues,
} = accountInfoComposable(
  toRef(props, 'network'),
  toRef(props, 'accountInfo'),
  assetsForTotal,
);

const emit = defineEmits<{
  (e: 'refresh:balances'): void;
}>();

// Balance card's refresh button: native balance (App), the token list and
// the native coin's USD value. The card shows its skeleton until they load.
const refreshBalances = () => {
  emit('refresh:balances');
  updateAssets();
  updateFiatValues();
};

const forceUpdateVal = ref(0);
const isNoActivity = ref(false);
const activities = ref<Activity[]>([]);
const selectedAddress = computed(
  () => props.accountInfo.selectedAccount?.address || '',
);
const apiPromise = props.network.api();
const activityState = new ActivityState();
let swap: Swap;
apiPromise.then(api => {
  swap = new Swap({
    api: (api as EvmAPI).web3 as Web3Eth,
    network: props.network.name as unknown as SupportedNetworkName,
    walletIdentifier: WalletIdentifier.enkrypt,
    evmOptions: {
      infiniteApproval: true,
    },
  });
});

/** Intervals that trigger calls to check for updates in transaction activity */
const activityCheckTimers: ReturnType<typeof setInterval>[] = [];

const activityAddress = computed(() =>
  props.network.displayAddress(props.accountInfo.selectedAccount!.address),
);

const updateVisibleActivity = (activity: Activity): void => {
  activities.value.forEach((act, idx) => {
    if (act.transactionHash === activity.transactionHash) {
      activities.value[idx] = activity;
    }
  });
  forceUpdateVal.value++;
};

/** Set a timer to periodically check (and update) the status of an activity item (transaction) */
const checkActivity = (activity: Activity): void => {
  activity = toRaw(activity);
  const timer = setInterval(() => {
    apiPromise.then(api => {
      api.getTransactionStatus(activity.transactionHash).then(info => {
        handleActivityUpdate(activity, info, timer);
      });
    });
  }, 5_000);

  // Register the interval timer so we can destroy it on component teardown
  activityCheckTimers.push(timer);
};

let isActivityUpdating = false;

const updateActivitySync = (activity: Activity) => {
  isActivityUpdating = true;
  return activityState
    .updateActivity(activity, {
      address: activityAddress.value,
      network: props.network.name,
    })
    .finally(() => {
      isActivityUpdating = false;
    });
};

const handleActivityUpdate = (activity: Activity, info: any, timer: any) => {
  if (props.network.provider === ProviderName.ethereum) {
    if (!info) return;
    if (isActivityUpdating) return;
    const evmInfo = info as EthereumRawInfo;
    activity.status = evmInfo.status
      ? ActivityStatus.success
      : ActivityStatus.failed;
    activity.rawInfo = evmInfo;
    updateActivitySync(activity).then(() => updateVisibleActivity(activity));
  } else if (props.network.provider === ProviderName.polkadot) {
    if (!info) return;
    const subInfo = info as SubscanExtrinsicInfo;
    if (!subInfo.pending) {
      if (isActivityUpdating) return;
      activity.status = subInfo.success
        ? ActivityStatus.success
        : ActivityStatus.failed;
      activity.rawInfo = subInfo;
      updateActivitySync(activity).then(() => updateVisibleActivity(activity));
    }
  } else if (props.network.provider === ProviderName.bitcoin) {
    if (!info) return;
    const btcInfo = info as BTCRawInfo;
    if (isActivityUpdating) return;
    activity.status = ActivityStatus.success;
    activity.rawInfo = btcInfo;
    updateActivitySync(activity).then(() => updateVisibleActivity(activity));
  } else if (props.network.provider === ProviderName.kadena) {
    if (!info) return;
    const kadenaInfo = info as KadenaRawInfo;
    if (isActivityUpdating) return;
    activity.status =
      kadenaInfo.result.status == 'success'
        ? ActivityStatus.success
        : ActivityStatus.failed;
    activity.rawInfo = kadenaInfo as KadenaRawInfo;
    updateActivitySync(activity).then(() => updateVisibleActivity(activity));
  } else if (props.network.provider === ProviderName.solana) {
    if (info) {
      const solInfo = info as SOLRawInfo;
      if (isActivityUpdating) return;
      activity.status = info.status
        ? ActivityStatus.success
        : ActivityStatus.failed;
      activity.rawInfo = solInfo;
      updateActivitySync(activity).then(() => updateVisibleActivity(activity));
    } else if (Date.now() > activity.timestamp + 3 * 60_000) {
      // Either our node is behind or the transaction was dropped
      // Consider the transaction expired
      if (isActivityUpdating) return;
      activity.status = ActivityStatus.dropped;
      updateActivitySync(activity).then(() => updateVisibleActivity(activity));
    } else {
      return; /* Give the transaction more time to be mined */
    }
  } else if (props.network.provider === ProviderName.massa) {
    if (!info) return;
    const massaInfo = info as MassaRawInfo;
    if (isActivityUpdating || massaInfo === OperationStatus.PendingInclusion)
      return;

    let status = ActivityStatus.failed;
    // if the transaction is not found, and it's been less than 1 minute, wait for it to be processed
    if (
      massaInfo === OperationStatus.NotFound &&
      Date.now() < activity.timestamp + 60_000
    ) {
      return;
    } else if (
      massaInfo === OperationStatus.Success ||
      massaInfo === OperationStatus.SpeculativeSuccess
    ) {
      status = ActivityStatus.success;
    }

    activity.status = status;
    activity.rawInfo = massaInfo;
    updateActivitySync(activity).then(() => updateVisibleActivity(activity));
  }

  // If we're this far in then the transaction has reached a terminal status
  // No longer need to check this activity
  clearInterval(timer);
};

const checkSwap = (activity: Activity): void => {
  activity = toRaw(activity);
  const timer = setInterval(() => {
    if (swap) {
      swap.initPromise.then(() => {
        swap.getStatus((activity.rawInfo as SwapRawInfo).status).then(info => {
          switch (info) {
            case TransactionStatus.pending:
              // noop
              return;
            case TransactionStatus.success:
              activity.status = ActivityStatus.success;
              break;
            case TransactionStatus.failed:
            case null:
              activity.status = ActivityStatus.failed;
              break;
            case TransactionStatus.dropped:
              activity.status = ActivityStatus.dropped;
              break;
            default:
              info satisfies never;
              console.error('Unknown swap status:', info);
              return;
          }
          activityState
            .updateActivity(activity, {
              address: activityAddress.value,
              network: props.network.name,
            })
            .then(() => updateVisibleActivity(activity));
        });
      });
    }
  }, 5000);
  activityCheckTimers.push(timer);
};
const selectedNetworkName = computed(() => props.network.name);
const setActivities = () => {
  activities.value = [];
  isNoActivity.value = false;
  if (props.accountInfo.selectedAccount)
    props.network.getAllActivity(activityAddress.value).then(all => {
      activities.value = all;
      isNoActivity.value = all.length === 0;
      activities.value.forEach(act => {
        if (
          (act.status === ActivityStatus.pending ||
            act.status === ActivityStatus.dropped) &&
          act.type === ActivityType.transaction
        ) {
          checkActivity(act);
        }
        if (
          (act.status === ActivityStatus.pending ||
            act.status === ActivityStatus.dropped) &&
          act.type === ActivityType.swap
        ) {
          checkSwap(act);
        }
      });
    });
  else activities.value = [];
};

watch([selectedAddress, selectedNetworkName], setActivities);
onMounted(() => {
  setActivities();
  activityCheckTimers.forEach(timer => clearInterval(timer));
  activityCheckTimers.length = 0;
});
onUnmounted(() => {
  activityCheckTimers.forEach(timer => clearInterval(timer));
  activityCheckTimers.length = 0;
});
</script>
