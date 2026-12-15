import MarketData from '@/libs/market-data';
import { BaseNetwork } from '@/types/base-network';
import { computed, ref, watch, onMounted, Ref } from 'vue';
import BigNumber from 'bignumber.js';
import type { AssetsType } from '@/types/provider';
import { AccountsHeaderData } from '../types/account';
import { formatFloatingPointValue } from '../utils/filters';
import { NATIVE_TOKEN_ADDRESS } from '@/providers/ethereum/libs/common';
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
      const market = await marketData.getMarketData([
        network.value.coingeckoID,
      ]);
      fiatAmount.value = `${await marketData.getTokenValue(
        cryptoAmountRaw.value,
        network.value.coingeckoID,
        'USD',
      )}`;
      if (market && market[0]) {
        tokenPrice.value =
          market[0].current_price?.toString() || defaultFiatVal;
        priceChangePercentage.value =
          market[0].price_change_percentage_24h || 0;
        sparkline.value = JSON.stringify(market[0].sparkline_in_24h.price);
      }
    }
  };
  // Assets other than the network's native coin. EVM networks list the native
  // coin under NATIVE_TOKEN_ADDRESS (0xeee…); the others leave contract empty.
  // Missing it here counted the native value twice in the total (once as
  // fiatAmount, once as a token) and inflated the token count by one.
  const isNativeAsset = (a: AssetsType) =>
    a.contract?.toLowerCase() === NATIVE_TOKEN_ADDRESS ||
    (!a.contract && a.symbol === network.value.currencyName);
  const otherTokens = computed(() => {
    if (!assets?.value) return [];
    const nativeIdx = assets.value.findIndex(isNativeAsset);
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

  // Portfolio change over the last 24h, MEW's method (MyEtherWallet
  // src/composables/usePortfolio24hChange.ts): each holding's value now,
  // back-projected by its 24h price change, gives its value a day ago; the
  // sum of the differences is the gain or loss. Price moves only: transfers
  // in the last 24h don't count. Uses the same values as totalPortfolioValue
  // so the two always agree. null while the total is loading.
  const portfolioChange24h = computed(() => {
    const total = totalPortfolioValue.value;
    if (total === '~') return null;
    const gainOrLoss = (valueNow: BigNumber.Value, percent: number) => {
      const now = new BigNumber(valueNow || 0);
      if (!percent || percent <= -100) return new BigNumber(0);
      return now.minus(now.dividedBy(1 + percent / 100));
    };
    const fiat = otherTokens.value.reduce(
      (sum, token) =>
        sum.plus(gainOrLoss(token.balanceUSD, token.priceChangePercentage)),
      gainOrLoss(fiatAmount.value, priceChangePercentage.value),
    );
    const valueOld = new BigNumber(total).minus(fiat);
    const percent = valueOld.isGreaterThan(0)
      ? fiat.dividedBy(valueOld).multipliedBy(100)
      : new BigNumber(0);
    return { fiat: fiat.toNumber(), percent: percent.toNumber() };
  });

  watch(cryptoAmount, updateFiatValues);
  onMounted(() => {
    updateFiatValues();
  });
  return {
    updateFiatValues,
    cryptoAmount,
    fiatAmount,
    totalPortfolioValue,
    portfolioChange24h,
    otherTokensCount,
    tokenPrice,
    priceChangePercentage,
    sparkline,
  };
};
