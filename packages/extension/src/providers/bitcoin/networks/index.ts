import btcNode from './bitcoin';
import btcTestNode from './bitcoin-testnet';
import ltcNode from './litecoin';
import dogeNode from './dogecoin';
import firo from './firo';

export default {
  bitcoin: btcNode,
  bitcoinTest: btcTestNode,
  // Firo testnet requires its own Electrum peers and Spark state.
  firo: firo,
  litecoin: ltcNode,
  dogecoin: dogeNode,
};
