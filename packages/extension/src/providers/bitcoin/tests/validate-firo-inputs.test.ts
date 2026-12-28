import { networks, payments } from 'bitcoinjs-lib';
import { Transaction } from 'bitcoinjs-lib-firo';
import { describe, expect, it } from 'vitest';
import { validateFiroInputs } from '../libs/validate-firo-inputs';

const network = { ...networks.bitcoin, pubKeyHash: 0x52 };
const owner = payments.p2pkh({ hash: Buffer.alloc(20, 1), network });
const other = payments.p2pkh({ hash: Buffer.alloc(20, 2), network });
const previous = new Transaction();
previous.addInput(Buffer.alloc(32), 0);
previous.addOutput(owner.output!, 100000);
previous.addOutput(owner.output!, 50000);
previous.setPayload(Buffer.from('aabb', 'hex'));
const input = {
  address: owner.address!,
  txid: previous.getId(),
  raw: previous.toHex(),
  vout: 0,
  amount: 0.001,
  satoshis: 100000,
  height: 1,
  confirmations: 1,
  scriptPubKey: owner.output!.toString('hex'),
};

describe('Firo input verification', () => {
  it('accepts distinct outputs including a Firo extra payload', () => {
    const second = { ...input, vout: 1, satoshis: 50000, amount: 0.0005 };
    expect(() => validateFiroInputs([input, second], network)).not.toThrow();
  });

  it.each([
    { satoshis: 99000 },
    { satoshis: 101000 },
    { txid: 'a'.repeat(64) },
    { vout: 2 },
    { vout: 1 },
    { address: other.address! },
  ])('rejects mismatching metadata %o', change => {
    expect(() =>
      validateFiroInputs([{ ...input, ...change }], network),
    ).toThrow();
  });

  it('cannot count the same previous output twice', () => {
    expect(() => validateFiroInputs([input, input], network)).toThrow();
  });
});
