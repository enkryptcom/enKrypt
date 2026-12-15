import { describe, it, expect } from 'vitest';
import { isAlreadyBroadcastError } from '../libs/firo-broadcast-errors';

describe('isAlreadyBroadcastError', () => {
  it.each([
    'txn-already-in-mempool',
    'txn-already-known',
    'Transaction already in block chain',
    'the transaction was rejected by network rules.\n\ntxn-already-in-mempool\n[0300]',
  ])('matches the raw Electrum string %j', message => {
    expect(isAlreadyBroadcastError(message)).toBe(true);
  });

  it('matches an Error', () => {
    expect(isAlreadyBroadcastError(new Error('TXN-ALREADY-KNOWN'))).toBe(true);
  });

  it('matches an object with a message', () => {
    expect(
      isAlreadyBroadcastError({ message: '258: txn-already-in-mempool' }),
    ).toBe(true);
  });

  it.each([
    ['a double spend', 'txn-mempool-conflict'],
    ['a generic error', new Error('Network request failed')],
    ['an object without a message', { code: 400 }],
    ['undefined', undefined],
    ['null', null],
  ])('does not match %s', (_, error) => {
    expect(isAlreadyBroadcastError(error)).toBe(false);
  });
});
