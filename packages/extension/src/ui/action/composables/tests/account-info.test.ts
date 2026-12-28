import { expect, it, vi } from 'vitest';
import { nextTick, ref } from 'vue';
import type { BaseNetwork } from '@/types/base-network';
import type { AccountsHeaderData } from '../../types/account';
import accountInfo from '../account-info';

const { getTokenValue, getMarketData } = vi.hoisted(() => ({
  getTokenValue: vi.fn(),
  getMarketData: vi.fn(),
}));
vi.mock('../../utils/filters', () => ({
  formatFloatingPointValue: (value: string) => ({ value }),
}));
vi.mock('@/libs/market-data', () => ({
  default: class {
    getTokenValue = getTokenValue;
    getMarketData = getMarketData;
  },
}));

it('ignores late account prices and refreshes equal balances on network change', async () => {
  const network = ref({ coingeckoID: 'btc' } as BaseNetwork);
  const accounts = [{ address: 'A' }, { address: 'B' }];
  const header = ref({
    activeAccounts: accounts,
    activeBalances: ['5', '23'],
    selectedAccount: accounts[0],
  } as AccountsHeaderData);
  let resolveOld!: (value: string) => void;
  getTokenValue
    .mockReturnValueOnce(new Promise<string>(resolve => (resolveOld = resolve)))
    .mockResolvedValueOnce('46')
    .mockResolvedValueOnce('69');
  getMarketData.mockResolvedValue([]);
  const { fiatAmount } = accountInfo(network, header);
  header.value.selectedAccount = header.value.activeAccounts[1]!;
  await nextTick();
  await vi.waitFor(() => expect(fiatAmount.value).toBe('46'));
  resolveOld('10');
  await Promise.resolve();
  expect(fiatAmount.value).toBe('46');
  network.value.coingeckoID = 'other';
  await vi.waitFor(() => expect(fiatAmount.value).toBe('69'));
});
