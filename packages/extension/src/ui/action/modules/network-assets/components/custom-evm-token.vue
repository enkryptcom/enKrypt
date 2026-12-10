<template>
  <!-- Add an ERC20 token by contract address: looks the token up on the
       network, previews it with the account's balance, then saves it to
       the network's custom tokens. Opened from the Assets menu. -->
  <AppModal
    :model-value="true"
    title="Add a token"
    :buttons="{
      primary: {
        label: 'Add token',
        onClick: addToken,
        disabled: !isValidAddress || !tokenInfo,
      },
    }"
    class="min-h-[360px]"
    @close="close"
  >
    <div class="flex flex-col gap-3 pb-1">
      <AppInput
        v-model="contractAddress"
        label="Contract address"
        placeholder="0x... address"
        surface="alternative"
        :error-message="
          contractAddress && !isValidAddress
            ? 'Enter a valid contract address'
            : undefined
        "
        :feedback="
          isLookingUp
            ? { type: 'text', message: 'Looking up token…' }
            : undefined
        "
        :submit-disabled="!isValidAddress || !tokenInfo"
        @enter="addToken"
      />

      <template v-if="isValidAddress && tokenInfo">
        <!-- Preview of the token found at the address. -->
        <AppCell
          size="small"
          inset="px-4"
          surface="alternative"
          :title="tokenInfo.name"
          :description="`${balanceDisplay} ${tokenInfo.symbol.toUpperCase()}`"
        >
          <template #avatar="{ size }">
            <AppAvatar
              type="cryptoAsset"
              :size="size"
              :url="tokenInfo.icon || network.icon"
              :symbol="tokenInfo.symbol.toUpperCase()"
            />
          </template>
        </AppCell>
        <AppBanner
          type="warning"
          surface="alternative"
          description="Be sure to validate this is the ERC20 token you think it is! Anyone can create a token, even one pretending to be another popular token."
        />
      </template>

      <AppBanner
        v-else-if="isValidAddress && notTokenAddress"
        type="alert"
        surface="alternative"
        description="There is no ERC20 token deployed at this address. Make sure you have the right contract address and you are connected to the correct network."
      />
    </div>
  </AppModal>
</template>
<script setup lang="ts">
import API from '@/providers/ethereum/libs/api';
import { computed, ref, toRaw, watch } from 'vue';
import { Erc20Token } from '@/providers/ethereum/types/erc20-token';
import { fromBase } from '@enkryptcom/utils';
import AppModal from '@common/components/modal/AppModal.vue';
import AppInput from '@common/components/input/AppInput.vue';
import AppCell from '@common/components/cell/AppCell.vue';
import AppAvatar from '@common/components/avatar/AppAvatar.vue';
import AppBanner from '@common/components/banner/AppBanner.vue';
import { TokensState } from '@/libs/tokens-state';
import { CustomErc20Token, TokenType } from '@/libs/tokens-state/types';
import { AssetsType } from '@/types/provider';
import { formatFloatingPointValue } from '@/libs/utils/number-formatter';
import MarketData from '@/libs/market-data';
import { CoinGeckoTokenMarket } from '@/libs/market-data/types';
import BigNumber from 'bignumber.js';
import Sparkline from '@/libs/sparkline';
import { EvmNetwork } from '@/providers/ethereum/types/evm-network';

interface IProps {
  network: EvmNetwork;
  address: string;
}

const emits = defineEmits<{
  (e: 'update:close'): void;
  (e: 'update:token-added', asset: AssetsType): void;
}>();

const props = defineProps<IProps>();

const tokensState = new TokensState();

const contractAddress = ref<string>();
const tokenInfo = ref<CustomErc20Token>();
const accountBalance = ref<string>();
const notTokenAddress = ref(false);
const isLookingUp = ref(false);
const market = ref<CoinGeckoTokenMarket>();

const isValidAddress = computed(() => {
  if (contractAddress.value) {
    return props.network.isAddress(contractAddress.value);
  }

  return false;
});

watch([contractAddress, props], async () => {
  notTokenAddress.value = false;
  tokenInfo.value = undefined;
  accountBalance.value = undefined;

  if (!props.network.customTokens) {
    close();
  }

  if (isValidAddress.value) {
    isLookingUp.value = true;
    try {
      await lookUpToken();
    } finally {
      isLookingUp.value = false;
    }
  }
});

// Reads the token at the address: name, icon, market data and balance.
const lookUpToken = async () => {
  const api = (await props.network.api()) as API;

  const info = await api.getTokenInfo(contractAddress.value!.toLowerCase());

  if (info.name !== 'Unknown') {
    let icon = props.network.icon;
    let coingeckoID: string | undefined;

    const marketData = new MarketData();

    const coingeckoInfo = await marketData.getMarketInfoByContracts(
      [contractAddress.value!.toLowerCase()],
      props.network.coingeckoPlatform!,
    );

    const contractInfo = coingeckoInfo[contractAddress.value!.toLowerCase()];

    if (contractInfo) {
      market.value = contractInfo;
      icon = contractInfo.image;
      coingeckoID = contractInfo.id;
    }

    if (props.address !== '') {
      const erc20Token = new Erc20Token({
        name: info.name,
        symbol: info.symbol,
        decimals: info.decimals,
        icon,
        contract: contractAddress.value!.toLowerCase(),
        coingeckoID,
      });

      try {
        const balance = await erc20Token.getLatestUserBalance(
          api,
          props.address,
        );
        accountBalance.value = balance;
      } catch {
        // Don't set balance
      }
    }

    tokenInfo.value = {
      address: contractAddress.value as `0x${string}`,
      icon,
      type: TokenType.ERC20,
      coingeckoID,
      ...info,
    };
  } else {
    notTokenAddress.value = true;
  }
};

// The account's balance of the token, '~' when it couldn't be read.
const balanceDisplay = computed(() =>
  accountBalance.value && tokenInfo.value
    ? formatFloatingPointValue(
        fromBase(accountBalance.value, tokenInfo.value.decimals),
      ).value
    : '~',
);

const close = () => {
  emits('update:close');
};

const addToken = async () => {
  if (isValidAddress.value && tokenInfo.value) {
    const inserted = await tokensState.addErc20Token(
      props.network.name,
      toRaw(tokenInfo.value),
    );

    if (inserted) {
      const balance = fromBase(
        accountBalance.value ?? '0',
        tokenInfo.value.decimals,
      );
      const balancef = formatFloatingPointValue(
        fromBase(accountBalance.value ?? '0', tokenInfo.value.decimals),
      ).value;
      const balanceUSD = market.value
        ? new BigNumber(balancef).times(market.value.current_price!).toNumber()
        : 0;
      const balanceUSDf = market.value
        ? new BigNumber(balancef).times(market.value.current_price!).toString()
        : '0';
      const value = market.value?.current_price!.toString() ?? '0';
      const sparkline = market.value
        ? new Sparkline(market.value?.sparkline_in_24h.price, 25).dataValues
        : '';
      const priceChangePercentage =
        market.value?.price_change_percentage_24h ?? 0;
      const icon = tokenInfo.value.icon;

      const newAsset: AssetsType = {
        name: tokenInfo.value.name,
        symbol: tokenInfo.value.symbol,
        balance,
        balancef,
        contract: tokenInfo.value.address,
        balanceUSD,
        balanceUSDf,
        value,
        valuef: formatFloatingPointValue(value).value,
        decimals: tokenInfo.value.decimals,
        sparkline,
        priceChangePercentage,
        icon,
      };

      emits('update:token-added', newAsset);
    }

    emits('update:close');
  }
};
</script>
