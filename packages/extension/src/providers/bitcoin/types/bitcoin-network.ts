import { BaseNetwork, BaseNetworkOptions } from '@/types/base-network';
import BitcoinAPI from '@/providers/bitcoin/libs/api';
import { AssetsType } from '@/types/provider';
import { BaseToken, BaseTokenOptions } from '@/types/base-token';
import { ProviderName } from '@/types/provider';
import { NetworkNames, SignerType } from '@enkryptcom/types';
import createIcon from '../libs/blockies';
import { Activity } from '@/types/activity';
import { BitcoinNetworkInfo } from '.';
import { payments } from 'bitcoinjs-lib';
import { hexToBuffer, fromBase } from '@enkryptcom/utils';
import { formatFloatingPointValue } from '@/libs/utils/number-formatter';
import MarketData from '@/libs/market-data';
import BigNumber from 'bignumber.js';
import { CoinGeckoTokenMarket } from '@/libs/market-data/types';
import Sparkline from '@/libs/sparkline';
import { BTCToken } from './btc-token';
import { GasPriceTypes } from '@/providers/common/types';
import type HaskoinAPI from '@/providers/bitcoin/libs/api';
import type SSAPI from '@/providers/bitcoin/libs/api-ss';
import type FiroAPI from '@/providers/bitcoin/libs/api-firo';
import { NFTCollection } from '@/types/nft';
import { calculateCurrentSparkBalance } from '@/libs/utils/updateAndSync/calculateCurrentSparkBalance';

type PrivateBalanceResolver = () => Promise<string>;

const privateBalanceResolvers: Record<string, PrivateBalanceResolver> = {
  FIRO: calculateCurrentSparkBalance,
};

const getBalanceTotal = async ({
  networkName,
  publicBalance,
  decimals,
}: {
  networkName: string;
  publicBalance: string;
  decimals: number;
}) => {
  const resolvePrivateBalance = privateBalanceResolvers[networkName.toUpperCase()];
  if (!resolvePrivateBalance) return '';

  // A failed private scan must not hide the transparent account.
  const privateBalance = await resolvePrivateBalance().catch(() => null);
  if (privateBalance === null) return '';
  const privateBalanceFormatted = fromBase(privateBalance, decimals);
  const totalBalance = new BigNumber(publicBalance)
    .plus(privateBalanceFormatted)
    .toString();

  return totalBalance;
};

export enum PaymentType {
  P2PKH = 'p2pkh',
  P2WPKH = 'p2wpkh',
}
export interface BitcoinNetworkOptions {
  name: NetworkNames;
  name_long: string;
  homePage: string;
  blockExplorerTX: string;
  blockExplorerAddr: string;
  isTestNetwork: boolean;
  currencyName: string;
  currencyNameLong: string;
  icon: string;
  decimals: number;
  node: string;
  coingeckoID?: string;
  basePath: string;
  networkInfo: BitcoinNetworkInfo;
  dust: number;
  feeHandler: () => Promise<Record<GasPriceTypes, number>>;
  NFTHandler?: (
    network: BaseNetwork,
    address: string,
  ) => Promise<NFTCollection[]>;
  activityHandler: (
    network: BaseNetwork,
    address: string,
  ) => Promise<Activity[]>;
  apiType: typeof HaskoinAPI | typeof SSAPI | typeof FiroAPI;
}

export const getAddress = (pubkey: string, network: BitcoinNetworkInfo) => {
  if (pubkey.length >= 144 || pubkey.length < 64) {
    return pubkey;
  }
  const { address } = payments[network.paymentType]({
    network,
    pubkey: hexToBuffer(pubkey),
  });
  return address as string;
};
export class BitcoinNetwork extends BaseNetwork {
  public assets: BaseToken[] = [];
  public networkInfo: BitcoinNetworkInfo;
  public dust: number;
  private activityHandler: (
    network: BaseNetwork,
    address: string,
  ) => Promise<Activity[]>;
  feeHandler: () => Promise<Record<GasPriceTypes, number>>;
  NFTHandler?: (
    network: BaseNetwork,
    address: string,
  ) => Promise<NFTCollection[]>;
  constructor(options: BitcoinNetworkOptions) {
    const api = async () => {
      const api = new options.apiType(options.node, options.networkInfo);
      await api.init();
      return api as BitcoinAPI;
    };

    const baseOptions: BaseNetworkOptions = {
      identicon: createIcon,
      signer: [SignerType.secp256k1btc],
      provider: ProviderName.bitcoin,
      displayAddress: (pubkey: string) =>
        getAddress(pubkey, options.networkInfo),
      api,
      ...options,
    };
    super(baseOptions);
    this.activityHandler = options.activityHandler;
    this.networkInfo = options.networkInfo;
    this.feeHandler = options.feeHandler;
    this.NFTHandler = options.NFTHandler;
    this.dust = options.dust;
  }

  public async getAllTokens(pubkey: string): Promise<BaseToken[]> {
    const assets = await this.getAllTokenInfo(pubkey);
    return assets.map(token => {
      const bTokenOptions: BaseTokenOptions = {
        decimals: token.decimals,
        icon: token.icon,
        name: token.name,
        symbol: token.symbol,
        balance: token.balance,
        price: token.value,
        coingeckoID: this.coingeckoID,
      };
      return new BTCToken(bTokenOptions);
    });
  }

  public async getAllTokenInfo(pubkey: string): Promise<AssetsType[]> {
    const api = await this.api();
    const balance = await api.getBalance(pubkey);

    let marketData: (CoinGeckoTokenMarket | null)[] = [];
    if (this.coingeckoID) {
      const market = new MarketData();
      marketData = await market.getMarketData([this.coingeckoID]);
    }
    const userBalance = fromBase(balance, this.decimals);
    const usdBalance = new BigNumber(userBalance).times(
      marketData[0]?.current_price ?? 0,
    );
    const balanceTotal = await getBalanceTotal({
      networkName: this.currencyName,
      publicBalance: userBalance,
      decimals: this.decimals,
    });

    const nativeAsset: AssetsType = {
      balance: balance,
      balancef: formatFloatingPointValue(userBalance).value,
      balanceUSD: usdBalance.toNumber(),
      balanceUSDf: usdBalance.toString(),
      icon: this.icon,
      name: this.name_long,
      symbol: this.currencyName,
      value: marketData[0]?.current_price?.toString() ?? '0',
      valuef: marketData[0]?.current_price?.toString() ?? '0',
      balanceTotal,
      contract: '',
      decimals: this.decimals,
      sparkline: marketData.length
        ? new Sparkline(marketData[0]!.sparkline_in_24h.price, 25).dataValues
        : '',
      priceChangePercentage: marketData.length
        ? marketData[0]!.price_change_percentage_24h_in_currency
        : 0,
    };
    return [nativeAsset];
  }
  public getAllActivity(address: string): Promise<Activity[]> {
    return this.activityHandler(this, address);
  }
}
