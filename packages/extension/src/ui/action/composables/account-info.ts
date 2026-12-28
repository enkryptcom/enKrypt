import MarketData from '@/libs/market-data';
import { BaseNetwork } from '@/types/base-network';
import { computed, ref, watch, Ref } from 'vue';
import { AccountsHeaderData } from '../types/account';
import { formatFloatingPointValue } from '../utils/filters';
const defaultFiatVal = '0.00';
export default (
  network: Ref<BaseNetwork>,
  accountInfo: Ref<AccountsHeaderData>,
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

  let marketRequestId = 0;
  const updateFiatValues = async () => {
    const requestId = ++marketRequestId;
    fiatAmount.value = defaultFiatVal;
    tokenPrice.value = defaultFiatVal;
    priceChangePercentage.value = 0;
    sparkline.value = '';
    if (!network.value.coingeckoID) return;
    const coingeckoID = network.value.coingeckoID;
    const balanceAtRequestTime = cryptoAmountRaw.value;
    const fiatAmountPromise =
      balanceAtRequestTime !== '~'
        ? marketData.getTokenValue(balanceAtRequestTime, coingeckoID, 'USD')
        : null;
    const market = await marketData.getMarketData([coingeckoID]);
    if (requestId === marketRequestId && market?.[0]) {
      tokenPrice.value = market[0].current_price?.toString() || defaultFiatVal;
      priceChangePercentage.value = market[0].price_change_percentage_24h || 0;
      sparkline.value = JSON.stringify(market[0].sparkline_in_24h.price);
    }
    if (fiatAmountPromise) {
      const fiat = await fiatAmountPromise;
      if (requestId === marketRequestId) fiatAmount.value = fiat;
    }
  };
  watch([cryptoAmountRaw, () => network.value.coingeckoID], updateFiatValues, {
    immediate: true,
  });
  return {
    cryptoAmount,
    fiatAmount,
    tokenPrice,
    priceChangePercentage,
    sparkline,
  };
};
