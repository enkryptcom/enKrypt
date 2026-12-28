import { address, networks } from 'bitcoinjs-lib';
import { Transaction } from 'bitcoinjs-lib-firo';
import type { UnspentTxOutputModel } from './electrum-client/abstract-electrum';

// Legacy signatures commit to the outpoint, not the provider's reported value.
// Check both explorer and Electrum results against the complete previous tx.
export const validateFiroInputs = (
  inputs: UnspentTxOutputModel[],
  network: networks.Network,
) => {
  const seen = new Set<string>();
  for (const input of inputs) {
    const { raw, txid, vout, satoshis } = input;
    const previous = Transaction.fromHex(raw);
    const output = previous.outs[vout];
    const outpoint = `${txid}:${vout}`;
    if (
      previous.getId() !== txid ||
      !Number.isInteger(vout) ||
      !output ||
      output.value !== satoshis ||
      !output.script.equals(address.toOutputScript(input.address, network)) ||
      seen.has(outpoint)
    ) {
      throw new Error('Invalid Firo transaction input');
    }
    seen.add(outpoint);
  }
};
