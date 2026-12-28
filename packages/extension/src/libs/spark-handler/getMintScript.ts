const HEX_PATTERN = /^[0-9a-f]+$/i;

/** Returns the Spark mint output script, or throws when the mint data is
 * missing or invalid, so a mint never gets an empty output script. */
export const getMintScript = (
  mintTxData: { scriptPubKey: string }[] | undefined,
): Buffer => {
  const scriptPubKey = mintTxData?.[0]?.scriptPubKey;
  if (
    !scriptPubKey ||
    !HEX_PATTERN.test(scriptPubKey) ||
    scriptPubKey.length % 2 !== 0
  ) {
    throw new Error('Failed to create Spark mint data');
  }
  return Buffer.from(scriptPubKey, 'hex');
};
