import { BitcoinNetworkInfo, HaskoinUnspentType } from '../types';
import { address as BTCAddress } from 'bitcoinjs-lib';
import { type BNType, GasPriceTypes } from '@/providers/common/types';
import { toBN } from 'web3-utils';
import { fromBase, toBase } from '@enkryptcom/utils';
import BigNumber from 'bignumber.js';
import { BitcoinNetwork } from '../types/bitcoin-network';
import { BTCTxInfo } from '../ui/types';
import { wasmInstance } from '@/libs/utils/wasm-loader';

export const isSparkAddress = async (
  address = '',
  isTestNetwork = false,
): Promise<boolean> => {
  const wasm = await wasmInstance.getInstance();

  if (!wasm) {
    console.debug('Wasm not loaded');
    return false;
  }

  const isAddressValid = wasm.ccall(
    'js_isValidSparkAddress',
    'number',
    ['string', 'number'],
    [address, isTestNetwork],
  );

  return !!isAddressValid;
};

const isAddress = (address: string, network: BitcoinNetworkInfo): boolean => {
  try {
    BTCAddress.toOutputScript(address, network);
    return true;
  } catch {
    return false;
  }
};

const getTxInfo = (
  utxos: HaskoinUnspentType[],
  ordinalUTXO?: HaskoinUnspentType,
): BTCTxInfo => {
  const txInfo: BTCTxInfo = {
    inputs: [],
    outputs: [],
  };
  utxos.forEach(u => {
    txInfo.inputs.push({
      hash: u.txid,
      index: u.index,
      raw: u.raw,
      address: u.address,
      witnessUtxo: {
        script: u.pkscript,
        value: u.value,
      },
    });
  });
  if (ordinalUTXO) {
    txInfo.inputs.unshift({
      hash: ordinalUTXO.txid,
      index: ordinalUTXO.index,
      raw: ordinalUTXO.raw,
      address: ordinalUTXO.address,
      witnessUtxo: {
        script: ordinalUTXO.pkscript,
        value: ordinalUTXO.value,
      },
    });
  }
  return txInfo;
};

export const isDustChange = (
  change: BNType,
  network: Pick<BitcoinNetwork, 'dust' | 'decimals'>,
) =>
  change.gtn(0) &&
  change.lt(toBN(toBase(network.dust.toString(), network.decimals)));

const getGasCostValues = async (
  network: BitcoinNetwork,
  sizeOrFee: number | ((rate: number) => number),
  nativeVal = '0',
  decimals: number,
  currencyName: string,
) => {
  const fees = await network.feeHandler();
  const fee =
    typeof sizeOrFee === 'number'
      ? (rate: number) => sizeOrFee * rate
      : sizeOrFee;
  const getConvertedVal = (type: GasPriceTypes) =>
    fromBase(fee(fees[type]).toString(), decimals);

  const gasCostValues = {
    [GasPriceTypes.ECONOMY]: {
      nativeValue: getConvertedVal(GasPriceTypes.ECONOMY),
      fiatValue: new BigNumber(getConvertedVal(GasPriceTypes.ECONOMY))
        .times(nativeVal!)
        .toString(),
      nativeSymbol: currencyName,
      fiatSymbol: 'USD',
    },
    [GasPriceTypes.REGULAR]: {
      nativeValue: getConvertedVal(GasPriceTypes.REGULAR),
      fiatValue: new BigNumber(getConvertedVal(GasPriceTypes.REGULAR))
        .times(nativeVal!)
        .toString(),
      nativeSymbol: currencyName,
      fiatSymbol: 'USD',
    },
    [GasPriceTypes.FAST]: {
      nativeValue: getConvertedVal(GasPriceTypes.FAST),
      fiatValue: new BigNumber(getConvertedVal(GasPriceTypes.FAST))
        .times(nativeVal!)
        .toString(),
      nativeSymbol: currencyName,
      fiatSymbol: 'USD',
    },
    [GasPriceTypes.FASTEST]: {
      nativeValue: getConvertedVal(GasPriceTypes.FASTEST),
      fiatValue: new BigNumber(getConvertedVal(GasPriceTypes.FASTEST))
        .times(nativeVal!)
        .toString(),
      nativeSymbol: currencyName,
      fiatSymbol: 'USD',
    },
  };
  return gasCostValues;
};
export { isAddress, getGasCostValues, getTxInfo };
