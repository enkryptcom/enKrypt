import icon from './icons/aere.webp';
import { NetworkNames } from '@enkryptcom/types';
import { EvmNetwork, EvmNetworkOptions } from '../types/evm-network';
import wrapActivityHandler from '@/libs/activity-state/wrap-activity-handler';

const aereOptions: EvmNetworkOptions = {
  name: NetworkNames.Aere,
  name_long: 'Aere Network',
  homePage: 'https://aere.network/',
  blockExplorerTX: 'https://explorer.aere.network/tx/[[txHash]]',
  blockExplorerAddr: 'https://explorer.aere.network/address/[[address]]',
  chainID: '0xaf0',
  isTestNetwork: false,
  currencyName: 'AERE',
  currencyNameLong: 'AERE',
  node: 'https://rpc.aere.network',
  icon,
  activityHandler: wrapActivityHandler(() => Promise.resolve([])),
};

const aere = new EvmNetwork(aereOptions);

export default aere;
