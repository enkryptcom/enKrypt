import { DB_DATA_KEYS, IndexedDBHelper } from '@action/db/indexedDB';
import { BaseFiroWallet } from '@/providers/bitcoin/libs/firo-wallet/base-firo-wallet';

const wallet = new BaseFiroWallet();
const db = new IndexedDBHelper();

const fetchTagPairs = async (offset: number) => {
  const { tagsandtxids } = await wallet.getUsedCoinsTagsTxHashes(offset);
  if (
    !Array.isArray(tagsandtxids) ||
    tagsandtxids.some(
      pair =>
        !Array.isArray(pair) ||
        pair.length !== 2 ||
        pair.some(value => typeof value !== 'string' || !value),
    )
  ) {
    throw new Error('Invalid Spark spent tags');
  }
  return tagsandtxids;
};

// The caller commits the pairs together with the matching anonymity sets.
export const fetchTagUpdates = async (canAppend: boolean) => {
  const local = await db.readData<{
    tags: string[];
    txHashes: [string, string][];
  }>(DB_DATA_KEYS.usedCoinsTags);

  // The pair RPC takes a count to skip. Include the last known spend to
  // detect a changed or shortened chain before appending anything.
  const cached = canAppend ? (local?.txHashes ?? []) : [];
  const overlap = cached[cached.length - 1];
  const offset = Math.max(0, cached.length - 1);
  const pairs = await fetchTagPairs(offset);
  if (!pairs.length && !cached.length && local?.tags?.length === 0) return;
  let txHashes = pairs;
  if (overlap && overlap[0] === pairs[0]?.[0] && overlap[1] === pairs[0]?.[1]) {
    if (
      pairs.length === 1 &&
      local.tags?.length === cached.length &&
      local.tags.every((tag, i) => tag === cached[i]?.[0])
    ) {
      return;
    }
    txHashes = cached.concat(pairs.slice(1));
  } else if (offset) {
    txHashes = await fetchTagPairs(0);
  }

  const tags = txHashes.map(([tag]) => tag);
  return { tags, txHashes };
};
