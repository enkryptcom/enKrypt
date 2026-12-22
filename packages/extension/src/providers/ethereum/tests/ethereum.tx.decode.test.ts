import { describe, it, expect } from 'vitest';
import { decodeTx } from '../libs/transaction/decoder';
import { EvmNetwork } from '../types/evm-network';

const TOKEN_CONTRACT = '0x1000000000000000000000000000000000000001';
const RECIPIENT = '0x2000000000000000000000000000000000000002';
// transfer(RECIPIENT, 1000000000)
const TRANSFER_DATA =
  '0xa9059cbb0000000000000000000000002000000000000000000000000000000000000002000000000000000000000000000000000000000000000000000000003b9aca00';
// approve(RECIPIENT, 1000000000)
const APPROVE_DATA =
  '0x095ea7b30000000000000000000000002000000000000000000000000000000000000002000000000000000000000000000000000000000000000000000000003b9aca00';

// A network without a known token list, so token metadata comes from the node.
const network = {
  name: 'UnlistedTestNetwork',
  currencyName: 'ETH',
  decimals: 18,
  icon: '',
  coingeckoID: undefined,
  api: async () => ({
    getTokenInfo: async () => ({
      name: 'Mock Token',
      symbol: 'MOCK',
      decimals: 6,
    }),
  }),
} as unknown as EvmNetwork;

const decode = (value: string | undefined, data: string) =>
  decodeTx(
    {
      from: '0x3000000000000000000000000000000000000003',
      to: TOKEN_CONTRACT,
      chainId: '0x1',
      data: data as `0x${string}`,
      value: value as `0x${string}` | undefined,
    },
    network,
  );

describe('Ethereum transaction decoding', () => {
  it.each([undefined, '0x', '0x0', '0x00', '0x0000'])(
    'shows the token transfer when native value is zero encoded as %s',
    async value => {
      const decoded = await decode(value, TRANSFER_DATA);
      expect(decoded.tokenSymbol).toBe('MOCK');
      expect(decoded.tokenDecimals).toBe(6);
      expect(decoded.tokenValue).toBe('0x3b9aca00');
      expect(decoded.tokenTo).toBe(RECIPIENT);
    },
  );

  it.each(['0x0', '0x00', '0x0000'])(
    'reports a zero amount for a token approval when native value is %s',
    async value => {
      const decoded = await decode(value, APPROVE_DATA);
      expect(decoded.tokenSymbol).toBe('MOCK');
      expect(decoded.tokenValue).toBe('0x0');
    },
  );

  it.each([
    ['0x1', '0x1'],
    ['0x01', '0x1'],
    ['0x0de0b6b3a7640000', '0xde0b6b3a7640000'],
  ])(
    'shows the native amount when value %s is not zero',
    async (value, expected) => {
      const decoded = await decode(value, TRANSFER_DATA);
      expect(decoded.tokenSymbol).toBe('ETH');
      expect(decoded.tokenValue).toBe(expected);
      expect(decoded.tokenTo).toBe(TOKEN_CONTRACT);
    },
  );
});
