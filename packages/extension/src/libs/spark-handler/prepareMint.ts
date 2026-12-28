import * as bitcoin from 'bitcoinjs-lib';
import { buildSignedP2pkhTx } from './buildSignedP2pkhTx';
import { getMintScript } from './getMintScript';
import { getMintTxData } from './getMintTxData';
import { getTotalMintedAmount } from './getTotalMintedAmount';
import { getMintChange } from './utils';

interface MintOptions {
  wasmModule: WasmModule;
  network: bitcoin.networks.Network;
  address: string;
  amount: string;
  isMax?: boolean;
  feeRate: number;
  dust: number;
  spendableUtxos: {
    address: string;
    txid: string;
    vout: number;
    satoshis: number;
  }[];
  addressKeyPairs: Record<string, bitcoin.SignerAsync>;
}

// Keep the unsigned transaction private so confirmation signs exactly the
// inputs, mint and change shown in the preview, without refetching balances.
export const prepareMint = async ({
  wasmModule,
  network,
  address,
  amount,
  isMax,
  feeRate,
  dust,
  spendableUtxos,
  addressKeyPairs,
}: MintOptions) => {
  const total = getTotalMintedAmount(spendableUtxos).toNumber();
  let value = isMax ? total : Number(amount);
  if (!Number.isSafeInteger(feeRate) || feeRate <= 0) {
    throw new Error('Invalid Firo fee rate');
  }
  if (!Number.isSafeInteger(total) || total < value || !spendableUtxos.length) {
    throw new Error('Not enough balance');
  }
  if (!Number.isSafeInteger(value) || value < dust) {
    throw new Error('Invalid or below-dust mint amount');
  }

  const tx = new bitcoin.Transaction();
  tx.version = 2;
  const utxos = spendableUtxos.map(({ txid, vout }) => {
    const txHash = Buffer.from(txid, 'hex').reverse();
    tx.addInput(txHash, vout);
    return { txHash, vout, txHashLength: txHash.length };
  });
  const mintScript = async (amount: number) =>
    getMintScript(
      await getMintTxData({
        wasmModule,
        address,
        amount: amount.toString(),
        utxos,
      }),
    );
  tx.addOutput(await mintScript(value), value);

  // Each empty input script grows by at most 108 bytes (two push opcodes,
  // a 73-byte signature with hash type and a compressed 33-byte public key).
  const requiredFee = () => (tx.virtualSize() + 108 * tx.ins.length) * feeRate;
  const fee = requiredFee();
  if (isMax) {
    value = total - fee;
    if (value < dust) throw new Error('Not enough balance after fees');
    tx.outs[0] = { script: await mintScript(value), value };
    if (requiredFee() !== fee) throw new Error('Unexpected mint size');
  } else {
    if (total - value < fee) throw new Error('Not enough balance after fees');
    const changeScript = bitcoin.address.toOutputScript(
      spendableUtxos[0]!.address,
      network,
    );
    // P2PKH change adds a value, a one-byte length and the script.
    const change = getMintChange(
      total - value,
      fee + (9 + changeScript.length) * feeRate,
      dust,
    );
    if (change) tx.addOutput(changeScript, change);
  }

  return {
    amount: value.toString(),
    fee: (
      total - tx.outs.reduce((sum, output) => sum + output.value, 0)
    ).toString(),
    sign: () =>
      buildSignedP2pkhTx({
        network,
        tx: tx.clone(),
        utxos: spendableUtxos,
        addressKeyPairs,
      }),
  };
};
