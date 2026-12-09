<template>
  <!-- Balance header for the Assets and Activity tabs: balance + fiat on the
       left, price, 24h change and sparkline on the right. MEW styles: design
       tokens, AppSkeleton while loading, AppBanner on error, and the price
       change as a trending icon + success / error text (AppAssetInfoHeader). -->
  <div class="bg-background-alternative rounded-16 w-full">
    <div
      v-if="isBalanceLoading && !assumedError"
      class="flex flex-col gap-2 px-4 py-4"
      aria-busy="true"
    >
      <AppSkeleton class="h-7 w-[150px]" />
      <AppSkeleton class="h-4 w-[100px]" />
    </div>

    <div v-else-if="assumedError" class="px-4 py-4">
      <AppBanner
        type="alert"
        description="Loading balance error. Please try again later"
      />
    </div>

    <div v-else class="flex items-center justify-between gap-4 px-4 py-4">
      <!-- With totalValue: total portfolio as the heading, the native balance
           and the number of other tokens under it. Without it (Activity
           tab): the native balance as the heading and its fiat value. -->
      <div v-if="hasTotal" class="flex min-w-0 flex-col gap-1">
        <!-- <p class="text-overline font-bold uppercase text-text-subtle">
          Total portfolio
        </p> -->
        <p class="truncate text-heading-3xl text-text-default">
          {{ $filters.parseCurrency(totalValue) }}
        </p>
        <p class="truncate text-text-base text-text-subtle">
          <span v-if="subnetwork !== ''">Chain {{ subnetwork }} &middot;</span>
          {{ cryptoAmount }} {{ symbol }}
        </p>
        <p v-if="tokensCount > 0" class="text-text-base text-text-subtle">
          +{{ tokensCount }} {{ tokensCount === 1 ? 'token' : 'tokens' }}
        </p>
      </div>
      <div v-else class="flex min-w-0 flex-col gap-1">
        <p class="truncate text-heading-3xl text-text-default">
          {{ cryptoAmount }}
          <span class="text-heading-lg text-text-subtle">{{ symbol }}</span>
        </p>
        <p class="text-text-base text-text-subtle">
          <span v-if="subnetwork !== ''">Chain {{ subnetwork }} &middot;</span>
          {{ $filters.parseCurrency(fiatAmount) }}
        </p>
      </div>

      <div
        v-if="tokenPrice !== '0.00'"
        class="flex min-w-[110px] shrink-0 flex-col items-end gap-1"
      >
        <p class="text-overline font-bold uppercase text-text-subtle">Price</p>
        <p class="text-heading-base text-text-default">
          {{ $filters.parseCurrency(tokenPrice) }}
        </p>
        <p
          v-if="priceChangePercentage !== 0"
          class="flex items-center gap-1 text-label-sm"
          :class="isUp ? 'text-text-success' : 'text-text-error'"
        >
          <AppIcon
            :name="isUp ? 'arrow-trending-up' : 'arrow-trending-down'"
            size="xxs"
          />
          {{ isUp ? '+' : '' }}{{ priceChangePercentage.toFixed(2) }}%
        </p>
        <div v-if="sparkline !== ''" class="mt-0.5 h-8 w-[90px]">
          <v-chart :option="chartOption" />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeMount, ref, watchEffect, computed } from 'vue';
import { use } from 'echarts/core';
import { SVGRenderer } from 'echarts/renderers';
import { LineChart } from 'echarts/charts';
import { GridComponent } from 'echarts/components';
import VChart from 'vue-echarts';
import AppBanner from '@common/components/banner/AppBanner.vue';
import AppIcon from '@common/components/icon/AppIcon.vue';
import AppSkeleton from '@common/components/skeleton/AppSkeleton.vue';

use([SVGRenderer, LineChart, GridComponent]);

const props = defineProps({
  cryptoAmount: {
    type: String,
    default: '0',
  },
  fiatAmount: {
    type: String,
    default: '0',
  },
  // Total portfolio value in USD; '' hides the portfolio layout, '~' loads.
  totalValue: {
    type: String,
    default: '',
  },
  // Tokens held besides the native coin.
  tokensCount: {
    type: Number,
    default: 0,
  },
  symbol: {
    type: String,
    default: '',
  },
  subnetwork: {
    type: String,
    default: '',
  },
  tokenPrice: {
    type: String,
    default: '0',
  },
  priceChangePercentage: {
    type: Number,
    default: 0,
  },
  sparkline: {
    type: String,
    default: '',
  },
});

let timer: NodeJS.Timeout | null = null;
const assumedError = ref(false);

const hasTotal = computed(() => props.totalValue !== '');
const isBalanceLoading = computed(
  () => props.cryptoAmount == '~' || props.totalValue == '~',
);
const isUp = computed(() => props.priceChangePercentage >= 0);

// ECharts needs real colours: read the success / error text tokens so the
// line matches the change label (and the theme).
const tokenColor = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() ||
  fallback;

const chartOption = computed(() => {
  const color = isUp.value
    ? tokenColor('--text-success', '#16a34a')
    : tokenColor('--text-error', '#dc2626');
  return {
    width: 90,
    height: 32,
    color: [color],
    grid: { show: false, left: 0, top: 0, right: 0, bottom: 0 },
    xAxis: [{ show: false, type: 'category', boundaryGap: false }],
    yAxis: [{ show: false, type: 'value', min: 'dataMin', max: 'dataMax' }],
    series: [
      {
        type: 'line',
        smooth: true,
        lineStyle: { width: 1.5, cap: 'round' },
        areaStyle: { opacity: 0.12, color },
        showSymbol: false,
        data: props.sparkline !== '' ? JSON.parse(props.sparkline) : [],
      },
    ],
  };
});

watchEffect(() => {
  if (timer) {
    clearTimeout(timer);
  }
  // set the timer on initial change to blank
  if (props.cryptoAmount == '~') {
    timer = setTimeout(() => {
      assumedError.value = true;
    }, 30000);
  }
});

onBeforeMount(() => {
  if (timer) {
    clearTimeout(timer);
  }
});
</script>
