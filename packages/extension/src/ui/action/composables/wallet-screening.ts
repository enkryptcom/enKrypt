import { computed, ref } from 'vue';
import { isWalletRestricted } from '@/libs/utils/screening';

type ScreeningStatus = 'checking' | 'cleared' | 'restricted';

/**
 * Tracks the screening result of the currently selected address.
 *
 * Nothing is cleared until its own screening answer has arrived, so an action
 * gated on `isCleared` can't be taken while a check is still in flight.
 */
export const useWalletScreening = () => {
  const status = ref<ScreeningStatus>('checking');
  let selectedAddress = '';

  /** Screens the address and resolves to true when it is restricted. */
  const screenAddress = async (address: string): Promise<boolean> => {
    selectedAddress = address;
    status.value = 'checking';
    const restricted = await isWalletRestricted(address);
    // A slower answer for a previously selected address must not win.
    if (selectedAddress === address) {
      status.value = restricted ? 'restricted' : 'cleared';
    }
    return restricted;
  };

  return {
    isRestricted: computed(() => status.value === 'restricted'),
    isCleared: computed(() => status.value === 'cleared'),
    screenAddress,
  };
};
