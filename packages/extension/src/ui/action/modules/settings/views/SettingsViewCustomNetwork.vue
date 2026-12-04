<template>
  <!-- Settings → Other networks → Custom network. Entering an RPC URL looks up
       its chain ID and fills in the name and symbol when the chain is known. -->
  <form class="flex flex-col gap-4" @submit.prevent="submit">
    <AppInput
      :model-value="rpcURL"
      label="New RPC URL"
      placeholder="https://"
      surface="alternative"
      :error-message="rpcInvalid ? 'Enter a working RPC URL' : undefined"
      :feedback="
        isCheckingRpc
          ? { type: 'text', message: 'Checking the RPC…' }
          : undefined
      "
      @update:model-value="rpcURLChanged"
    />
    <AppInput
      :model-value="name"
      label="Network name"
      surface="alternative"
      :error-message="nameInvalid ? 'Enter a network name' : undefined"
      @update:model-value="nameChanged"
    />
    <div class="grid grid-cols-2 gap-3">
      <AppInput
        :model-value="chainID"
        label="Chain ID"
        placeholder="0"
        surface="alternative"
        :error-message="chainIDInvalid ? 'Use a whole number' : undefined"
        @update:model-value="chainIDChanged"
      />
      <AppInput
        :model-value="symbol"
        label="Currency symbol"
        surface="alternative"
        :error-message="symbolInvalid ? 'Enter a symbol' : undefined"
        @update:model-value="symbolChanged"
      />
    </div>
    <AppInput
      :model-value="blockURL"
      label="Block explorer URL (optional)"
      placeholder="https://"
      surface="alternative"
      :error-message="blockURLInvalid ? 'Enter a valid URL' : undefined"
      @update:model-value="blockURLChanged"
    />

    <p v-if="submitError" class="text-text-sm text-text-error">
      {{ submitError }}
    </p>

    <AppBtn
      type="primary"
      surface="alternative"
      class="mt-2 w-full"
      :disabled="!isValid"
      :is-loading="isSaving"
      @click="submit"
    >
      Add network
    </AppBtn>
  </form>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import Web3 from 'web3-eth';
import { toHex } from 'web3-utils';
import AppBtn from '@common/components/buttons/AppBtn.vue';
import AppInput from '@common/components/input/AppInput.vue';
import { CustomEvmNetworkOptions } from '@/providers/ethereum/types/custom-evm-network';
import CustomNetworksState from '@/libs/custom-networks-state';
import { trackNetwork } from '@/libs/metrics';
import { NetworkChangeEvents } from '@/libs/metrics/types';
import { useNetworksStore } from '@action/store/networks-store';

interface NetworkConfigItem {
  name: string;
  chainId: number;
  nativeCurrency: { name: string; symbol: string; decimals: number };
}

const emit = defineEmits<{
  /** The network was added; Settings goes back to the networks list. */
  (e: 'done'): void;
}>();

const customNetworksState = new CustomNetworksState();
const networksStore = useNetworksStore();

const name = ref('');
const nameInvalid = ref(false);
const rpcURL = ref('');
const rpcInvalid = ref(false);
const isCheckingRpc = ref(false);
const chainID = ref('');
const chainIDInvalid = ref(false);
const symbol = ref('');
const symbolInvalid = ref(false);
const blockURL = ref('');
const blockURLInvalid = ref(false);
const isSaving = ref(false);
const submitError = ref('');

const isValid = computed(
  () =>
    !!name.value.trim() &&
    !nameInvalid.value &&
    !!rpcURL.value &&
    !rpcInvalid.value &&
    !isCheckingRpc.value &&
    !!chainID.value &&
    !chainIDInvalid.value &&
    !!symbol.value.trim() &&
    !symbolInvalid.value &&
    !blockURLInvalid.value &&
    !isSaving.value,
);

// Known chains, to prefill name + symbol from the RPC's chain ID.
const networkConfigs = ref<NetworkConfigItem[]>([]);
onMounted(async () => {
  try {
    const res = await fetch('https://chainid.network/chains.json');
    networkConfigs.value = (await res.json()) as NetworkConfigItem[];
  } catch (e) {
    console.error('Failed to load chain list', e);
  }
});

const nameChanged = (value = '') => {
  name.value = value;
  nameInvalid.value = !value.trim();
};

const rpcURLChanged = async (value = '') => {
  rpcURL.value = value;
  isCheckingRpc.value = true;
  try {
    new URL(value);
    const id = await new Web3(value).getChainId();
    // Ignore a stale answer if the URL changed while it ran.
    if (value !== rpcURL.value) return;
    rpcInvalid.value = false;
    const known = networkConfigs.value.find(net => net.chainId === id);
    if (known) {
      nameChanged(known.name);
      symbolChanged(known.nativeCurrency.symbol);
    }
    chainIDChanged(id.toString());
  } catch {
    if (value === rpcURL.value) rpcInvalid.value = true;
  } finally {
    if (value === rpcURL.value) isCheckingRpc.value = false;
  }
};

const symbolChanged = (value = '') => {
  symbol.value = value;
  symbolInvalid.value = !value.trim();
};

const chainIDChanged = (value = '') => {
  chainID.value = value;
  const trimmed = value.trim();
  chainIDInvalid.value =
    !trimmed || isNaN(Number(trimmed)) || trimmed.includes('.');
};

const blockURLChanged = (value = '') => {
  blockURL.value = value;
  if (!value.trim()) {
    blockURLInvalid.value = false;
    return;
  }
  try {
    new URL(value);
    blockURLInvalid.value = false;
  } catch {
    blockURLInvalid.value = true;
  }
};

const submit = async () => {
  if (!isValid.value) return;
  isSaving.value = true;
  submitError.value = '';

  let blockExplorerAddr: string | undefined;
  let blockExplorerTX: string | undefined;
  if (blockURL.value.trim()) {
    const base = blockURL.value.endsWith('/')
      ? blockURL.value
      : `${blockURL.value}/`;
    blockExplorerAddr = `${base}address/[[address]]`;
    blockExplorerTX = `${base}tx/[[txHash]]`;
  }

  const options: CustomEvmNetworkOptions = {
    name: name.value.trim().split(' ').join(''),
    name_long: name.value,
    currencyName: symbol.value,
    currencyNameLong: name.value,
    chainID: toHex(chainID.value) as `0x${string}`,
    node: rpcURL.value,
    blockExplorerAddr,
    blockExplorerTX,
  };

  try {
    await customNetworksState.addCustomNetwork(options);
    await networksStore.setIsPinnedNetwork(options.name, true);
    trackNetwork(NetworkChangeEvents.NetworkCustomNetworkAdded, {
      customRpcUrl: options.node,
      customNetworkName: options.name,
      customNetworkNameLong: options.name_long,
      customChainId: options.chainID,
      customNetworkCurrency: options.currencyName,
      customNetworkCurrencyLong: options.currencyNameLong,
      customBlockExplorerUrlTx: options.blockExplorerTX,
      customBlockExplorerUrlAddr: options.blockExplorerAddr,
    });
    emit('done');
  } catch (e) {
    console.error('Failed to add the network', e);
    submitError.value = `Couldn't add the network: ${
      e instanceof Error ? e.message : 'Something went wrong'
    }`;
  } finally {
    isSaving.value = false;
  }
};
</script>
