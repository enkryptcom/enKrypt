import { NATIVE_TOKEN_ADDRESS } from '@/providers/ethereum/libs/common';
import {
  ACCOUNT_SIZE,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  unpackAccount,
} from '@solana/spl-token';
import {
  AccountInfo,
  VersionedTransaction,
  PublicKey,
  Transaction,
  TransactionVersion,
  AddressLookupTableProgram,
  AddressLookupTableAccount,
} from '@solana/web3.js';
import SolanaAPI from '@/providers/solana/libs/api';
import { SolanaNetwork } from '../../types/sol-network';
import BigNumber from 'bignumber.js';
import { fromBase } from '@enkryptcom/utils';
import MarketData from '@/libs/market-data';

export interface DecodedTxResponseType {
  contract: string;
  decimals: number;
  icon: string;
  /** Absolute change in base units */
  change: string;
  isNegative: boolean;
  name: string;
  symbol: string;
  USDval: string;
  price: string;
}
/** A change the balance rows can't express, shown to the user as a warning */
export interface DecodedTxWarning {
  kind: 'owner-changed' | 'delegate-approved';
  contract: string;
  symbol: string;
}
export interface DecodedTxResult {
  balanceChanges: DecodedTxResponseType[];
  warnings: DecodedTxWarning[];
}
const assetFetch = (
  node: string,
  method: string,
  params: any,
): Promise<any> => {
  return fetch(node, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 'rpd-op-123',
      method,
      params,
    }),
  }).then(res => res.json());
};

export async function fetchRelevantAddresses(
  solAPI: SolanaAPI,
  lookupTableKeys: PublicKey[],
  relevantIndexes: Set<number>,
): Promise<PublicKey[]> {
  const relevantAddresses: PublicKey[] = [];

  for (const key of lookupTableKeys) {
    const accountInfo = await solAPI.web3.getAccountInfo(key);
    if (
      accountInfo?.data &&
      accountInfo.owner.equals(AddressLookupTableProgram.programId)
    ) {
      try {
        const lookupTableAccount = AddressLookupTableAccount.deserialize(
          accountInfo.data,
        );
        if (lookupTableAccount && lookupTableAccount.addresses) {
          // FIX: awaited for-loop instead of forEach(async …)
          for (
            let index = 0;
            index < lookupTableAccount.addresses.length;
            index++
          ) {
            const address = lookupTableAccount.addresses[index];
            if (!relevantIndexes.has(index)) continue;

            const addressInfo = await solAPI.web3.getAccountInfo(address);
            if (
              (addressInfo?.owner.toBase58() === TOKEN_PROGRAM_ID.toBase58() ||
                addressInfo?.owner.toBase58() ===
                  TOKEN_2022_PROGRAM_ID.toBase58()) &&
              addressInfo.data.length >= ACCOUNT_SIZE
            ) {
              relevantAddresses.push(address);
            }
          }
        }
      } catch {
        console.error('Failed to deserialize address lookup table account');
      }
    }
  }

  return relevantAddresses;
}

const MAX_ACCOUNTS_PER_REQUEST = 100;

interface TokenAccountState {
  mint: string;
  owner: string;
  amount: bigint;
  delegate: string | null;
  delegatedAmount: bigint;
}

const parseTokenAccount = (
  address: PublicKey,
  info: AccountInfo<Buffer> | null,
): TokenAccountState | null => {
  if (!info) return null;
  const programId = [TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID].find(id =>
    id.equals(info.owner),
  );
  if (!programId) return null;
  try {
    const account = unpackAccount(address, info, programId);
    if (!account.isInitialized) return null;
    return {
      mint: account.mint.toBase58(),
      owner: account.owner.toBase58(),
      amount: account.amount,
      delegate: account.delegate ? account.delegate.toBase58() : null,
      delegatedAmount: account.delegatedAmount,
    };
  } catch {
    // mints, multisigs and anything else that is not a token account
    return null;
  }
};

/** Every account the transaction can touch, with the user's own first */
const getAccountKeys = async (
  tx: VersionedTransaction | Transaction,
  from: PublicKey,
  solAPI: SolanaAPI,
): Promise<PublicKey[]> => {
  const keys: PublicKey[] = [from];
  if ('message' in tx) {
    const relevantIndexes = new Set<number>();
    tx.message.addressTableLookups.forEach(lookup => {
      lookup.writableIndexes.forEach(index => relevantIndexes.add(index));
      lookup.readonlyIndexes.forEach(index => relevantIndexes.add(index));
    });
    const lookupTableAccounts = await fetchRelevantAddresses(
      solAPI,
      tx.message.addressTableLookups.map(
        lookup => new PublicKey(lookup.accountKey),
      ),
      relevantIndexes,
    );
    keys.push(...tx.message.staticAccountKeys, ...lookupTableAccounts);
  } else {
    if (tx.feePayer) keys.push(tx.feePayer);
    tx.instructions.forEach(instruction =>
      keys.push(...instruction.keys.map(k => k.pubkey)),
    );
  }
  const seen = new Set<string>();
  return keys.filter(k => {
    const address = k.toBase58();
    if (seen.has(address)) return false;
    seen.add(address);
    return true;
  });
};

const getAccountsBefore = async (
  solAPI: SolanaAPI,
  keys: PublicKey[],
): Promise<(AccountInfo<Buffer> | null)[]> => {
  const chunks: PublicKey[][] = [];
  for (let i = 0; i < keys.length; i += MAX_ACCOUNTS_PER_REQUEST) {
    chunks.push(keys.slice(i, i + MAX_ACCOUNTS_PER_REQUEST));
  }
  const infos = await Promise.all(
    chunks.map(chunk => solAPI.web3.getMultipleAccountsInfo(chunk)),
  );
  return infos.flat();
};

const decodeTransaction = async (
  tx: VersionedTransaction | Transaction,
  from: PublicKey,
  network: SolanaNetwork,
  version: TransactionVersion,
): Promise<DecodedTxResult | null> => {
  const solAPI = (await network.api()).api as SolanaAPI;
  const allBalances = await network.getAllTokenInfo(from.toBase58());
  const marketData = new MarketData();
  const user = from.toBase58();
  const keys = await getAccountKeys(tx, from, solAPI);
  const accountsBefore = await getAccountsBefore(solAPI, keys);
  const result = await (version !== 'legacy'
    ? solAPI.web3.simulateTransaction(tx as VersionedTransaction, {
        accounts: {
          addresses: keys.map(k => k.toBase58()),
          encoding: 'base64',
        },
      })
    : solAPI.web3.simulateTransaction(tx as Transaction, undefined, keys));
  if (result.value.err) return null;
  const simulatedAccounts = result.value.accounts;
  // Without the state of every account the preview would be incomplete
  if (!simulatedAccounts || simulatedAccounts.length !== keys.length)
    return null;
  const accountsAfter = simulatedAccounts.map(
    (account): AccountInfo<Buffer> | null =>
      account
        ? {
            executable: account.executable,
            owner: new PublicKey(account.owner),
            lamports: account.lamports,
            data: Buffer.from(account.data[0], 'base64'),
            rentEpoch: account.rentEpoch,
          }
        : null,
  );

  // What the user holds is compared account by account, before and after.
  // An account that is no longer the user's afterwards (closed, or handed to
  // another owner) counts as its whole balance leaving.
  const tokens = new Map<
    string,
    { amount: bigint; warning?: DecodedTxWarning['kind'] }
  >();
  const tokenOf = (mint: string) => {
    const token = tokens.get(mint) ?? { amount: 0n };
    tokens.set(mint, token);
    return token;
  };
  keys.forEach((key, index) => {
    const before = parseTokenAccount(key, accountsBefore[index]);
    const after = parseTokenAccount(key, accountsAfter[index]);
    const ownedBefore = before !== null && before.owner === user;
    const ownedAfter = after !== null && after.owner === user;
    if (ownedBefore) tokenOf(before.mint).amount -= before.amount;
    if (ownedAfter) tokenOf(after.mint).amount += after.amount;
    if (ownedBefore && after !== null && !ownedAfter) {
      tokenOf(before.mint).warning = 'owner-changed';
    } else if (
      ownedBefore &&
      ownedAfter &&
      after.delegate !== null &&
      after.delegatedAmount > 0n &&
      (after.delegate !== before.delegate ||
        after.delegatedAmount > before.delegatedAmount)
    ) {
      tokenOf(after.mint).warning ??= 'delegate-approved';
    }
  });
  const userIndex = keys.findIndex(k => k.equals(from));
  const nativeChange =
    BigInt(accountsAfter[userIndex]?.lamports ?? 0) -
    BigInt(accountsBefore[userIndex]?.lamports ?? 0);

  const tokenDetails = await Promise.all(
    [...tokens.entries()]
      .filter(([, token]) => token.amount !== 0n || token.warning)
      .map(async ([contract, token]) => ({
        ...(await solAPI.getTokenInfo(contract)),
        ...token,
        contract,
      })),
  );
  const changes = [
    {
      amount: nativeChange,
      cgId: network.coingeckoID,
      contract: NATIVE_TOKEN_ADDRESS,
      decimals: network.decimals,
      icon: network.icon,
      name: network.currencyNameLong,
      symbol: network.currencyName,
    },
    ...tokenDetails.filter(token => token.amount !== 0n),
  ];
  const balanceChanges: DecodedTxResponseType[] = [];
  for (const token of changes) {
    const isNegative = token.amount < 0n;
    const res: DecodedTxResponseType = {
      change: (isNegative ? -token.amount : token.amount).toString(),
      contract: token.contract,
      decimals: token.decimals,
      icon: token.icon || '',
      isNegative,
      name: token.name,
      symbol: token.symbol,
      price: '0',
      USDval: '0',
    };
    const balInfo = allBalances.find(b => b.contract === token.contract);
    if (balInfo) {
      res.price = balInfo.value;
    } else if (token.cgId) {
      const val = await marketData.getMarketData([token.cgId]);
      res.price = (val[0]?.current_price ?? 0).toString();
    }
    res.USDval = new BigNumber(res.price)
      .times(fromBase(res.change, res.decimals))
      .toString();
    if (token.decimals === 0) {
      const assetDetails = await assetFetch(network.node, 'getAsset', {
        id: token.contract,
      }).catch(() => {
        return null;
      });
      if (assetDetails) {
        res.icon = `https://img.mewapi.io/?image=${assetDetails.result.content.links.image}`;
        res.name = assetDetails.result.content.metadata.name;
        res.symbol = assetDetails.result.content.metadata.symbol;
      }
    }
    balanceChanges.push(res);
  }
  // outgoing amounts first
  balanceChanges.sort((a, b) => Number(b.isNegative) - Number(a.isNegative));
  const warnings = tokenDetails.flatMap(
    ({ warning, contract, symbol }): DecodedTxWarning[] =>
      warning ? [{ kind: warning, contract, symbol }] : [],
  );
  return { balanceChanges, warnings };
};

export default decodeTransaction;
