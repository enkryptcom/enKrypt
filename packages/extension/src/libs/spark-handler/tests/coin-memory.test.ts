import { expect, it } from 'vitest';
import { getSparkCoinInfo } from '../getSparkCoinInfo';

const coin = ['AQ==', '', 'Ag=='];

it.each(['scan', 'spend', 'failure'])(
  'releases temporary coin data on %s',
  async mode => {
    let next = 1;
    const live = new Set<number>();
    const allocate = () => {
      live.add(next);
      return next++;
    };
    const release = (handle: number) => {
      expect(live.delete(handle)).toBe(true);
    };
    const wasmModule = {
      HEAPU8: new Uint8Array(64),
      _malloc: allocate,
      _free: release,
      ccall(name: string, _: unknown, types: string[], args: number[]) {
        if (name.startsWith('js_free')) return release(args[0]);
        if (name === 'js_getInputCoinDataTag_base64') return 'tag';
        if (name === 'js_getIdentifiedCoinValue') return 1n;
        if (name === 'js_getCSparkMintMetaIsUsed') return 0;
        if (mode === 'failure' && name === 'js_identifyCoin') return 0;
        return allocate();
      },
    } as unknown as WasmModule;

    const result = getSparkCoinInfo({
      wasmModule,
      fullViewKeyObj: 100,
      incomingViewKeyObj: 101,
      coin,
      keepMetadata: mode !== 'scan',
    });
    if (mode === 'failure') {
      await expect(result).rejects.toThrow('Failed to identify coin');
    } else {
      const { metaData } = await result;
      if (mode === 'spend') release(metaData);
    }
    expect(live.size).toBe(0);
  },
);
