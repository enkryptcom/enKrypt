<template>
  <div>
    <div class="form__container">
      <send-address-input
        ref="addressInputFrom"
        :from="true"
        :value="addressFrom"
        :network="network as BitcoinNetwork"
        :disable-direct-input="true"
        @click="toggleSelectContactFrom(true)"
        @update:input-address="inputAddressFrom"
        @toggle:show-contacts="toggleSelectContactFrom"
      />

      <send-from-contacts-list
        :show-accounts="isOpenSelectContactFrom"
        :account-info="accountInfo"
        :address="addressFrom"
        :network="network"
        @selected:account="selectAccountFrom"
        @close="toggleSelectContactFrom"
      />

      <send-spark-address-input
        v-if="network.name === NetworkNames.Firo"
        ref="addressInputTo"
        title="To address"
        :value="addressTo"
        :network="network as BitcoinNetwork"
        @update:input-address="inputAddressTo"
        @toggle:show-contacts="toggleSelectContactTo"
      />
      <send-address-input
        v-else
        ref="addressInputTo"
        :value="addressTo"
        :network="network as BitcoinNetwork"
        @update:input-address="inputAddressTo"
        @toggle:show-contacts="toggleSelectContactTo"
      />

      <send-contacts-list
        :show-accounts="isOpenSelectContactTo"
        :account-info="accountInfo"
        :address="addressTo"
        :network="network"
        @selected:account="selectAccountTo"
        @update:paste-from-clipboard="pasteToAddress"
        @close="toggleSelectContactTo"
      />

      <send-token-select
        v-if="isSendToken"
        :token="selectedAsset"
        @update:toggle-token-select="toggleSelectToken"
      />

      <assets-select-list
        v-model="isOpenSelectToken"
        :is-send="true"
        :assets="accountAssets"
        :is-loading="props.isLoadingAssets"
        @update:select-asset="selectToken"
      />

      <send-nft-select
        v-if="!isSendToken"
        :item="selectedNft"
        :is-sending-disabled="false"
        @toggle-select="toggleSelectNft"
      />

      <nft-select-list
        v-if="!isSendToken"
        v-model="isOpenSelectNft"
        :address="addressFrom"
        :network="network"
        :selected-nft="paramNFTData"
        @select-nft="selectNFT"
      />

      <send-input-amount
        v-if="isSendToken"
        :strict-decimal="network.name === NetworkNames.Firo"
        :amount="amount"
        :show-max="showMax"
        :fiat-value="selectedAsset.price"
        :has-enough-balance="!nativeBalanceAfterTransaction.isNeg()"
        @paste="onAmountPaste"
        @update:input-amount="inputAmount"
        @update:input-set-max="setMaxValue"
      />
      <send-fee-select
        :in-swap="false"
        :exact="network.name === NetworkNames.Firo"
        :selected="selectedFee"
        :fee="gasCostValues[selectedFee]"
        @open-popup="toggleSelectFee"
      />

      <transaction-fee-view
        v-model="isOpenSelectFee"
        :fees="gasCostValues"
        :exact="network.name === NetworkNames.Firo"
        :selected="selectedFee"
        :is-header="true"
        @gas-type-changed="selectFee"
      />

      <send-alert
        v-show="
          changeBelowDust ||
          nativeBalanceAfterTransaction.isNeg() ||
          (Number(sendAmount) < (props.network as BitcoinNetwork).dust &&
            Number(sendAmount) > 0)
        "
        :native-symbol="network.name"
        :price="selectedAsset.price || '0'"
        :is-balance-zero="UTXOBalance.isZero()"
        :native-value="
          fromBase(
            nativeBalanceAfterTransaction.abs().toString(),
            network.decimals,
          )
        "
        :decimals="network.decimals"
        :below-dust="Number(sendAmount) < network.dust"
        :change-below-dust="changeBelowDust"
        :dust="(props.network as BitcoinNetwork).dust.toString()"
        :not-enough="nativeBalanceAfterTransaction.isNeg()"
      />
    </div>

    <div class="send-transaction__buttons">
      <div class="send-transaction__buttons-cancel">
        <base-button title="Cancel" :click="close" :no-background="true" />
      </div>
      <div class="send-transaction__buttons-send">
        <base-button
          :title="sendButtonTitle"
          :click="
            !isAddress(addressTo, network.networkInfo)
              ? sendSparkAction
              : sendAction
          "
          :disabled="!isInputsValid || isUtxosLoading"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import PublicKeyRing from '@/libs/keyring/public-keyring';
import { trackSendEvents } from '@/libs/metrics';
import { SendEventType } from '@/libs/metrics/types';
import getUiPath from '@/libs/utils/get-ui-path';
import {
  formatFloatingPointValue,
  isNumericPositive,
} from '@/libs/utils/number-formatter';
import BitcoinAPI from '@/providers/bitcoin/libs/api';
import {
  getGasCostValues,
  getTxInfo as getBTCTxInfo,
  isAddress,
  isDustChange,
  isSparkAddress,
} from '@/providers/bitcoin/libs/utils';
import { HaskoinUnspentType } from '@/providers/bitcoin/types';
import { BitcoinNetwork } from '@/providers/bitcoin/types/bitcoin-network';
import { BTCToken } from '@/providers/bitcoin/types/btc-token';
import SendAlert from '@/providers/bitcoin/ui/send-transaction/components/send-alert.vue';
import { defaultGasCostVals } from '@/providers/common/libs/default-vals';
import { GasFeeType, GasPriceTypes } from '@/providers/common/types';
import NftSelectList from '@/providers/common/ui/send-transaction/nft-select-list/index.vue';
import SendContactsList from '@/providers/common/ui/send-transaction/send-contacts-list.vue';
import SendFeeSelect from '@/providers/common/ui/send-transaction/send-fee-select.vue';
import SendFromContactsList from '@/providers/common/ui/send-transaction/send-from-contacts-list.vue';
import SendInputAmount from '@/providers/common/ui/send-transaction/send-input-amount.vue';
import SendNftSelect from '@/providers/common/ui/send-transaction/send-nft-select.vue';
import AssetsSelectList from '@action/views/assets-select-list/index.vue';
import { NFTItem, NFTItemWithCollectionName, NFTType } from '@/types/nft';
import { ProviderName } from '@/types/provider';
import { routes as RouterNames } from '@/ui/action/router';
import { AccountsHeaderData } from '@/ui/action/types/account';
import BaseButton from '@action/components/base-button/index.vue';
import TransactionFeeView from '@action/views/transaction-fee/index.vue';
import { fromBase, isValidDecimals, toBase } from '@enkryptcom/utils';
import BigNumber from 'bignumber.js';
import { computed, onMounted, PropType, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { toBN } from 'web3-utils';
import Browser from 'webextension-polyfill';
import { calculateSizeBasedOnType, estimateMintFee } from '../../libs/tx-size';
import { VerifyTransactionParams } from '../../types';
import SendAddressInput from '../components/send-address-input.vue';
import SendSparkAddressInput from '../components/send-spark-address-input.vue';
import SendTokenSelect from '../components/send-token-select.vue';
import RecentlySentAddressesState from '@/libs/recently-sent-addresses';
import { NetworkNames } from '@enkryptcom/types/dist';

const route = useRoute();
const router = useRouter();

const props = defineProps({
  network: {
    type: Object as PropType<BitcoinNetwork>,
    default: () => ({}),
  },
  accountInfo: {
    type: Object as PropType<AccountsHeaderData>,
    default: () => ({}),
  },
  isSendToken: {
    type: Boolean,
    default: () => false,
  },
  isLoadingAssets: {
    type: Boolean,
  },
});
const loadingAsset = new BTCToken({
  icon: props.network.icon,
  symbol: 'Loading',
  balance: '0',
  price: '0',
  name: 'loading',
  decimals: props.network.decimals,
});

const emit = defineEmits<{
  (e: 'update:isLoadingAssets', value: boolean): void;
}>();

const addressInputTo = ref();
const selected: string = route.params.id as string;
const paramNFTData: NFTItem = JSON.parse(
  route.params.tokenData ? (route.params.tokenData as string) : '{}',
) as NFTItem;
const selectedAsset = ref<BTCToken>(loadingAsset);
const accountAssets = ref<BTCToken[]>([]);
const amount = ref<string>('');
const accountUTXOs = ref<HaskoinUnspentType[]>([]);
const isOpenSelectNft = ref(false);
const isOpenSelectToken = ref(false);

const sendAmount = computed(() => amount.value || '0');

const isMaxSelected = ref<boolean>(false);
const isUtxosLoading = ref<boolean>(true);
const selectedFee = ref<GasPriceTypes>(GasPriceTypes.REGULAR);
const gasCostValues = ref<GasFeeType>(defaultGasCostVals);
const addressFrom = ref<string>(
  props.accountInfo.selectedAccount?.address ?? '',
);
const addressTo = ref<string>('');
const isSparkAddressTo = ref(false);

const showMax = computed(() => {
  return true;
});

onMounted(async () => {
  trackSendEvents(SendEventType.SendOpen, { network: props.network.name });
  setBaseCosts();
});

const nativeBalanceAfterTransaction = computed(() => {
  if (!isNumericPositive(sendAmount.value)) {
    return toBN(0);
  }

  if (
    selectedAsset.value &&
    isValidDecimals(sendAmount.value, selectedAsset.value.decimals!)
  ) {
    return UTXOBalance.value.sub(
      toBN(toBase(sendAmount.value ?? '0', selectedAsset.value.decimals!)).add(
        toBN(
          toBase(
            gasCostValues.value[selectedFee.value].nativeValue,
            selectedAsset.value.decimals!,
          ),
        ),
      ),
    );
  }
  return toBN(0);
});

const changeBelowDust = computed(
  () =>
    props.network.name === NetworkNames.Firo &&
    !isSparkAddressTo.value &&
    isDustChange(nativeBalanceAfterTransaction.value, props.network),
);

const typedMintAmount = computed(() => {
  if (!isSparkAddressTo.value || isMaxSelected.value) return;
  const value = new BigNumber(sendAmount.value).shiftedBy(
    props.network.decimals,
  );
  return value.isInteger() ? value.toNumber() : 0;
});

const calculateTransactionFees = () => {
  const sizeOrFee = isSparkAddressTo.value
    ? estimateMintFee(
        accountUTXOs.value.length,
        typedMintAmount.value === undefined
          ? 0
          : UTXOBalance.value.toNumber() - typedMintAmount.value,
        Number(toBase(props.network.dust.toString(), props.network.decimals)),
      )
    : Math.ceil(
        calculateSizeBasedOnType(
          accountUTXOs.value.length + (props.isSendToken ? 0 : 1),
          2,
          props.network.networkInfo.paymentType,
        ),
      );
  const nativeVal = selectedAsset.value.price || '0';
  return getGasCostValues(
    props.network as BitcoinNetwork,
    sizeOrFee,
    nativeVal,
    props.network.decimals,
    props.network.currencyName,
  );
};

let latestRequest = 0;
const costLoadFailed = ref(false);

const setBaseCosts = async (reloadAccount = true) => {
  const request = ++latestRequest;
  isUtxosLoading.value = true;
  costLoadFailed.value = false;
  try {
    if (reloadAccount) {
      const address = addressFrom.value;
      accountUTXOs.value = [];
      accountAssets.value = [];
      gasCostValues.value = defaultGasCostVals;
      const [, inputs] = await Promise.all([
        fetchAssets(address, request),
        fetchUTXOs(address),
      ]);
      if (request !== latestRequest) return;
      accountUTXOs.value = inputs;
    }

    const fees = await calculateTransactionFees();
    if (request === latestRequest) gasCostValues.value = fees;
  } catch {
    if (request === latestRequest) costLoadFailed.value = true;
  } finally {
    if (request === latestRequest) isUtxosLoading.value = false;
  }
};

const setTransactionFees = () => {
  // A pending sender request will quote the current destination and amount.
  if (accountUTXOs.value.length) setBaseCosts(false);
};

watch([isSparkAddressTo, typedMintAmount], setTransactionFees);

watch(gasCostValues, () => {
  if (isMaxSelected.value) setMaxValue();
});

const fetchUTXOs = async (address: string) => {
  const api = (await props.network.api()) as BitcoinAPI;
  return api.getUTXOs(address);
};

const fetchAssets = (address: string, request: number) => {
  selectedAsset.value = loadingAsset;
  emit('update:isLoadingAssets', true);
  return props.network
    .getAllTokens(address)
    .then(allAssets => {
      if (request !== latestRequest) return;
      accountAssets.value = allAssets as BTCToken[];
      selectedAsset.value = allAssets[0] as BTCToken;
    })
    .finally(() => {
      if (request === latestRequest) {
        emit('update:isLoadingAssets', false);
      }
    });
};

const toggleSelectToken = () => {
  isOpenSelectToken.value = !isOpenSelectToken.value;
};

const selectToken = (token: BTCToken) => {
  selectedAsset.value = token;
  isOpenSelectToken.value = false;
};

const sendButtonTitle = computed(() => {
  if (costLoadFailed.value) return 'Unable to load balance or fee';
  let title = 'Send';
  if (parseInt(sendAmount.value) > 0)
    title =
      'Send ' +
      formatFloatingPointValue(sendAmount.value).value +
      ' ' +
      selectedAsset.value?.symbol!.toUpperCase();
  if (isUtxosLoading.value) title = 'Loading UTXOBalance...';
  return title;
});

watch(addressTo, async newAddress => {
  isSparkAddressTo.value = false;
  if (!newAddress || props.network.name !== NetworkNames.Firo) return;
  const valid = await isSparkAddress(newAddress);
  if (addressTo.value === newAddress) isSparkAddressTo.value = valid;
});

const isInputsValid = computed<boolean>(() => {
  if (costLoadFailed.value || changeBelowDust.value) return false;
  if (
    !addressTo.value ||
    (!isSparkAddressTo.value &&
      !isAddress(addressTo.value, (props.network as BitcoinNetwork).networkInfo))
  )
    return false;
  if (
    props.isSendToken &&
    !isValidDecimals(sendAmount.value, selectedAsset.value.decimals!)
  ) {
    return false;
  }
  if (!props.isSendToken && !selectedNft.value.id) {
    return false;
  }
  if (
    Number(sendAmount.value) < (props.network as BitcoinNetwork).dust &&
    props.isSendToken
  )
    return false;

  const sendAmountBigNumber = new BigNumber(sendAmount.value);
  if (sendAmountBigNumber.isNaN()) return false;
  if (sendAmountBigNumber.gt(assetMaxValue.value)) return false;
  return true;
});

watch([addressFrom], () => {
  if (addressFrom.value) {
    setBaseCosts();
  }
});

const isOpenSelectContactFrom = ref<boolean>(false);
const isOpenSelectContactTo = ref<boolean>(false);

const isOpenSelectFee = ref<boolean>(false);

const selectedNft = ref<NFTItemWithCollectionName>({
  id: '',
  contract: '',
  image: '',
  name: 'Loading',
  url: '',
  collectionName: '',
  type: NFTType.Ordinals,
});

const close = () => {
  trackSendEvents(SendEventType.SendDecline, {
    network: props.network.name,
  });
  router.go(-1);
};

const UTXOBalance = computed(() => {
  return toBN(accountUTXOs.value.reduce((a, c) => a + c.value, 0));
});

const assetMaxValue = computed(() => {
  return fromBase(
    UTXOBalance.value
      .sub(
        toBN(
          toBase(
            gasCostValues.value[selectedFee.value].nativeValue,
            selectedAsset.value.decimals!,
          ),
        ),
      )
      .toString(),
    selectedAsset.value.decimals!,
  );
});

const setMaxValue = () => {
  isMaxSelected.value = true;
  amount.value =
    parseFloat(assetMaxValue.value) < 0 ? '0' : assetMaxValue.value;
};
const inputAddressFrom = (text: string) => {
  addressFrom.value = text;
};

const inputAddressTo = (text: string) => {
  addressTo.value = text;
};

const toggleSelectContactFrom = (open: boolean) => {
  isOpenSelectContactFrom.value = open;
};

const toggleSelectContactTo = (open: boolean) => {
  isOpenSelectContactTo.value = open;
};

const pasteToAddress = async () => {
  if (addressInputTo.value) {
    await addressInputTo.value.pasteFromClipboard();
  }
  toggleSelectContactTo(false);
};

const selectAccountFrom = (account: string) => {
  addressFrom.value = account;
  isOpenSelectContactFrom.value = false;
};

const selectAccountTo = (account: string) => {
  addressTo.value = props.network.displayAddress(account);
  isOpenSelectContactTo.value = false;
};

const inputAmount = (inputAmount: string) => {
  if (inputAmount === '') {
    inputAmount = '0';
  }
  const inputAmountBn = new BigNumber(inputAmount);
  isMaxSelected.value = false;
  amount.value = inputAmountBn.lt(0) ? '0' : inputAmount;
};

const onAmountPaste = ($event: ClipboardEvent) => {
  if (props.network.name !== NetworkNames.Firo) return;
  const pasted = $event.clipboardData?.getData('text') ?? '';
  const target = $event.target as HTMLInputElement;
  const newValue =
    target.value.slice(0, target.selectionStart ?? target.value.length) +
    pasted +
    target.value.slice(target.selectionEnd ?? target.value.length);
  if (!/^\d*\.?\d*$/.test(newValue)) $event.preventDefault();
};

const toggleSelectFee = () => {
  isOpenSelectFee.value = !isOpenSelectFee.value;
};

const selectFee = (type: GasPriceTypes) => {
  selectedFee.value = type;
  isOpenSelectFee.value = false;
  if (isMaxSelected.value) setMaxValue();
};

const toggleSelectNft = (open: boolean) => {
  isOpenSelectNft.value = open;
};

const selectNFT = (item: NFTItemWithCollectionName) => {
  selectedNft.value = item;
  isOpenSelectNft.value = false;
};

const sendSparkAction = async () => {
  const request = latestRequest;
  const keyring = new PublicKeyRing();
  const fromAccountInfo = await keyring.getAccount(addressFrom.value);
  if (request !== latestRequest) return;
  const toAmount = toBN(toBase(sendAmount.value, selectedAsset.value.decimals));

  router.push({
    name: RouterNames.verifySendToSpark.name,
    query: {
      id: selected,
      txData: Buffer.from(
        JSON.stringify({
          toToken: {
            amount: toAmount.toString(),
            decimals: selectedAsset.value.decimals!,
            icon: selectedAsset.value.icon as string,
            symbol: selectedAsset.value.symbol,
            valueUSD: new BigNumber(selectedAsset.value.price || '0')
              .times(sendAmount.value)
              .toString(),
            name: selectedAsset.value.name,
            price: selectedAsset.value.price || '0',
          },
          fromAddress: fromAccountInfo.address,
          fromAddressName: fromAccountInfo.name,
          gasFee: gasCostValues.value[selectedFee.value],
          gasPriceType: selectedFee.value,
          isMax: isMaxSelected.value,
          toAddress: addressTo.value,
        }),
        'utf8',
      ).toString('base64'),
    },
  });
};

const recentlySentAddresses = new RecentlySentAddressesState();

const sendAction = async () => {
  // Firo's asynchronous account lookup must keep the payment and fee bound
  // to the same review. Other Bitcoin flows retain their existing behavior.
  const review =
    props.network.name === NetworkNames.Firo
      ? {
          request: latestRequest,
          amount: sendAmount.value,
          toAddress: addressTo.value,
          gasPriceType: selectedFee.value,
          gasFee: gasCostValues.value[selectedFee.value],
          isSendToken: props.isSendToken,
        }
      : undefined;
  const isCurrent = () =>
    !review ||
    (review.request === latestRequest &&
      isInputsValid.value &&
      review.amount === sendAmount.value &&
      review.toAddress === addressTo.value &&
      review.gasPriceType === selectedFee.value &&
      review.gasFee === gasCostValues.value[selectedFee.value] &&
      review.isSendToken === props.isSendToken);

  await recentlySentAddresses.addRecentlySentAddress(
    props.network,
    review?.toAddress ?? addressTo.value,
  );

  const keyring = new PublicKeyRing();
  const fromAccountInfo = await keyring.getAccount(addressFrom.value);
  if (!isCurrent()) return;
  const currentFee = toBN(
    toBase(
      (review?.gasFee ?? gasCostValues.value[selectedFee.value]).nativeValue,
      selectedAsset.value.decimals,
    ),
  );
  let txInfo = getBTCTxInfo(accountUTXOs.value);
  let toAmount = toBN(
    toBase(review?.amount ?? sendAmount.value, selectedAsset.value.decimals),
  );

  if (props.isSendToken) {
    txInfo.outputs.push({
      address: review?.toAddress ?? addressTo.value,
      value: toAmount.toNumber(),
    });
  } else {
    const api = (await props.network.api()) as BitcoinAPI;
    const [txid, index] = selectedNft.value.id.split(':');
    const ordinalTx = await api.getTransactionStatus(txid);
    const ordinalOutput = ordinalTx!.outputs[parseInt(index)];
    txInfo = getBTCTxInfo(accountUTXOs.value, {
      address: ordinalOutput.address,
      block: {
        height: ordinalTx!.blockNumber,
        position: -1, // not needed
      },
      index: parseInt(index),
      pkscript: ordinalOutput.pkscript,
      txid,
      value: ordinalOutput.value,
    });
    toAmount = toBN(ordinalOutput.value);
    txInfo.outputs.push({
      address: addressTo.value,
      value: ordinalOutput.value,
    });
  }
  const remainder = UTXOBalance.value.sub(toAmount).sub(currentFee);
  if (
    review &&
    (remainder.isNeg() || isDustChange(remainder, props.network))
  )
    return;
  if (remainder.gtn(0)) {
    txInfo.outputs.push({
      address: props.network.displayAddress(addressFrom.value),
      value: remainder.toNumber(),
    });
  }

  const txVerifyInfo: VerifyTransactionParams = {
    TxInfo: JSON.stringify(txInfo),
    isNFT: !props.isSendToken,
    NFTData: !props.isSendToken ? selectedNft.value : undefined,
    toToken: {
      amount: toAmount.toString(),
      decimals: selectedAsset.value.decimals!,
      icon: selectedAsset.value.icon as string,
      symbol: selectedAsset.value.symbol,
      valueUSD: new BigNumber(selectedAsset.value.price || '0')
        .times(review?.amount ?? sendAmount.value)
        .toString(),
      name: selectedAsset.value.name,
      price: selectedAsset.value.price || '0',
    },
    fromAddress: fromAccountInfo.address,
    fromAddressName: fromAccountInfo.name,
    gasFee: review?.gasFee ?? gasCostValues.value[selectedFee.value],
    gasPriceType: review?.gasPriceType ?? selectedFee.value,
    toAddress: review?.toAddress ?? addressTo.value,
  };

  const routedRoute = router.resolve({
    name: RouterNames.verify.name,
    query: {
      id: selected,
      txData: Buffer.from(JSON.stringify(txVerifyInfo), 'utf8').toString(
        'base64',
      ),
    },
  });

  if (fromAccountInfo.isHardware) {
    await Browser.windows.create({
      url: Browser.runtime.getURL(
        getUiPath(
          `btc-hw-verify?id=${routedRoute.query.id}&txData=${routedRoute.query.txData}`,
          ProviderName.bitcoin,
        ),
      ),
      type: 'popup',
      focused: true,
      height: 600,
      width: 460,
    });
    window.close();
  } else {
    router.push(routedRoute);
  }
};
</script>

<style lang="less" scoped>
@import '@action/styles/theme.less';
@import '@action/styles/custom-scroll.less';

.form__container {
  display: flex;
  flex-direction: column;
  position: relative;

  :deep(.send-from-contacts-list__wrap) {
    top: 64px;
  }

  :deep(.send-contacts-list__wrap) {
    top: 156px;
  }

  &-send-input {
    display: flex;
    flex-direction: column;
    gap: 8px;

    &-toggle {
      display: flex;
      align-items: center;
      gap: 4px;
      margin: 0 auto;

      button {
        outline: none;
        border: 1px solid @primaryLabel;
        padding: 4px 8px;
        box-sizing: border-box;
        display: block;
        background: @white07;
        border-radius: 6px;
        text-decoration: none;
        font-style: normal;
        font-weight: 500;
        font-size: 11px;
        line-height: 16px;
        letter-spacing: 1.5px;
        text-transform: uppercase;
        color: @primaryLabel;
        display: flex;
        justify-content: flex-start;
        align-items: center;
        flex-direction: row;
        cursor: pointer;
        transition: opacity 300ms ease-in-out;
      }

      &-active {
        border: 1px solid @white07 !important;
        background-color: @black !important;
        color: @white07 !important;
      }
    }
  }
}

.send-transaction {
  &__buttons {
    position: absolute;
    left: 0;
    bottom: 0;
    padding: 16px 24px 24px 24px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-direction: row;
    width: 100%;
    box-sizing: border-box;
    gap: 12px;
    z-index: 10;
    background: @white;

    &-cancel {
      flex: 1;
      min-width: 0;

      :deep(.base-button) {
        border: 1.5px solid rgba(0, 0, 0, 0.1);
        border-radius: 12px;
        font-weight: 600;
        transition: all 200ms ease-in-out;

        &:hover {
          border-color: rgba(0, 0, 0, 0.2);
          background: rgba(0, 0, 0, 0.02);
        }
      }
    }

    &-send {
      flex: 1.3;
      min-width: 0;

      :deep(.base-button) {
        border-radius: 12px;
        font-weight: 600;
        box-shadow: 0 4px 12px rgba(98, 126, 234, 0.3);
        transition: all 200ms ease-in-out;

        &:hover:not(:disabled) {
          transform: translateY(-1px);
          box-shadow: 0 6px 16px rgba(98, 126, 234, 0.4);
        }

        &:active:not(:disabled) {
          transform: translateY(0);
        }

        &:disabled {
          background: #e2e8f0;
          box-shadow: none;
        }
      }
    }
  }
}
p {
  font-weight: 400;
  font-size: 14px;
  line-height: 20px;
  letter-spacing: 0.25px;
  color: @error;
  margin: 0;
}
</style>
