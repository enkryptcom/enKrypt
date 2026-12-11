<template>
  <a
    v-if="activity.type === ActivityType.transaction"
    :href="transactionURL"
    target="_blank"
    rel="noopener noreferrer"
    class="flex min-h-[68px] w-full items-center gap-3 rounded-16 bg-background-alternative px-2 py-3 no-underline transition-colors hover:bg-background-alternative-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-border-brand"
  >
    <AppAvatar
      type="account"
      size="m"
      :address="counterpartyAddress"
      :url="counterpartyIdenticon"
    />
    <AppContentGroup
      :title="counterpartyDisplayAddress"
      description="Activity details"
      class="min-w-0 flex-1"
    >
      <template #title>
        <span
          class="truncate font-mono text-label-sm text-text-default leading-relaxed"
        >
          {{ $filters.replaceWithEllipsis(counterpartyDisplayAddress, 6, 6) }}
        </span>
        <sup
          v-if="Number.isFinite(activity.crossChainId)"
          class="shrink-0 text-text-xs text-text-subtle"
          >⛓️{{ activity.crossChainId }}</sup
        >
      </template>
      <template #description>
        <span
          class="inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1"
        >
          <span class="text-label-sm" :class="statusTextClass">{{
            status
          }}</span>
          <transaction-timer
            v-if="activity.status === ActivityStatus.pending"
            :date="activity.timestamp"
          />
          <span
            v-else-if="activity.timestamp !== 0"
            class="text-text-sm text-text-subtle"
            >{{ date }}</span
          >
          <span
            v-if="network.subNetworks && activity.chainId !== undefined"
            class="text-text-sm text-text-subtle"
            >{{ activity.isIncoming ? 'on' : 'from' }} chain
            {{ activity.chainId }}</span
          >
        </span>
      </template>
    </AppContentGroup>

    <div class="flex shrink-0 flex-col items-end gap-1 text-right">
      <p class="text-label-base text-text-default">
        {{ !activity.isIncoming ? '-' : '' }}
        {{
          $filters.formatFloatingPointValue(
            fromBase(activity.value, activity.token.decimals),
          ).value
        }}
        <span class="text-text-sm text-text-subtle">{{
          activity.token.symbol
        }}</span>
      </p>
      <p v-show="getFiatValue.gt(0)" class="text-text-sm text-text-subtle">
        {{ $filters.parseCurrency(getFiatValue) }}
      </p>
    </div>
  </a>

  <div
    v-else-if="activity.type === ActivityType.swap"
    class="flex min-h-[68px] w-full items-center gap-3 rounded-16 bg-background-alternative px-2 py-3"
  >
    <AppAvatar
      type="cryptoAsset"
      size="m"
      :url="swapToken.logoURI"
      :symbol="swapToken.symbol"
    />
    <AppContentGroup
      :title="swapMessage"
      description="Activity details"
      class="min-w-0 flex-1"
    >
      <template #description>
        <span
          class="inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1"
        >
          <span class="text-label-sm" :class="statusTextClass">{{
            status
          }}</span>
          <transaction-timer
            v-if="activity.status === ActivityStatus.pending"
            :date="activity.timestamp"
          />
          <span
            v-else-if="activity.timestamp !== 0"
            class="text-text-sm text-text-subtle"
            >{{ date }}</span
          >
        </span>
      </template>
    </AppContentGroup>

    <div class="flex shrink-0 flex-col items-end gap-1 text-right">
      <p class="text-label-base text-text-default">
        {{
          $filters.formatFloatingPointValue(
            fromBase(activity.value, activity.token.decimals),
          ).value
        }}
        <span class="text-text-sm text-text-subtle">{{
          $filters.truncate(activity.token.symbol, 40)
        }}</span>
      </p>
      <p class="text-text-sm text-text-subtle">
        {{ $filters.parseCurrency(getFiatValue) }}
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, PropType, ref, watch } from 'vue';
import moment from 'moment';
import TransactionTimer from './transaction-timer.vue';
import {
  Activity,
  ActivityStatus,
  ActivityType,
  SwapRawInfo,
} from '@/types/activity';
import { BaseNetwork } from '@/types/base-network';
import { fromBase } from '@enkryptcom/utils';
import { getNetworkByName } from '@/libs/utils/networks';
import BigNumber from 'bignumber.js';
import AppAvatar from '@common/components/avatar/AppAvatar.vue';
import AppContentGroup from '@common/components/content_group/AppContentGroup.vue';
const props = defineProps({
  activity: {
    type: Object as PropType<Activity>,
    default: () => ({}),
  },
  network: {
    type: Object as PropType<BaseNetwork>,
    default: () => ({}),
  },
});

const status = ref('~');
const date = ref('~');

const counterpartyAddress = computed(() =>
  props.activity.isIncoming ? props.activity.from : props.activity.to,
);
const counterpartyDisplayAddress = computed(() =>
  props.network.displayAddress(counterpartyAddress.value),
);
const counterpartyIdenticon = computed(() =>
  props.network.identicon(counterpartyDisplayAddress.value),
);
const swapToken = computed(
  () => (props.activity.rawInfo as SwapRawInfo).toToken,
);
const statusTextClass = computed(() => {
  if (props.activity.status === ActivityStatus.success)
    return 'text-text-success';
  if (props.activity.status === ActivityStatus.failed) return 'text-text-error';
  return 'text-text-subtle';
});

const transactionURL = computed(() => {
  return props.network.blockExplorerTX.replace(
    '[[txHash]]',
    props.activity.transactionHash,
  );
});

const getFiatValue = computed(() => {
  return new BigNumber(props.activity.token.price || '0').times(
    fromBase(props.activity.value, props.activity.token.decimals),
  );
});

type SwapActivityDescriptionData = {
  fromNetworkName: string;
  toNetworkName: string;
  fromTokenSymbol: string;
  toTokenSymbol: string;
};

const getSwapActivityDescriptionSync = (
  data: SwapActivityDescriptionData,
): string => {
  const { fromNetworkName, toNetworkName, fromTokenSymbol, toTokenSymbol } =
    data;
  if (fromNetworkName === toNetworkName || fromTokenSymbol !== toTokenSymbol) {
    return `Swap from` + ` ${fromTokenSymbol}` + ` to ${toTokenSymbol}`;
  }

  return (
    `Swap from` +
    ` ${fromTokenSymbol}` +
    ` to ${toTokenSymbol}` +
    ` (Loading...)`
  );
};

const getSwapActivityDescriptionAsync = async (
  data: SwapActivityDescriptionData,
): Promise<string> => {
  const { fromNetworkName, toNetworkName, fromTokenSymbol, toTokenSymbol } =
    data;
  if (fromNetworkName === toNetworkName || fromTokenSymbol !== toTokenSymbol) {
    return `Swap from` + ` ${fromTokenSymbol}` + ` to ${toTokenSymbol}`;
  }

  const toNetwork = await getNetworkByName(toNetworkName);
  if (!toNetwork) {
    return (
      `Swap from` +
      ` ${fromTokenSymbol}` +
      ` to ${fromTokenSymbol}` +
      ` (Unknown)`
    );
  }

  return (
    `Swap from` +
    ` ${fromTokenSymbol}` +
    ` to ${toTokenSymbol}` +
    ` (${toNetwork.name_long})`
  );
};

const swapMessage = ref('');
/** Used to avoid updating the description to include (Loading...) when nothing has changed */
let swapActivityDescriptionId: null | string = null;
watch(
  () => props.activity,
  function (activity) {
    if (activity.type !== ActivityType.swap) return;
    const rawInfo = activity.rawInfo as SwapRawInfo;
    const data: SwapActivityDescriptionData = {
      fromNetworkName: activity.network,
      toNetworkName: rawInfo.toToken.networkInfo.name,
      fromTokenSymbol: rawInfo.fromToken.symbol,
      toTokenSymbol: rawInfo.toToken.symbol,
    };
    const thisId = JSON.stringify(data);
    // no change
    if (swapActivityDescriptionId === thisId) return;
    swapActivityDescriptionId = thisId;
    swapMessage.value = getSwapActivityDescriptionSync(data);
    getSwapActivityDescriptionAsync(data).then(asyncMessage => {
      if (swapActivityDescriptionId !== thisId) return;
      swapMessage.value = asyncMessage;
    });
  },
  { immediate: true },
);

onMounted(() => {
  date.value = moment(props.activity.timestamp).fromNow();
  if (
    props.activity.status === ActivityStatus.success &&
    props.activity.isIncoming
  ) {
    status.value =
      props.activity.type === ActivityType.transaction ? 'Received' : 'Swapped';
  } else if (
    props.activity.status === ActivityStatus.success &&
    !props.activity.isIncoming
  ) {
    status.value =
      props.activity.type === ActivityType.transaction ? 'Sent' : 'Swapped';
  } else if (
    props.activity.status === ActivityStatus.pending &&
    props.activity.isIncoming
  ) {
    status.value =
      props.activity.type === ActivityType.transaction
        ? 'Receiving'
        : 'Swapping';
  } else if (
    props.activity.status === ActivityStatus.pending &&
    !props.activity.isIncoming
  ) {
    status.value =
      props.activity.type === ActivityType.transaction ? 'Sending' : 'Swapping';
  } else if (props.activity.status === ActivityStatus.dropped) {
    status.value = 'Dropped';
  } else {
    status.value = 'Failed';
  }
});
</script>
