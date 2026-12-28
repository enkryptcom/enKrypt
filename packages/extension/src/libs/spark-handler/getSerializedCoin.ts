// The native coin owns copies of the bytes. Its caller releases it with
// js_freeCoin. Both temporary byte buffers belong to this call.
export const deserializeCoin = (wasm: WasmModule, coin: string[]): number => {
  const bytes = Buffer.from(coin[0], 'base64');
  const context = Buffer.from(coin[2], 'base64');
  const dataPtr = wasm._malloc(bytes.length);
  let contextPtr = 0;
  try {
    contextPtr = wasm._malloc(context.length);
    if (!dataPtr || !contextPtr) throw new Error('Failed to allocate coin');
    wasm.HEAPU8.set(bytes, dataPtr);
    wasm.HEAPU8.set(context, contextPtr);
    const handle = wasm.ccall(
      'js_deserializeCoin',
      'number',
      ['number', 'number', 'number', 'number'],
      [dataPtr, bytes.length, contextPtr, context.length],
    );
    if (!handle) throw new Error('Failed to deserialize coin.');
    return handle;
  } finally {
    if (contextPtr) wasm._free(contextPtr);
    if (dataPtr) wasm._free(dataPtr);
  }
};
