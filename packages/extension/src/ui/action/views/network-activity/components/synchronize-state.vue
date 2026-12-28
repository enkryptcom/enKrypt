<template>
  <component
    :is="isWindowPopup ? 'div' : AppDialog"
    v-model="model"
    is-centered
    width="320px"
  >
    <div
      :class="{
        'anonymize-state__container anonymize-state__container__popup':
          isWindowPopup,
      }"
    >
      <div class="anonymize-state">
        <div class="anonymize-state__wrap">
          <div v-if="isSyncFailed" class="anonymize-state__checks">
            Spark sync failed. Retrying automatically.
          </div>
          <div v-else class="anonymize-state__checks">
            <div class="anonymize-state__checks__item">
              <done-icon
                v-if="!isCoinSyncing"
                class="anonymize-state__checks__item__checked"
              />
              <info-icon
                v-else
                class="anonymize-state__checks__item__pending"
              />
              <span v-if="!isCoinSyncing">Coins synchronized</span>
              <span v-else>Coins synchronizing...</span>
            </div>
            <div class="anonymize-state__checks__item">
              <done-icon
                v-if="!isTagSyncing"
                class="anonymize-state__checks__item__checked"
              />
              <info-icon
                v-else
                class="anonymize-state__checks__item__pending"
              />
              <span v-if="!isTagSyncing">Tags synchronized</span>
              <span v-else>Tags synchronizing...</span>
            </div>

            <button
              :disabled="isAnonymizeBtnDisabled"
              v-if="network.name === NetworkNames.Firo && sparkAccount"
              class="btn__anonymize"
              @click="anonymizeFunds()"
            >
              Anonymize funds
            </button>
          </div>
        </div>
      </div>
    </div>
  </component>
</template>

<script setup lang="ts">
import AppDialog from '@action/components/app-dialog/index.vue';
import DoneIcon from '@action/icons/common/done_icon.vue';
import InfoIcon from '@action/icons/common/info-icon.vue';
import { computed, PropType } from 'vue';
import { AccountsHeaderData, SparkAccount } from '@action/types/account';
import { BitcoinNetwork } from '@/providers/bitcoin/types/bitcoin-network';
import { NetworkNames } from '@enkryptcom/types';
import { GasPriceTypes } from '@/providers/common/types';
import { routes as RouterNames } from '@/ui/action/router';
import { useRouter } from 'vue-router';

const props = defineProps({
  isSyncFailed: Boolean,
  isCoinSyncing: {
    type: Boolean,
    default: false,
  },
  isTagSyncing: {
    type: Boolean,
    default: false,
  },
  network: {
    type: Object as PropType<BitcoinNetwork>,
    default: () => ({}),
  },
  sparkAccount: {
    type: Object as PropType<SparkAccount | null>,
    default: () => {
      return {};
    },
  },
  accountInfo: {
    type: Object as PropType<AccountsHeaderData>,
    default: () => ({}),
  },
  cryptoAmount: {
    type: String,
    default: '0',
  },
  tokenPrice: {
    type: String,
    default: '0',
  },
  isWindowPopup: Boolean,
});

const model = defineModel<boolean>();

const router = useRouter();
const isAnonymizeBtnDisabled = computed(() => {
  return (
    props.isSyncFailed ||
    props.isCoinSyncing ||
    props.isTagSyncing ||
    Number(props.cryptoAmount) <= 0
  );
});

const anonymizeFunds = () => {
  const sender = props.accountInfo.selectedAccount;
  if (!sender || !props.sparkAccount || isAnonymizeBtnDisabled.value) return;

  // Use the same fee calculation and confirmation as a Max send to Spark.
  router.push({
    name: RouterNames.verifySendToSpark.name,
    query: {
      id: props.network.name,
      txData: Buffer.from(
        JSON.stringify({
          fromAddress: sender.address,
          fromAddressName: sender.name,
          toAddress: props.sparkAccount.defaultAddress,
          isMax: true,
          isAnonymize: true,
          gasPriceType: GasPriceTypes.REGULAR,
          toToken: {
            amount: '0',
            decimals: props.network.decimals,
            icon: props.network.icon,
            name: props.network.name_long,
            symbol: props.network.currencyName,
            price: props.tokenPrice,
          },
        }),
        'utf8',
      ).toString('base64'),
    },
  });
};
</script>

<style lang="less" scoped>
@import '@action/styles/theme.less';

.anonymize-state {
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  position: relative;
  display: flex;
  justify-content: center;
  align-items: center;
  flex-direction: row;

  &__container {
    width: 800px;
    height: 600px;
    background: rgba(0, 0, 0, 0.32);
    margin: 0;
    box-sizing: border-box;
    position: absolute;
    z-index: 101;
    top: 0;
    &__popup {
      left: -195px;
    }
  }

  &__wrap {
    position: relative;
    background: @white;
    width: 320px;
    height: 100%;
    box-shadow: 0px 0px 3px rgba(0, 0, 0, 0.16);
    border-radius: 12px;
    z-index: 102;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: space-between;
    padding: 36px 0 36px;
    gap: 10px;
  }

  &__checks {
    width: 100%;
    max-width: 150px;
    height: 60px;
    display: flex;
    flex-direction: column;
    gap: 8px;

    &__item {
      display: flex;
      align-items: center;
      gap: 4px;

      &__checked,
      &__pending {
        width: 20px;
        height: 20px;
      }
    }
  }
}

.btn__anonymize {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 6px 14px;
  outline: none;
  cursor: pointer;
  border-radius: 8px;
  border: 1px solid @darkBg;
  background: @buttonBg;
  transition: all 300ms ease-in-out;

  &:hover {
    background: @darkBg;
    border: 1px solid @orange01;
  }

  &:disabled {
    cursor: not-allowed;
    color: @black07;
    background: @gray01;
    border: 1px solid @gray01;
  }
}
</style>
