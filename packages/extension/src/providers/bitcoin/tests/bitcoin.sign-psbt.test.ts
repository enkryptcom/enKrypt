import { describe, it, expect } from 'vitest';
import { Psbt, payments, networks } from 'bitcoinjs-lib';
import { hasUnsupportedSighash, signPsbtInputs } from '../libs/sign-psbt';

const ACCOUNT_PUBKEY = Buffer.from(
  '021aa21d5f77b1be591d0a0a847cb7412a344f4e768b93d55b3eeab3b7e8a4a252',
  'hex',
);
const OTHER_PUBKEY = Buffer.from(
  '0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798',
  'hex',
);
const p2wpkh = (pubkey: Buffer) =>
  payments.p2wpkh({ pubkey, network: networks.bitcoin });

const buildPsbt = (inputs: { owner: Buffer; sighashType?: number }[]): Psbt => {
  const psbt = new Psbt({ network: networks.bitcoin });
  inputs.forEach(({ owner, sighashType }, index) => {
    psbt.addInput({
      hash: 'aa'.repeat(32),
      index,
      witnessUtxo: { script: p2wpkh(owner).output!, value: 100000 },
      ...(sighashType === undefined ? {} : { sighashType }),
    });
  });
  psbt.addOutput({ address: p2wpkh(OTHER_PUBKEY).address!, value: 10000 });
  psbt.addOutput({ address: p2wpkh(ACCOUNT_PUBKEY).address!, value: 89000 });
  return psbt;
};

// Stands in for the keyring: records every hash it is asked to sign.
const recordingSigner = () => {
  const signedHashes: Buffer[] = [];
  return {
    signedHashes,
    signer: {
      publicKey: ACCOUNT_PUBKEY,
      network: networks.bitcoin,
      sign: async (hash: Buffer): Promise<Buffer> => {
        signedHashes.push(hash);
        return Buffer.alloc(64, 1);
      },
    },
  };
};

const NON_ALL_SIGHASH_TYPES = [
  ['NONE', 0x02],
  ['SINGLE', 0x03],
  ['ALL|ANYONECANPAY', 0x81],
  ['NONE|ANYONECANPAY', 0x82],
  ['SINGLE|ANYONECANPAY', 0x83],
] as const;

describe('Bitcoin PSBT signing', () => {
  it.each(NON_ALL_SIGHASH_TYPES)(
    'never asks the key to sign an input that requests SIGHASH_%s',
    async (_name, sighashType) => {
      const psbt = buildPsbt([{ owner: ACCOUNT_PUBKEY, sighashType }]);
      const { signer, signedHashes } = recordingSigner();
      await expect(
        signPsbtInputs({ psbt, signer, autoFinalized: false }),
      ).rejects.toThrow();
      expect(signedHashes).toHaveLength(0);
      expect(psbt.data.inputs[0].partialSig).toBeUndefined();
    },
  );

  it.each([
    ['no sighash type', undefined],
    ['SIGHASH_ALL', 0x01],
  ])('signs an input with %s using SIGHASH_ALL', async (_name, sighashType) => {
    const psbt = buildPsbt([{ owner: ACCOUNT_PUBKEY, sighashType }]);
    const { signer, signedHashes } = recordingSigner();
    await signPsbtInputs({ psbt, signer, autoFinalized: false });
    expect(signedHashes).toHaveLength(1);
    const { signature } = psbt.data.inputs[0].partialSig![0];
    expect(signature[signature.length - 1]).toBe(0x01);
  });

  it('signs only the inputs that belong to the account', async () => {
    const psbt = buildPsbt([
      { owner: OTHER_PUBKEY },
      { owner: ACCOUNT_PUBKEY },
    ]);
    const { signer, signedHashes } = recordingSigner();
    await signPsbtInputs({ psbt, signer, autoFinalized: false });
    expect(signedHashes).toHaveLength(1);
    expect(psbt.data.inputs[0].partialSig).toBeUndefined();
    expect(psbt.data.inputs[1].partialSig).toHaveLength(1);
  });

  it('finalizes the signed input when asked to', async () => {
    const psbt = buildPsbt([{ owner: ACCOUNT_PUBKEY }]);
    const { signer } = recordingSigner();
    await signPsbtInputs({ psbt, signer, autoFinalized: true });
    expect(psbt.data.inputs[0].finalScriptWitness).toBeDefined();
  });
});

describe('Bitcoin PSBT sighash check', () => {
  it.each(NON_ALL_SIGHASH_TYPES)(
    'flags an account input that requests SIGHASH_%s',
    (_name, sighashType) => {
      const psbt = buildPsbt([{ owner: ACCOUNT_PUBKEY, sighashType }]);
      expect(hasUnsupportedSighash(psbt, ACCOUNT_PUBKEY)).toBe(true);
    },
  );

  it.each([
    ['no sighash type', undefined],
    ['SIGHASH_ALL', 0x01],
  ])('accepts an account input with %s', (_name, sighashType) => {
    const psbt = buildPsbt([{ owner: ACCOUNT_PUBKEY, sighashType }]);
    expect(hasUnsupportedSighash(psbt, ACCOUNT_PUBKEY)).toBe(false);
  });

  it("ignores sighash types on other parties' inputs", () => {
    const psbt = buildPsbt([
      { owner: OTHER_PUBKEY, sighashType: 0x02 },
      { owner: ACCOUNT_PUBKEY },
    ]);
    expect(hasUnsupportedSighash(psbt, ACCOUNT_PUBKEY)).toBe(false);
  });
});
