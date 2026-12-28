import { InternalMethods } from '@/types/messenger';
import sendUsingInternalMessengers from '@/libs/messenger/internal-messenger';
import { hexToBuffer, bufferToHex } from '@enkryptcom/utils';
import type { EnkryptAccount } from '@enkryptcom/types';
import type { BitcoinNetwork } from '../types/bitcoin-network';

export const PSBTSigner = (
  account: EnkryptAccount,
  network: Pick<BitcoinNetwork, 'networkInfo'>,
) => {
  return {
    publicKey: hexToBuffer(account.address),
    network: network.networkInfo,
    sign: (hash: Buffer): Promise<Buffer> => {
      return sendUsingInternalMessengers({
        method: InternalMethods.sign,
        params: [bufferToHex(hash), account],
      }).then(res => {
        if (res.error) {
          return Promise.reject({
            error: res.error,
          });
        } else {
          return hexToBuffer(JSON.parse(res.result!)).subarray(0, 64);
        }
      });
    },
  };
};
