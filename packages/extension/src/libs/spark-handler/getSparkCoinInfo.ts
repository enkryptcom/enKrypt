import { deserializeCoin } from './getSerializedCoin';

interface IArgs {
  coin: string[];
  incomingViewKeyObj: number;
  fullViewKeyObj: number;
  wasmModule: WasmModule;
  keepMetadata?: boolean;
}

export interface SparkCoinValue {
  value: bigint;
  isUsed: boolean;
  originalCoin: string[];
  metaData: number;
  tag: string;
}

export const getSparkCoinInfo = async ({
  coin,
  fullViewKeyObj,
  incomingViewKeyObj,
  wasmModule,
  keepMetadata = false,
}: IArgs): Promise<SparkCoinValue> => {
  let deserializedCoinObj = 0;
  let inputDataObj;
  let inputDataWithMetaObj;
  let identifiedCoinObj;
  let metadataObj;
  let coinFromMetaObj;
  let retained = false;

  try {
    deserializedCoinObj = deserializeCoin(wasmModule, coin);
    metadataObj = wasmModule.ccall(
      'js_getMetadata',
      'number',
      ['number', 'number'],
      [deserializedCoinObj, incomingViewKeyObj],
    );

    if (!metadataObj) {
      throw new Error('FAILED_TO_GET_METADATA');
    }

    coinFromMetaObj = wasmModule.ccall(
      'js_getCoinFromMeta',
      'number',
      ['number', 'number'],
      [metadataObj, incomingViewKeyObj],
    );
    if (!coinFromMetaObj) {
      throw new Error('Failed to get coin from metadata.');
    }

    inputDataObj = wasmModule.ccall(
      'js_getInputData',
      'number',
      ['number', 'number', 'number'],
      [deserializedCoinObj, fullViewKeyObj, incomingViewKeyObj],
    );
    if (!inputDataObj) {
      throw new Error('Failed to get input data.');
    }

    const inputTagHex = wasmModule.ccall(
      'js_getInputCoinDataTag_base64',
      'string',
      ['number'],
      [inputDataObj],
    );

    inputDataWithMetaObj = wasmModule.ccall(
      'js_getInputDataWithMeta',
      'number',
      ['number', 'number', 'number'],
      [deserializedCoinObj, metadataObj, fullViewKeyObj],
    );
    if (!inputDataWithMetaObj) {
      throw new Error('Failed to get input data with metadata.');
    }

    identifiedCoinObj = wasmModule.ccall(
      'js_identifyCoin',
      'number',
      ['number', 'number'],
      [deserializedCoinObj, incomingViewKeyObj],
    );
    if (!identifiedCoinObj) {
      throw new Error('Failed to identify coin.');
    }

    const value = wasmModule.ccall(
      'js_getIdentifiedCoinValue',
      'number',
      ['number'],
      [identifiedCoinObj],
    );

    const metaIsUsed = wasmModule.ccall(
      'js_getCSparkMintMetaIsUsed',
      'number',
      ['number'],
      [metadataObj],
    );

    retained = keepMetadata && !metaIsUsed;
    return {
      value,
      isUsed: !!metaIsUsed,
      originalCoin: coin,
      metaData: retained ? metadataObj : 0,
      tag: inputTagHex,
    };
  } finally {
    const free = (fn: string, handle: number) => {
      if (handle) wasmModule.ccall(fn, null, ['number'], [handle]);
    };
    free('js_freeCoin', deserializedCoinObj);
    free('js_freeCoin', coinFromMetaObj);
    free('js_freeInputCoinData', inputDataObj);
    free('js_freeInputCoinData', inputDataWithMetaObj);
    free('js_freeIdentifiedCoinData', identifiedCoinObj);
    if (!retained) free('js_freeCSparkMintMeta', metadataObj);
  }
};
