// We use node crypto in packages/utils/src/encrypt.ts
// so we need to expose it to the vite jsdom environment
//
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import crypto from 'node:crypto';
import { createAsyncLock } from '../src/libs/utils/async-mutex';

globalThis.__VERSION__ = 'testing';
globalThis.__IS_OPERA__ = false;

// jsdom has no Web Locks. Separate module instances (action tabs) share
// the same browser lock manager.
if (!navigator.locks) {
  const locks = new Map<string, ReturnType<typeof createAsyncLock>>();
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: {
      request(name: string, run: () => Promise<unknown>) {
        if (!locks.has(name)) locks.set(name, createAsyncLock());
        return locks.get(name)!.run(run);
      },
    },
  });
}
