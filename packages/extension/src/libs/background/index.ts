import DomainState from '@/libs/domain-state';
import { sendToWindow } from '@/libs/messenger/extension';
import PersistentEvents from '@/libs/persistent-events';
import TabInfo from '@/libs/utils/tab-info';
import Providers from '@/providers';
import { clearLegacyFiroStorage } from '@/providers/bitcoin/libs/firo-wallet/session-storage';
import {
  Destination,
  InternalMethods,
  InternalOnMessageResponse,
  Message,
} from '@/types/messenger';
import { ProviderName } from '@/types/provider';
import { OnMessageResponse, RPCRequestType } from '@enkryptcom/types';
import { v4 as randomUUID } from 'uuid';
import Browser from 'webextension-polyfill';
import { getCustomError } from '../error';
import KeyRingBase from '../keyring/keyring';
import { getProviderNetworkByName } from '../utils/networks';
import {
  ethereumDecrypt,
  getEthereumPubKey,
  sign,
  unlock,
  changeNetwork,
  sendToTab,
  newAccount,
  lock,
} from './internal';
import { handlePersistentEvents } from './external';
import SettingsState from '../settings-state';
import { isGeoRestricted } from '../utils/screening';
import { ExternalMessageOptions, ProviderType, TabProviderType } from './types';

class BackgroundHandler {
  #keyring: KeyRingBase;
  #tabProviders: TabProviderType;
  #providers: ProviderType;
  #persistentEvents: PersistentEvents;
  #domainState: DomainState;
  #settingsState: SettingsState;
  #geoRestricted: boolean | undefined;

  constructor() {
    this.#keyring = new KeyRingBase();
    this.#persistentEvents = new PersistentEvents();
    this.#domainState = new DomainState();
    this.#settingsState = new SettingsState();
    this.#tabProviders = {
      [ProviderName.ethereum]: {},
      [ProviderName.polkadot]: {},
      [ProviderName.bitcoin]: {},
      [ProviderName.kadena]: {},
      [ProviderName.solana]: {},
      [ProviderName.massa]: {},
    };
    this.#providers = Providers;
    this.#geoRestricted = undefined;
    isGeoRestricted().then(restricted => {
      this.#geoRestricted = restricted;
    });
  }
  async init(): Promise<void> {
    await clearLegacyFiroStorage().catch(() => {
      console.error('Failed to clear legacy Firo storage');
    });
    await handlePersistentEvents.bind(this)();
    const enkryptSettings = await this.#settingsState.getEnkryptSettings();
    if (!enkryptSettings.installedTimestamp) {
      await this.#settingsState.setEnkryptSettings({
        ...enkryptSettings,
        ...{
          installedTimestamp: new Date().getTime(),
          randomUserID: randomUUID(),
        },
      });
    } else {
      await this.#settingsState.setEnkryptSettings({
        ...enkryptSettings,
        randomUserID: randomUUID(),
      });
    }
  }
  async externalHandler(
    msg: Message,
    options: ExternalMessageOptions = { savePersistentEvents: true },
  ): Promise<OnMessageResponse> {
    const { method, params } = JSON.parse(msg.message);
    const _provider = msg.provider;
    const _tabid = msg.sender.tabId;
    if (_provider === ProviderName.enkrypt) {
      if (
        method === InternalMethods.newWindowInit ||
        method === InternalMethods.newWindowUnload
      ) {
        this.#persistentEvents.deleteEvents(_tabid);
        if (this.#geoRestricted === undefined) {
          isGeoRestricted().then(restricted => {
            this.#geoRestricted = restricted;
          });
        }
        return {
          result: JSON.stringify(true),
        };
      } else if (method === InternalMethods.getSettings) {
        return this.#settingsState.getAllSettings().then(settings => {
          return {
            result: JSON.stringify(settings),
          };
        });
      }
      return {
        error: JSON.stringify(getCustomError('Enkrypt: not implemented')),
      };
    }
    if (this.#geoRestricted !== undefined && this.#geoRestricted) {
      return {
        error: JSON.stringify(
          getCustomError(
            'Enkrypt: Geo restricted https://www.myetherwallet.com/blocked',
          ),
        ),
      };
    }
    const tabInfo = TabInfo(await Browser.tabs.get(_tabid));
    if (!this.#tabProviders[_provider][_tabid]) {
      const toWindow = (message: string) => {
        sendToWindow(
          {
            provider: _provider,
            message,
          },
          _tabid,
        );
      };
      this.#tabProviders[_provider][_tabid] = new this.#providers[_provider](
        toWindow,
      );
      const domainState = await this.#domainState.getStateByDomain(
        tabInfo.domain,
      );
      if (domainState.selectedNetwork) {
        const providerNetwork = await getProviderNetworkByName(
          _provider,
          domainState.selectedNetwork,
        );

        if (providerNetwork) {
          this.#tabProviders[_provider][_tabid].setRequestProvider(
            providerNetwork,
          );
        }
      }
    }
    const isPersistent = await this.#tabProviders[_provider][
      _tabid
    ].isPersistentEvent({ method, params });
    return this.#tabProviders[_provider][_tabid]
      .request({
        method,
        params,
        options: tabInfo,
      })
      .then(response => {
        if (isPersistent && !response.error && options.savePersistentEvents)
          return this.#persistentEvents
            .addEvent(_tabid, msg, response)
            .then(() => response);
        return response;
      });
  }
  async internalHandler(msg: Message): Promise<InternalOnMessageResponse> {
    const message = JSON.parse(msg.message) as RPCRequestType;
    switch (message.method) {
      case InternalMethods.sign:
        return sign(this.#keyring, message);
      case InternalMethods.getEthereumEncryptionPublicKey:
        return getEthereumPubKey(this.#keyring, message);
      case InternalMethods.ethereumDecrypt:
        return ethereumDecrypt(this.#keyring, message);
      case InternalMethods.getSparkSpendKey:
        if (msg.sender.context !== Destination.popup) {
          return {
            error: getCustomError('Spark key requires the wallet popup'),
          };
        }
        return this.#keyring
          .getSparkSpendKey()
          .then(key => ({ result: JSON.stringify(key) }))
          .catch(error => ({ error: getCustomError(error.message) }));
      case InternalMethods.unlock:
        return unlock(this.#keyring, message);
      case InternalMethods.lock:
        return lock(this.#keyring);
      case InternalMethods.changeNetwork:
        return changeNetwork(msg, this.#tabProviders);
      case InternalMethods.isLocked:
        return Promise.resolve({
          result: JSON.stringify(this.#keyring.isLocked()),
        });
      case InternalMethods.sendToTab:
        return sendToTab(msg, this.#tabProviders);
      case InternalMethods.getNewAccount:
      case InternalMethods.saveNewAccount:
        return newAccount(this.#keyring, message);
      default:
        return Promise.resolve({
          error: getCustomError(
            `background: unknown method: ${message.method}`,
          ),
        });
    }
  }
}

export default BackgroundHandler;
