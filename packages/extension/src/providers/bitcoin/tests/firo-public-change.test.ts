// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { address } from 'bitcoinjs-lib';
import { Transaction } from 'bitcoinjs-lib-firo';
import { BitcoinSigner } from '@enkryptcom/signer-bitcoin';
import type { EnkryptAccount } from '@enkryptcom/types';
import { toBN } from 'web3-utils';
import { getTxInfo, isDustChange } from '../libs/utils';
import firo from '../networks/firo';
import { FiroTransactionSigner } from '../ui/libs/signer';

vi.mock('@enkryptcom/hw-wallets', () => ({ default: vi.fn() }));
vi.mock('@/libs/utils/wasm-loader', () => ({}));
vi.mock('@/libs/messenger/internal-messenger', () => ({
  default: async ({ params }: { params: [string] }) => ({
    result: JSON.stringify(await signer.sign(params[0], key)),
  }),
}));

const signer = new BitcoinSigner();
const key = await signer.generate(
  {
    mnemonic:
      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about',
  },
  "m/44'/136'/0'/0/0",
);
const account = { address: key.address } as EnkryptAccount;
const sender = firo.displayAddress(account.address);
const script = address.toOutputScript(sender, firo.networkInfo);
const previous = new Transaction();
previous.addInput(Buffer.alloc(32), 0);
previous.addOutput(script, 100000);
const input = {
  txid: previous.getId(),
  index: 0,
  raw: previous.toHex(),
  address: sender,
  pkscript: script.toString('hex'),
  block: { height: 1, position: 0 },
  value: 100000,
};

it.each([89000, 99000])(
  'preserves the quoted public Firo fee when payment is %s',
  async payment => {
    const fee = toBN(1000);
    const change = toBN(input.value).sub(toBN(payment)).sub(fee);
    expect(isDustChange(change, firo)).toBe(false);
    const payload = getTxInfo([input]);
    payload.outputs.push({ address: sender, value: payment });
    if (change.gtn(0))
      payload.outputs.push({ address: sender, value: change.toNumber() });
    const tx = await FiroTransactionSigner({ account, network: firo, payload });
    expect(tx.ins).toHaveLength(1);
    expect(tx.outs).toHaveLength(change.isZero() ? 1 : 2);
    expect(
      input.value - tx.outs.reduce((sum, output) => sum + output.value, 0),
    ).toBe(fee.toNumber());
  },
);

it('accepts zero change and checks positive change against the Firo minimum', () => {
  expect(isDustChange(toBN(0), firo)).toBe(false);
  expect(isDustChange(toBN(1), firo)).toBe(true);
  expect(isDustChange(toBN(9999), firo)).toBe(true);
  expect(isDustChange(toBN(10000), firo)).toBe(false);
});
