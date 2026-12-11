import { computed, ref, watch, type Ref } from 'vue';
import { NetworkNames } from '@enkryptcom/types';
import cacheFetch from '@/libs/cache-fetch';
import { BaseNetwork } from '@/types/base-network';
import { MEW_API_URL } from '@/configs/constants';

// MEW web app's legacy portfolio history endpoint (MyEtherWallet
// src/modules/portfolio/PortfolioHistory.vue, `legacyHistoryUrl`): the
// address's USD balance over the last 7 days, back-projected from current
// holdings. Response: parallel `timestamps` (ms) and `values` (USD) arrays.
const CACHE_TTL = 1000 * 60 * 10;

// MEW API chain names (GET /chains), keyed by EVM chain ID.
const EVM_CHAIN_NAMES: Record<number, string> = {
  1: 'ETHEREUM',
  10: 'OPTIMISTIC_ETHEREUM',
  30: 'ROOTSTOCK',
  40: 'TELOS',
  56: 'BSC',
  66: 'OKT_CHAIN',
  100: 'GNOSIS',
  137: 'POLYGON',
  169: 'MANTA_PACIFIC',
  196: 'X_LAYER',
  204: 'OP_BNB',
  250: 'FANTOM',
  324: 'ZKSYNC',
  570: 'ROLLUX',
  1101: 'POLYGON_ZKEVM',
  7700: 'CANTO',
  8453: 'BASE',
  34443: 'MODE',
  42161: 'ARBITRUM',
  42170: 'ARBITRUM_NOVA',
  42220: 'CELO',
  43114: 'AVALANCHE',
  59144: 'LINEA',
  81457: 'BLAST',
  534352: 'SCROLL',
  1313161554: 'AURORA',
};

interface HistoryResponse {
  timestamps: number[];
  values: number[];
}

export interface BalanceHistoryPoint {
  timestamp: number;
  value: number;
}

const mewChainName = (network: BaseNetwork): string => {
  if (network.name === NetworkNames.Bitcoin) return 'BITCOIN';
  const chainID = (network as { chainID?: string }).chainID;
  if (!chainID) return '';
  return EVM_CHAIN_NAMES[parseInt(chainID, 16)] ?? '';
};

/**
 * 7-day USD balance history of `address` on `network`, from MEW's API.
 * Empty when the network isn't supported or the request fails.
 */
export default (network: Ref<BaseNetwork>, address: Ref<string>) => {
  const history = ref<BalanceHistoryPoint[]>([]);
  const isLoading = ref(false);

  const url = computed(() => {
    const chain = network.value?.name ? mewChainName(network.value) : '';
    if (!chain || !address.value) return '';
    const display = network.value.displayAddress(address.value);
    return `${MEW_API_URL}/v1/web/chains/${chain}/addresses/${display}/7d-balances-back-projection`;
  });

  const isSupported = computed(() => url.value !== '');

  let request = 0;
  watch(
    url,
    async newUrl => {
      const current = ++request;
      history.value = [];
      if (!newUrl) {
        isLoading.value = false;
        return;
      }
      isLoading.value = true;
      try {
        const points: BalanceHistoryPoint[] = await cacheFetch(
          {
            url: newUrl,
            headers: { Accept: 'application/json' },
            // Anything without the two arrays is an error response: throw so
            // it isn't cached.
            postProcess: (json: HistoryResponse) => {
              if (
                !Array.isArray(json?.timestamps) ||
                !Array.isArray(json?.values)
              ) {
                throw new Error('Unexpected balance history response');
              }
              return json.timestamps.map((timestamp, i) => ({
                timestamp,
                value: Number(json.values[i] ?? 0),
              }));
            },
          },
          CACHE_TTL,
        );
        if (current === request) history.value = points;
      } catch {
        if (current === request) history.value = [];
      } finally {
        if (current === request) isLoading.value = false;
      }
    },
    { immediate: true },
  );

  return { history, isLoading, isSupported };
};
