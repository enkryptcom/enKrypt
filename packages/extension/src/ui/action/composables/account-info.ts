import MarketData from '@/libs/market-data';
import { BaseNetwork } from '@/types/base-network';
import { computed, ref, watch, onMounted, Ref } from 'vue';
import BigNumber from 'bignumber.js';
import type { AssetsType } from '@/types/provider';
import { AccountsHeaderData } from '../types/account';
import { formatFloatingPointValue } from '../utils/filters';
const defaultFiatVal = '0.00';
export default (
  network: Ref<BaseNetwork>,
  accountInfo: Ref<AccountsHeaderData>,
  // Optional: the account's assets on this network (native coin included).
  // `null` means they are still loading.
  assets?: Ref<AssetsType[] | null>,
) => {
  const marketData = new MarketData();
  const fiatAmount = ref<string>(defaultFiatVal);
  const tokenPrice = ref<string>(defaultFiatVal);
  const priceChangePercentage = ref<number>(0);
  const sparkline = ref<string>('');

  const cryptoAmountRaw = computed(() => {
    const selectedAccountIdx = accountInfo.value.activeAccounts.findIndex(
      acc => acc.address === accountInfo.value.selectedAccount?.address,
    );
    if (selectedAccountIdx > -1) {
      const balance = accountInfo.value.activeBalances[selectedAccountIdx];
      return balance;
    }
    return '0';
  });

  const cryptoAmount = computed(() => {
    return cryptoAmountRaw.value !== '~'
      ? formatFloatingPointValue(cryptoAmountRaw.value).value
      : cryptoAmountRaw.value;
  });

  const updateFiatValues = async () => {
    fiatAmount.value = defaultFiatVal;
    tokenPrice.value = defaultFiatVal;
    priceChangePercentage.value = 0;
    sparkline.value = '';
    if (network.value.coingeckoID && cryptoAmountRaw.value != '~') {
      const market = await marketData.getMarketData([network.value.coingeckoID]);
      fiatAmount.value = `${await marketData.getTokenValue(
        cryptoAmountRaw.value,
        network.value.coingeckoID,
        'USD',
      )}`;
      if (market && market[0]) {
        tokenPrice.value = market[0].current_price?.toString() || defaultFiatVal;
        priceChangePercentage.value = market[0].price_change_percentage_24h || 0;
        sparkline.value = JSON.stringify(market[0].sparkline_in_24h.price);
      }
    }
  };
  // Assets other than the network's native coin.
  const otherTokens = computed(() => {
    if (!assets?.value) return [];
    const nativeIdx = assets.value.findIndex(
      a => !a.contract && a.symbol === network.value.currencyName,
    );
    return assets.value.filter((_, idx) => idx !== nativeIdx);
  });

  const otherTokensCount = computed(() => otherTokens.value.length);

  // USD value of the native balance plus every other token. '~' while
  // loading, like cryptoAmount. Without an asset list it is the native
  // coin's value alone.
  const totalPortfolioValue = computed(() => {
    if (cryptoAmountRaw.value === '~') return '~';
    if (!assets) return fiatAmount.value;
    if (assets.value === null) return '~';
    return otherTokens.value
      .reduce(
        (sum, token) => sum.plus(token.balanceUSD || 0),
        new BigNumber(fiatAmount.value),
      )
      .toString();
  });

  watch(cryptoAmount, updateFiatValues);
  onMounted(() => {
    updateFiatValues();
  });
  return {
    cryptoAmount,
    fiatAmount,
    totalPortfolioValue,
    otherTokensCount,
    tokenPrice,
    priceChangePercentage,
    sparkline,
  };
};
