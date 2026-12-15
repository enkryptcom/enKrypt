import { describe, it, expect } from 'vitest';
import { sumSparkCoins } from '../updateAndSync/sumSparkCoins';

const coin = (tag: string, value: bigint, isUsed = false) => ({
  tag,
  value,
  isUsed,
});

describe('sumSparkCoins', () => {
  it('returns 0 for no coins', () => {
    expect(sumSparkCoins([])).toBe('0');
  });

  it('sums unused coins and leaves out used ones', () => {
    expect(
      sumSparkCoins([coin('a', 100n), coin('b', 50n, true), coin('c', 25n)]),
    ).toBe('125');
  });

  it('leaves out coins with excluded tags', () => {
    expect(
      sumSparkCoins(
        [coin('a', 100n), coin('b', 50n), coin('c', 25n, true)],
        new Set(['a']),
      ),
    ).toBe('50');
  });

  it('keeps precision above the safe integer range', () => {
    expect(sumSparkCoins([coin('a', 9007199254740993n), coin('b', 1n)])).toBe(
      '9007199254740994',
    );
  });
});
