<template>
  <!-- The header owns the open state (`showDeposit` + `toggle:deposit`);
       `isOpen` bridges it to AppModal so Esc, backdrop and × all close it. -->
  <AppModal v-model="isOpen" :title="`Your ${network.name_long} address`">
    <div class="relative flex flex-col items-center pb-4 text-center">
      <AppAvatar
        type="cryptoAsset"
        size="m"
        :url="network.icon"
        :symbol="network.currencyName"
        class="mb-2"
      />
      <p class="mt-0 mb-6 text-text-base text-text-subtle">
        {{ depositCopy }}
      </p>

      <div
        class="mx-auto mb-6 box-border flex size-44 items-center justify-center rounded-2xl bg-white p-3.5 shadow-container"
      >
        <!-- White tile in both themes: the QR code needs a light background
             to scan. -->
        <qrcode-vue :value="qrValue" :size="150" level="H" />
      </div>

      <div class="flex w-full items-center gap-4 text-left">
        <AppAvatar
          type="account"
          size="m"
          :address="account.address"
          :url="network.identicon(displayAddress)"
        />

        <div class="min-w-0 flex-1">
          <h4 class="m-0 text-label-base text-text-default">
            {{ account.name }}
          </h4>
          <p class="m-0 break-all text-text-sm text-text-subtle">
            {{ displayAddress }}
          </p>
        </div>

        <AppBtn
          type="secondary"
          size="small"
          class="shrink-0"
          @click="copy(displayAddress)"
        >
          <template #leading>
            <AppIcon name="copy" size="xxs" />
          </template>
          Copy
        </AppBtn>
      </div>

      <notification
        v-if="isCopied"
        :hide="toggleNotification"
        text="Address copied"
        class="absolute bottom-4 left-1/2 -translate-x-1/2"
      />
    </div>
  </AppModal>
</template>

<script setup lang="ts">
import { PropType, ref, onMounted, computed } from 'vue';
import AppAvatar from '@common/components/avatar/AppAvatar.vue';
import AppBtn from '@common/components/buttons/AppBtn.vue';
import AppIcon from '@common/components/icon/AppIcon.vue';
import QrcodeVue from 'qrcode.vue';
import { EnkryptAccount } from '@enkryptcom/types';
import Notification from '@action/components/notification/index.vue';
import { ProviderName } from '@/types/provider';
import { BaseNetwork, SubNetworkOptions } from '@/types/base-network';
import DomainState from '@/libs/domain-state';
import AppModal from '@common/components/modal/AppModal.vue';

const isCopied = ref(false);
const subNetwork = ref<SubNetworkOptions | null>(null);
const props = defineProps({
  network: {
    type: Object as PropType<BaseNetwork>,
    default: () => ({}),
  },
  account: {
    type: Object as PropType<EnkryptAccount>,
    default: () => {
      return {};
    },
  },
  showDeposit: {
    type: Boolean,
    default: () => false,
  },
});
const emit = defineEmits<{
  (e: 'toggle:deposit'): void;
}>();
const copy = (address: string) => {
  navigator.clipboard.writeText(address);
  toggleNotification();
};

const toggleNotification = () => {
  isCopied.value = !isCopied.value;
};

onMounted(() => {
  if (props.network.subNetworks) {
    const domainState = new DomainState();
    domainState.getSelectedSubNetWork().then(id => {
      const subnet = props.network.subNetworks?.find(net => net.id === id);
      if (subnet) subNetwork.value = subnet;
    });
  }
});

/** The address in the network's own format (e.g. SS58 for Polkadot). */
const displayAddress = computed(() =>
  props.network.displayAddress(props.account.address),
);

// Kadena wallets expect the bare address; others take `provider:address`.
const qrValue = computed(() =>
  props.network.provider === ProviderName.kadena
    ? displayAddress.value
    : `${props.network.provider}:${displayAddress.value}`,
);

const depositCopy = computed(() => {
  if (subNetwork.value !== null)
    return `You can send ${props.network.currencyNameLong} to this address in ${subNetwork.value.name} using ${props.network.name_long} network.`;
  else
    return `You can send ${props.network.currencyNameLong} to this address using ${props.network.name_long} network.`;
});

const isOpen = computed({
  get: () => props.showDeposit,
  set: open => {
    if (open !== props.showDeposit) emit('toggle:deposit');
  },
});
</script>
