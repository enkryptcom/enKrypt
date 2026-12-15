import cacheFetch from '@/libs/cache-fetch';
import { MEW_API_URL } from '@/configs/constants';

// MEW web app's API: the same list MEW uses to tell tokenized stocks (Ondo
// Global Markets) from crypto (MyEtherWallet src/stores/stocksStore.ts).
const STOCKS_ADDRESSES_URL = `${MEW_API_URL}/v1/web/stocks/addresses`;
const CACHE_TTL = 1000 * 60 * 60 * 6;

interface StocksAddressesResponseItem {
  symbol: string;
  stockAlias?: string;
  addresses: { address: string; chainName: string | null }[];
}

/** Lowercased contract address → the stock's name ('' when the API has none). */
export type StockAddresses = Map<string, string>;

let stockAddresses: Promise<StockAddresses> | null = null;

/**
 * Every tokenized stock's contract address (any chain) with its company
 * name, e.g. "American Airlines Group". Fetched once per session (and cached
 * in storage for 6h). A failed request gives an empty map, so every token
 * counts as crypto, and the next call tries again.
 */
export const getStockAddresses = (): Promise<StockAddresses> => {
  if (!stockAddresses) {
    stockAddresses = cacheFetch(
      {
        url: STOCKS_ADDRESSES_URL,
        // cacheFetch keys its cache on these options. The header changes the
        // key, so a list cached before names were stored (addresses only)
        // is never read again.
        headers: { Accept: 'application/json' },
        // Store only [address, name] pairs, not icons and chain metadata.
        // Anything but a list is an error response: throw so it isn't cached.
        postProcess: (json: StocksAddressesResponseItem[]) => {
          if (!Array.isArray(json)) {
            throw new Error('Unexpected stocks addresses response');
          }
          return json.flatMap(stock =>
            stock.addresses.map(a => [
              a.address.toLowerCase(),
              stock.stockAlias ?? '',
            ]),
          );
        },
      },
      CACHE_TTL,
    )
      .then((entries: [string, string][]) => new Map(entries))
      .catch(e => {
        console.error(e);
        stockAddresses = null;
        return new Map<string, string>();
      });
  }
  return stockAddresses;
};

/** Whether a token contract is a tokenized stock, per the MEW list. */
export const isStockAddress = (
  stocks: StockAddresses,
  contract?: string,
): boolean => !!contract && stocks.has(contract.toLowerCase());

/** The stock's company name for a token contract, or undefined. */
export const stockAlias = (
  stocks: StockAddresses,
  contract?: string,
): string | undefined =>
  (contract && stocks.get(contract.toLowerCase())) || undefined;
