import type { MyCoinModel } from '@/providers/bitcoin/libs/electrum-client/abstract-electrum';

/** Sums unused Spark coins, leaving out the coins whose tag is excluded. */
export const sumSparkCoins = (
  coins: Pick<MyCoinModel, 'tag' | 'value' | 'isUsed'>[],
  excludedTags: ReadonlySet<string> = new Set(),
): string =>
  coins
    .filter(coin => !coin.isUsed && !excludedTags.has(coin.tag))
    .reduce((total: bigint, coin) => total + coin.value, 0n)
    .toString();
