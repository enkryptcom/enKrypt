import { Psbt, SignerAsync, Transaction } from 'bitcoinjs-lib';

/**
 * SIGHASH_ALL is the only signature type that commits to every output on the
 * approval screen. With any other type the outputs can be changed after the
 * user signs, so the type is fixed here and never taken from the request.
 */
const ALLOWED_SIGHASH_TYPES = [Transaction.SIGHASH_ALL];

/**
 * Whether any input that belongs to the account asks for a signature type
 * other than SIGHASH_ALL.
 */
export const hasUnsupportedSighash = (
  psbt: Psbt,
  accountPubkey: Buffer,
): boolean =>
  psbt.data.inputs.some(
    (input, index) =>
      psbt.inputHasPubkey(index, accountPubkey) &&
      !!input.sighashType &&
      !ALLOWED_SIGHASH_TYPES.includes(input.sighashType),
  );

/** Signs every input that belongs to the signer's account. */
export const signPsbtInputs = async ({
  psbt,
  signer,
  autoFinalized,
}: {
  psbt: Psbt;
  signer: SignerAsync;
  autoFinalized: boolean;
}): Promise<void> => {
  for (let i = 0; i < psbt.data.inputs.length; i++) {
    if (psbt.inputHasPubkey(i, signer.publicKey)) {
      await psbt.signInputAsync(i, signer, ALLOWED_SIGHASH_TYPES);
      if (autoFinalized) psbt.finalizeInput(i);
    }
  }
};
