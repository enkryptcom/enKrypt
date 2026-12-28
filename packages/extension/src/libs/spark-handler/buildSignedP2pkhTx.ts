import { validator } from '@/providers/bitcoin/libs/firo-wallet/base-firo-wallet';
import * as bitcoin from 'bitcoinjs-lib';

interface BuildSignedP2pkhTxArgs {
  network: bitcoin.networks.Network;
  tx: bitcoin.Transaction;
  utxos: { address: string }[];
  addressKeyPairs: Record<string, bitcoin.SignerAsync>;
}

// Signs legacy P2PKH inputs directly instead of via Psbt. Psbt requires the
// full previous tx (nonWitnessUtxo), which bitcoinjs cannot parse for Firo
// special txs (Spark spends, coinbase) because of their extra payload.
export const buildSignedP2pkhTx = async ({
  network,
  utxos,
  addressKeyPairs,
  tx,
}: BuildSignedP2pkhTxArgs) => {
  for (const [index, utxo] of utxos.entries()) {
    const keyPair = addressKeyPairs[utxo.address];
    if (!keyPair) throw new Error(`Missing key for ${utxo.address}`);

    const pubkey = Buffer.from(keyPair.publicKey);
    const payment = bitcoin.payments.p2pkh({ pubkey, network });
    if (pubkey.length !== 33 || payment.address !== utxo.address) {
      throw new Error('Invalid signing key for Firo input');
    }
    const hash = tx.hashForSignature(
      index,
      payment.output!,
      bitcoin.Transaction.SIGHASH_ALL,
    );
    const signature = Buffer.from(await keyPair.sign(hash));

    if (!validator(pubkey, hash, signature)) {
      throw new Error('Error: Some inputs were not signed!');
    }

    const { input } = bitcoin.payments.p2pkh({
      pubkey,
      signature: bitcoin.script.signature.encode(
        signature,
        bitcoin.Transaction.SIGHASH_ALL,
      ),
      network,
    });
    tx.setInputScript(index, input!);
  }

  return tx;
};
