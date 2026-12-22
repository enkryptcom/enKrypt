import { describe, it, expect, vi, afterEach } from 'vitest';
import { useWalletScreening } from '../wallet-screening';

/** Replaces the screening endpoint with answers the test releases by hand. */
const stubScreeningEndpoint = () => {
  const pending = new Map<string, (isRestricted: boolean) => void>();
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const address = new URL(url).searchParams.get('address')!;
    return new Promise<Response>((resolve, reject) => {
      pending.set(address, isRestricted =>
        resolve(new Response(JSON.stringify({ isRestricted }))),
      );
      init?.signal?.addEventListener('abort', () =>
        reject(new DOMException('aborted', 'AbortError')),
      );
    });
  });
  return {
    answer: (address: string, isRestricted: boolean) =>
      pending.get(address)!(isRestricted),
  };
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Wallet screening', () => {
  it('is not cleared before any address has been screened', () => {
    stubScreeningEndpoint();
    const { isCleared, isRestricted } = useWalletScreening();
    expect(isCleared.value).toBe(false);
    expect(isRestricted.value).toBe(false);
  });

  it('is cleared only once the screening answer arrives', async () => {
    const endpoint = stubScreeningEndpoint();
    const { isCleared, screenAddress } = useWalletScreening();
    const screening = screenAddress('0xclear-after-answer');
    expect(isCleared.value).toBe(false);
    endpoint.answer('0xclear-after-answer', false);
    expect(await screening).toBe(false);
    expect(isCleared.value).toBe(true);
  });

  it('reports a restricted address and does not clear it', async () => {
    const endpoint = stubScreeningEndpoint();
    const { isCleared, isRestricted, screenAddress } = useWalletScreening();
    const screening = screenAddress('0xrestricted');
    endpoint.answer('0xrestricted', true);
    expect(await screening).toBe(true);
    expect(isRestricted.value).toBe(true);
    expect(isCleared.value).toBe(false);
  });

  it('waits for the newly selected address when an earlier answer arrives', async () => {
    const endpoint = stubScreeningEndpoint();
    const { isCleared, screenAddress } = useWalletScreening();
    const first = screenAddress('0xfirst-selected');
    screenAddress('0xsecond-selected');
    endpoint.answer('0xfirst-selected', false);
    await first;
    expect(isCleared.value).toBe(false);
  });

  it('ignores a late answer for an address that is no longer selected', async () => {
    const endpoint = stubScreeningEndpoint();
    const { isCleared, isRestricted, screenAddress } = useWalletScreening();
    const first = screenAddress('0xold-restricted');
    const second = screenAddress('0xnew-clear');
    endpoint.answer('0xnew-clear', false);
    await second;
    endpoint.answer('0xold-restricted', true);
    await first;
    expect(isRestricted.value).toBe(false);
    expect(isCleared.value).toBe(true);
  });

  it('stops waiting when the screening service does not answer', async () => {
    vi.useFakeTimers();
    stubScreeningEndpoint();
    const { isCleared, screenAddress } = useWalletScreening();
    const screening = screenAddress('0xnever-answered');
    await vi.advanceTimersByTimeAsync(9_000);
    expect(isCleared.value).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await screening).toBe(false);
    expect(isCleared.value).toBe(true);
  });
});
