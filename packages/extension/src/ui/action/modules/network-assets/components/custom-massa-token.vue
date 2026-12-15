<template>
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
        placeholder="Enter Massa contract address"
        surface="alternative"
        :error-message="
          contractAddress && !isValidAddress
            ? 'Enter a valid Massa contract address'
            : undefined
        "
        :submit-disabled="!isValidAddress || !tokenInfo"
        @enter="addToken"
      />

      <template v-if="isValidAddress && tokenInfo">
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
          description="Be sure to validate this is the Massa token you think it is! Anyone can create a token, even one pretending to be another popular token."
        />
      </template>

      <AppBanner
        v-else-if="isValidAddress && notTokenAddress"
        type="alert"
        surface="alternative"
        description="There is no Massa token deployed at this address. Make sure you have the right contract address and you are connected to the correct network."
      />
    </div>
  </AppModal>
</template>
<script setup lang="ts">
import { computed, ref, toRaw, watch } from 'vue';
import { fromBase } from '@enkryptcom/utils';
import AppModal from '@common/components/modal/AppModal.vue';
import AppInput from '@common/components/input/AppInput.vue';
import AppCell from '@common/components/cell/AppCell.vue';
import AppAvatar from '@common/components/avatar/AppAvatar.vue';
import AppBanner from '@common/components/banner/AppBanner.vue';
import { TokensState } from '@/libs/tokens-state';
import { CustomMassaToken, TokenType } from '@/libs/tokens-state/types';
import { AssetsType } from '@/types/provider';
import { formatFloatingPointValue } from '@/libs/utils/number-formatter';
import BigNumber from 'bignumber.js';
import { BaseNetwork } from '@/types/base-network';
import { MRC20 } from '@massalabs/massa-web3';
import MassaAPI from '@/providers/massa/libs/api';
import { MassaNetwork } from '@/providers/massa/networks/massa-base';

interface IProps {
  network: BaseNetwork;
  address: string;
}

const emits = defineEmits<{
  (e: 'update:close'): void;
  (e: 'update:token-added', asset: AssetsType): void;
}>();

const props = defineProps<IProps>();

const tokensState = new TokensState();

const contractAddress = ref<string>('');
const tokenInfo = ref<CustomMassaToken>();
const accountBalance = ref<string>();
const notTokenAddress = ref(false);

const isValidAddress = computed(() => {
  if (contractAddress.value) {
    return (props.network as MassaNetwork).isValidAddress(
      contractAddress.value,
    );
  }
  return false;
});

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

const fetchTokenInfo = async () => {
  if (!isValidAddress.value) {
    tokenInfo.value = undefined;
    accountBalance.value = undefined;
    notTokenAddress.value = false;
    return;
  }

  try {
    const api = (await props.network.api()) as MassaAPI;
    const mrc20 = new MRC20(api.provider, contractAddress.value);

    // Fetch token information
    const name = await mrc20.name();
    const symbol = await mrc20.symbol();
    const decimals = await mrc20.decimals();

    const tokenInfos: CustomMassaToken = {
      type: TokenType.ERC20,
      name,
      symbol,
      decimals,
      icon: props.network.icon,
      address: contractAddress.value as `AS${string}`,
    };

    tokenInfo.value = tokenInfos;

    // Get token balance
    try {
      const balance = await api.getBalanceMRC20(
        props.address,
        contractAddress.value,
      );
      accountBalance.value = balance;
    } catch {
      accountBalance.value = '0';
    }

    notTokenAddress.value = false;
  } catch (error) {
    console.error('Error fetching token info:', error);
    tokenInfo.value = undefined;
    accountBalance.value = undefined;
    notTokenAddress.value = true;
  }
};

const addToken = async () => {
  if (!tokenInfo.value) return;

  try {
    // Add token to state
    await tokensState.addErc20Token(props.network.name, toRaw(tokenInfo.value));

    // Create asset for UI
    const balanceFormatted = fromBase(
      accountBalance.value ?? '0',
      tokenInfo.value.decimals,
    );
    const balanceDisplayFormatted =
      formatFloatingPointValue(balanceFormatted).value;

    // For Massa tokens, we'll use default values since market data is not available
    const price = '0';
    const priceChangePercentage = 0;
    const sparklineData = '';

    const balanceUSD = new BigNumber(balanceDisplayFormatted)
      .times(price)
      .toNumber();
    const balanceUSDf = new BigNumber(balanceDisplayFormatted)
      .times(price)
      .toString();
    const priceFormatted = formatFloatingPointValue(price).value;

    const asset: AssetsType = {
      name: tokenInfo.value.name,
      symbol: tokenInfo.value.symbol,
      icon: tokenInfo.value.icon,
      balance: balanceFormatted,
      balancef: balanceDisplayFormatted,
      balanceUSD,
      balanceUSDf,
      value: price,
      valuef: priceFormatted,
      decimals: tokenInfo.value.decimals,
      sparkline: sparklineData,
      priceChangePercentage,
      contract: contractAddress.value,
    };

    emits('update:token-added', asset);
    close();
  } catch (error) {
    console.error('Error adding token:', error);
  }
};

watch(contractAddress, () => {
  fetchTokenInfo();
});
</script>
