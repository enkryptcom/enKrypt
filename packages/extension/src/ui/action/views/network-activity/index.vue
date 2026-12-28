<template>
  <div class="container">
    <custom-scrollbar
      class="network-activity__scroll-area"
      :settings="scrollSettings({ suppressScrollX: true })"
    >
      <div class="network-activity">
        <network-activity-total
          :crypto-amount="cryptoAmount"
          :fiat-amount="fiatAmount"
          :token-price="tokenPrice"
          :price-change-percentage="priceChangePercentage"
          :sparkline="sparkline"
          :symbol="props.network.currencyName"
          :account-info="props.accountInfo"
          v-bind="$attrs"
          :network="props.network as BitcoinNetwork"
          :spark-account="props.accountInfo.sparkAccount"
        />

        <network-activity-action v-bind="$attrs" />
        <div v-if="hasUndatedSparkActivity" class="network-activity__spark">
          <p>
            Undated Spark payments include fees. Loading dates and fee details
            sends private transaction IDs to the Electrum server, which can link
            those transactions.
          </p>
          <base-button
            :title="loadingDetails ? 'Loading…' : 'Load Spark details'"
            :disabled="loadingDetails"
            :click="loadSparkDetails"
            gray
          />
          <p v-if="detailsFailed">
            Some details could not be loaded. Try again.
          </p>
        </div>
        <div v-if="activities.length">
          <network-activity-transaction
            v-for="(item, index) in activities"
            :key="index + `${forceUpdateVal}`"
            :activity="item"
            :network="props.network"
            :spark-account="props.accountInfo.sparkAccount"
          />
        </div>
        <!-- <div class="network-activity__header">July</div>

        <network-activity-transaction
          v-for="(item, index) in transactionsTwo"
          :key="index"
          :transaction="item"
        /> -->
      </div>
    </custom-scrollbar>

    <network-activity-loading
      v-if="activities.length === 0"
      :is-empty="isNoActivity"
    />
  </div>
</template>

<script setup lang="ts">
import BaseButton from '@action/components/base-button/index.vue';
import { DB_DATA_KEYS, IndexedDBHelper } from '@action/db/indexedDB';
import {
  HIDDEN_SPARK_ADDRESS,
  rebuildSparkHistory,
} from '@/libs/utils/updateAndSync/rebuildSparkHistory';
import type { SyncedSparkCoin } from '@/libs/utils/updateAndSync/markCoinsAsUsed';
import NetworkActivityTotal from './components/network-activity-total.vue';
import NetworkActivityAction from './components/network-activity-action.vue';
import NetworkActivityTransaction from './components/network-activity-transaction.vue';
import CustomScrollbar from '@action/components/custom-scrollbar/index.vue';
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
import { BaseNetwork } from '@/types/base-network';
import scrollSettings from '@/libs/utils/scroll-settings';
import { BitcoinNetwork } from '@/providers/bitcoin/types/bitcoin-network';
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
import { NetworkNames } from '@enkryptcom/types';
import {
  getActiveSparkHistoryOptions,
  isSparkHistoryOptions,
} from '@/libs/utils/spark-history';
import { ActivityOptions } from '@/libs/activity-state/types';
import { ProviderName } from '@/types/provider';
import ActivityState from '@/libs/activity-state';
import SparkHistoryState, {
  newestFirst,
} from '@/libs/utils/spark-history-state';
import { useMergeSparkHistory } from '@action/composables/merge-spark-history';
import Swap, {
  SupportedNetworkName,
  TransactionStatus,
  WalletIdentifier,
} from '@enkryptcom/swap';
import EvmAPI from '@/providers/ethereum/libs/api';
import type Web3Eth from 'web3-eth';
import { OperationStatus } from '@massalabs/massa-web3';

const props = defineProps({
  isSyncing: {
    type: Boolean,
    default: false,
  },
  network: {
    type: Object as PropType<BaseNetwork>,
    default: () => ({}),
  },
  accountInfo: {
    type: Object as PropType<AccountsHeaderData>,
    default: () => ({}),
  },
  sparkHistoryVersion: {
    type: Number,
    default: 0,
  },
});

const {
  cryptoAmount,
  fiatAmount,
  tokenPrice,
  priceChangePercentage,
  sparkline,
} = accountInfoComposable(toRef(props, 'network'), toRef(props, 'accountInfo'));
const forceUpdateVal = ref(0);
const isNoActivity = ref(false);
const activities = ref<Activity[]>([]);
const selectedAddress = computed(
  () => props.accountInfo.selectedAccount?.address || '',
);
const apiPromise = props.network.api();
const activityState = new ActivityState();
const sparkHistoryState = new SparkHistoryState();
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

/** Where each entry shown from another list (shared private history or
 * another account) is stored, so its status update is saved there. */
const activitySources = new Map<string, ActivityOptions>();

const updateActivitySync = (activity: Activity) => {
  isActivityUpdating = true;
  const source = activitySources.get(activity.transactionHash);
  // Spark rows live in their own storage (see SparkHistoryState).
  const state =
    source && isSparkHistoryOptions(source) ? sparkHistoryState : activityState;
  return state
    .updateActivity(
      activity,
      source ?? {
        address: activityAddress.value,
        network: props.network.name,
      },
    )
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

/** On Firo, every account shows the whole wallet's history: the private
 * (Spark) list (see getSparkHistoryOptions) and every Firo account's own
 * history. The selected account's entry wins when a hash is in both, so a
 * send between two accounts shows from this account's side. */
const withFiroWalletHistory = async (all: Activity[]): Promise<Activity[]> => {
  activitySources.clear();
  if (props.network.name !== NetworkNames.Firo) return all;
  const otherAddresses = (props.accountInfo.activeAccounts ?? [])
    .map(account => props.network.displayAddress(account.address))
    .filter(address => address !== activityAddress.value);
  const sparkAddress = props.accountInfo.sparkAccount?.defaultAddress;
  // A private wallet failure must not hide other public accounts or skip
  // the hidden-sender fallback below.
  const spark = await getActiveSparkHistoryOptions(props.network.name)
    .then(async options => {
      if (sparkAddress)
        await sparkHistoryState.importLegacySends(sparkAddress, options);
      return {
        options,
        rows: await sparkHistoryState.getAllActivities(options),
      };
    })
    .catch(() => null);
  const sources = [
    spark?.options,
    ...otherAddresses.map(address => ({
      address,
      network: props.network.name,
    })),
  ];
  const lists = await Promise.all([
    spark?.rows ?? [],
    // One account failing to load should not hide the rest.
    ...otherAddresses.map(address =>
      props.network.getAllActivity(address).catch(() => [] as Activity[]),
    ),
  ]);
  // Legacy sync put placeholders under the selected public address. Only a
  // real account transaction should take precedence over a rebuilt row.
  const rebuilt = new Set(
    lists[0]
      ?.filter(act => act.type === ActivityType.transaction)
      .map(act => act.transactionHash),
  );
  const selected = all.filter(
    act =>
      act.type !== ActivityType.spark_transaction ||
      (spark &&
        sparkAddress &&
        act.from === sparkAddress &&
        !rebuilt.has(act.transactionHash)),
  );
  const seen = new Set(selected.map(act => act.transactionHash));
  const extra: Activity[] = [];
  sources.forEach((source, idx) => {
    if (!source) return;
    for (const act of lists[idx] ?? []) {
      if (idx > 0 && act.type === ActivityType.spark_transaction) continue;
      // Failed sends have no hash; keep each of them.
      if (act.transactionHash && seen.has(act.transactionHash)) continue;
      seen.add(act.transactionHash);
      activitySources.set(act.transactionHash, source);
      extra.push(act);
    }
  });
  // Fresh and cached public receipts from Spark can lack a sender address.
  return [...selected, ...extra]
    .map(act =>
      act.isIncoming && !act.from
        ? { ...act, from: HIDDEN_SPARK_ADDRESS }
        : act,
    )
    .sort(newestFirst);
};

const { isSparkActivity, startActivityLoad, finishActivityLoad } =
  useMergeSparkHistory({
    networkName: () => props.network.name,
    hasSelectedAccount: () => !!props.accountInfo.selectedAccount,
    sparkHistoryVersion: () => props.sparkHistoryVersion,
    getShownActivities: () => activities.value,
    replaceActivity: (index, activity) => {
      if (activity) activities.value[index] = activity;
      else {
        activities.value.splice(index, 1);
        isNoActivity.value = !activities.value.length;
      }
      forceUpdateVal.value++;
    },
    addActivities: added => {
      activities.value = [...added, ...activities.value].sort(newestFirst);
      isNoActivity.value = false;
    },
    activitySources,
  });

let loadVersion = 0;
const setActivities = () => {
  // The Spark address can arrive after the public account. Ignore an older
  // response and avoid installing a second set of status timers on refresh.
  const version = ++loadVersion;
  activityCheckTimers.forEach(timer => clearInterval(timer));
  activityCheckTimers.length = 0;
  activities.value = [];
  isNoActivity.value = false;
  if (props.accountInfo.selectedAccount) {
    startActivityLoad();
    props.network
      .getAllActivity(activityAddress.value)
      .then(all => (version === loadVersion ? withFiroWalletHistory(all) : []))
      .then(all => {
        if (version !== loadVersion) return;
        activities.value = all;
        isNoActivity.value = all.length === 0;
        activities.value.forEach(act => {
          if (
            (act.status === ActivityStatus.pending ||
              act.status === ActivityStatus.dropped) &&
            act.type === ActivityType.transaction &&
            !isSparkActivity(act)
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
      })
      .finally(finishActivityLoad);
  } else activities.value = [];
};

const hasUndatedSparkActivity = computed(
  () =>
    props.network.name === NetworkNames.Firo &&
    activities.value.some(act => !act.timestamp && isSparkActivity(act)),
);
const loadingDetails = ref(false);
const detailsFailed = ref(false);
const loadSparkDetails = async () => {
  if (loadingDetails.value || !hasUndatedSparkActivity.value) return;
  loadingDetails.value = true;
  detailsFailed.value = false;
  const version = loadVersion;
  try {
    const db = new IndexedDBHelper();
    const coins = await db.readData<SyncedSparkCoin[]>(DB_DATA_KEYS.myCoins);
    if (version !== loadVersion || !coins?.length) return;
    detailsFailed.value = !(await rebuildSparkHistory({
      coins,
      network: props.network,
      sparkAddress: props.accountInfo.sparkAccount?.defaultAddress,
      fetchDetails: true,
    }));
    if (version === loadVersion) setActivities();
  } catch {
    detailsFailed.value = true;
  } finally {
    loadingDetails.value = false;
  }
};

watch(
  [
    selectedAddress,
    selectedNetworkName,
    () => props.accountInfo.sparkAccount?.defaultAddress,
  ],
  setActivities,
);
onMounted(setActivities);
onUnmounted(() => {
  loadVersion++;
  activityCheckTimers.forEach(timer => clearInterval(timer));
  activityCheckTimers.length = 0;
});
</script>

<style lang="less" scoped>
@import '@action/styles/theme.less';
@import '@action/styles/custom-scroll.less';

@keyframes fadeInUp {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.container {
  width: 100%;
  height: 600px;
  background: linear-gradient(180deg, #f8fafc 0%, #f1f5f9 50%, @white 100%);
  box-shadow: none;
  margin: 0;
  padding-top: 0;
  box-sizing: border-box;
  position: relative;

  &::before {
    content: '';
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 180px;
    background: linear-gradient(
      180deg,
      rgba(98, 126, 234, 0.06) 0%,
      rgba(138, 100, 220, 0.04) 50%,
      transparent 100%
    );
    pointer-events: none;
    z-index: 0;
  }

  .deposit {
    left: 0;
  }
}

.network-activity {
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  position: relative;
  z-index: 1;
  animation: fadeInUp 0.3s ease-out;
  flex-direction: column;

  &__scroll-area {
    position: relative;
    margin: auto;
    width: 100%;
    max-height: 540px;
    margin: 0;
    padding: 68px 0 0 0 !important;
    box-sizing: border-box;
    .ps__rail-y {
      right: 3px !important;
      margin: 59px 0 !important;
    }
    &.ps--active-y {
      padding-right: 0;
    }
  }

  &__spark {
    padding: 0 24px 12px;
    color: @secondaryLabel;
    font-size: 13px;
    line-height: 18px;
  }

  &__header {
    padding: 16px 24px 8px 24px;
    font-style: normal;
    font-weight: 600;
    font-size: 13px;
    line-height: 18px;
    color: @tertiaryLabel;
    margin: 0;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }
}
</style>
