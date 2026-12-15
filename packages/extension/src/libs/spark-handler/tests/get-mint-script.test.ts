import { describe, it, expect } from 'vitest';
import { getMintScript } from '../getMintScript';

describe('getMintScript', () => {
  it('returns the full script buffer for valid mint data', () => {
    const script = getMintScript([{ scriptPubKey: 'd1aBcd00' }]);
    expect(script.toString('hex')).toBe('d1abcd00');
  });

  it.each([
    ['undefined', undefined],
    ['an empty list', []],
    ['an empty script', [{ scriptPubKey: '' }]],
    ['non-hex text', [{ scriptPubKey: 'not-hex' }]],
    ['partly hex text', [{ scriptPubKey: 'abzz' }]],
    ['odd-length hex', [{ scriptPubKey: 'abc' }]],
  ])('throws on %s', (_, mintTxData) => {
    expect(() => getMintScript(mintTxData)).toThrow(
      'Failed to create Spark mint data',
    );
  });
});
