import {
  sendToBackgroundFromAction,
  sendToBackgroundFromNewWindow,
  getCurrentContext,
} from '@/libs/messenger/extension';
import { InternalMethods, InternalOnMessageResponse } from '@/types/messenger';
import { ProviderName } from '@/types/provider';
import { RPCRequestType } from '@enkryptcom/types';

const sendUsingInternalMessengers = (
  req: RPCRequestType,
): Promise<InternalOnMessageResponse> => {
  const context = getCurrentContext();
  if (context === 'popup') {
    return sendToBackgroundFromAction({
      message: JSON.stringify(req),
      provider: ProviderName.enkrypt,
    });
  } else if (context === 'new-window') {
    return sendToBackgroundFromNewWindow({
      message: JSON.stringify(req),
      provider: ProviderName.enkrypt,
    });
  } else {
    throw new Error(`internal-messenger: unknown context ${context}`);
  }
};

export const lockBackgroundKeyring = async () => {
  const response = await sendUsingInternalMessengers({
    method: InternalMethods.lock,
  });
  if (response.result !== 'true') throw new Error('Failed to lock the wallet');
};

export default sendUsingInternalMessengers;
