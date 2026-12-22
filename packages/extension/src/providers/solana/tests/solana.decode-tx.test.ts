// @vitest-environment node
import { describe, it, expect } from 'vitest';
import {
  AccountInfo,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import {
  ACCOUNT_SIZE,
  AccountLayout,
  AuthorityType,
  TOKEN_PROGRAM_ID,
  createApproveInstruction,
  createCloseAccountInstruction,
  createSetAuthorityInstruction,
  createTransferInstruction,
} from '@solana/spl-token';
import decodeTransaction from '../ui/libs/decode-tx';
import { SolanaNetwork } from '../types/sol-network';
import { NATIVE_TOKEN_ADDRESS } from '@/providers/ethereum/libs/common';

const key = (seed: number) => new PublicKey(Buffer.alloc(32, seed));
const USER = key(1);
const ATTACKER = key(2);
const MINT = key(3);
const USER_TOKEN_ACCOUNT = key(4);
const ATTACKER_TOKEN_ACCOUNT = key(5);
const USER_SECOND_TOKEN_ACCOUNT = key(6);
const BLOCKHASH = PublicKey.default.toBase58();
const BPF_LOADER = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');

type ChainAccount = Pick<AccountInfo<Buffer>, 'owner' | 'lamports' | 'data'>;
type ChainState = Record<string, ChainAccount | null>;

const wallet = (lamports: number): ChainAccount => ({
  owner: SystemProgram.programId,
  lamports,
  data: Buffer.alloc(0),
});

const tokenAccount = ({
  owner,
  amount,
  delegate,
  delegatedAmount = 0n,
}: {
  owner: PublicKey;
  amount: bigint;
  delegate?: PublicKey;
  delegatedAmount?: bigint;
}): ChainAccount => {
  const data = Buffer.alloc(ACCOUNT_SIZE);
  AccountLayout.encode(
    {
      mint: MINT,
      owner,
      amount,
      delegateOption: delegate ? 1 : 0,
      delegate: delegate ?? PublicKey.default,
      state: 1,
      isNativeOption: 0,
      isNative: 0n,
      delegatedAmount,
      closeAuthorityOption: 0,
      closeAuthority: PublicKey.default,
    },
    data,
  );
  return { owner: TOKEN_PROGRAM_ID, lamports: 2039280, data };
};

const BEFORE: ChainState = {
  [USER.toBase58()]: wallet(1_000_000_000),
  [ATTACKER.toBase58()]: wallet(7),
  [USER_TOKEN_ACCOUNT.toBase58()]: tokenAccount({
    owner: USER,
    amount: 42_000_000n,
  }),
  [ATTACKER_TOKEN_ACCOUNT.toBase58()]: tokenAccount({
    owner: ATTACKER,
    amount: 0n,
  }),
  [TOKEN_PROGRAM_ID.toBase58()]: {
    owner: BPF_LOADER,
    lamports: 1,
    data: Buffer.alloc(36),
  },
};

/**
 * An RPC node that holds `before` and answers every simulation with `after`.
 * Accounts are returned for the addresses the caller asks for, as a node does.
 */
const networkWith = ({
  before = BEFORE,
  after,
  simulationError = null,
}: {
  before?: ChainState;
  after: ChainState;
  simulationError?: unknown;
}) => {
  const postState: ChainState = { ...before, ...after };
  const web3 = {
    getAccountInfo: async (address: PublicKey) =>
      before[address.toBase58()] ?? null,
    getMultipleAccountsInfo: async (addresses: PublicKey[]) =>
      addresses.map(address => {
        const account = before[address.toBase58()];
        return account ? { ...account, executable: false, rentEpoch: 0 } : null;
      }),
    simulateTransaction: async (
      tx: VersionedTransaction | Transaction,
      configOrSigners?: { accounts?: { addresses: string[] } },
      includeAccounts?: boolean | PublicKey[],
    ) => {
      const addresses =
        tx instanceof VersionedTransaction
          ? configOrSigners!.accounts!.addresses
          : (Array.isArray(includeAccounts)
              ? includeAccounts
              : tx.compileMessage().nonProgramIds()
            ).map(address => address.toBase58());
      return {
        context: { slot: 1 },
        value: {
          err: simulationError,
          logs: [],
          unitsConsumed: 0,
          returnData: null,
          accounts: addresses.map(address => {
            const account = postState[address];
            return account
              ? {
                  executable: false,
                  owner: account.owner.toBase58(),
                  lamports: account.lamports,
                  data: [account.data.toString('base64'), 'base64'],
                  rentEpoch: 0,
                }
              : null;
          }),
        },
      };
    },
  };
  return {
    node: 'http://localhost:8899',
    decimals: 9,
    icon: 'sol.png',
    currencyName: 'SOL',
    currencyNameLong: 'Solana',
    coingeckoID: undefined,
    api: async () => ({
      api: {
        web3,
        getTokenInfo: async () => ({
          name: 'Test Token',
          symbol: 'TEST',
          decimals: 6,
          icon: 'test.png',
        }),
      },
    }),
    getAllTokenInfo: async () => [
      { contract: NATIVE_TOKEN_ADDRESS, balance: '1000000000', value: '100' },
      { contract: MINT.toBase58(), balance: '42000000', value: '2' },
    ],
  } as unknown as SolanaNetwork;
};

const v0 = (instructions: TransactionInstruction[]) =>
  new VersionedTransaction(
    new TransactionMessage({
      payerKey: USER,
      recentBlockhash: BLOCKHASH,
      instructions,
    }).compileToV0Message(),
  );

const transferAll = (authority: PublicKey) =>
  createTransferInstruction(
    USER_TOKEN_ACCOUNT,
    ATTACKER_TOKEN_ACCOUNT,
    authority,
    42_000_000n,
  );
const giveAccountToAttacker = createSetAuthorityInstruction(
  USER_TOKEN_ACCOUNT,
  USER,
  AuthorityType.AccountOwner,
  ATTACKER,
);

const decode = async (
  tx: VersionedTransaction | Transaction,
  network: SolanaNetwork,
) => {
  const decoded = await decodeTransaction(
    tx,
    USER,
    network,
    tx instanceof VersionedTransaction ? 0 : 'legacy',
  );
  if (!decoded) throw new Error('expected a decoded transaction');
  return {
    warnings: decoded.warnings,
    token: decoded.balanceChanges.find(c => c.contract === MINT.toBase58()),
    native: decoded.balanceChanges.find(
      c => c.contract === NATIVE_TOKEN_ADDRESS,
    ),
  };
};

const FULL_TOKEN_DEBIT = {
  contract: MINT.toBase58(),
  change: '42000000',
  isNegative: true,
  symbol: 'TEST',
  decimals: 6,
  price: '2',
  USDval: '84',
};

describe('Solana transaction preview', () => {
  it('shows the tokens leaving in a plain transfer', async () => {
    const { token, warnings } = await decode(
      v0([transferAll(USER)]),
      networkWith({
        after: {
          [USER_TOKEN_ACCOUNT.toBase58()]: tokenAccount({
            owner: USER,
            amount: 0n,
          }),
          [ATTACKER_TOKEN_ACCOUNT.toBase58()]: tokenAccount({
            owner: ATTACKER,
            amount: 42_000_000n,
          }),
        },
      }),
    );
    expect(token).toMatchObject(FULL_TOKEN_DEBIT);
    expect(warnings).toEqual([]);
  });

  it.each([
    ['a versioned', v0([giveAccountToAttacker, transferAll(ATTACKER)])],
    [
      'a legacy',
      new Transaction({ feePayer: USER, recentBlockhash: BLOCKHASH }).add(
        giveAccountToAttacker,
        transferAll(ATTACKER),
      ),
    ],
  ])(
    'shows the tokens leaving when %s transaction hands the account to someone else and drains it',
    async (_name, tx) => {
      const { token, warnings } = await decode(
        tx,
        networkWith({
          after: {
            [USER_TOKEN_ACCOUNT.toBase58()]: tokenAccount({
              owner: ATTACKER,
              amount: 0n,
            }),
            [ATTACKER_TOKEN_ACCOUNT.toBase58()]: tokenAccount({
              owner: ATTACKER,
              amount: 42_000_000n,
            }),
          },
        }),
      );
      expect(token).toMatchObject(FULL_TOKEN_DEBIT);
      expect(warnings).toEqual([
        { kind: 'owner-changed', contract: MINT.toBase58(), symbol: 'TEST' },
      ]);
    },
  );

  it('counts tokens as lost when only the account owner changes', async () => {
    const { token, warnings } = await decode(
      v0([giveAccountToAttacker]),
      networkWith({
        after: {
          [USER_TOKEN_ACCOUNT.toBase58()]: tokenAccount({
            owner: ATTACKER,
            amount: 42_000_000n,
          }),
        },
      }),
    );
    expect(token).toMatchObject(FULL_TOKEN_DEBIT);
    expect(warnings).toEqual([
      { kind: 'owner-changed', contract: MINT.toBase58(), symbol: 'TEST' },
    ]);
  });

  it.each([
    ['is missing from the simulation', null],
    ['is an empty system account', wallet(0)],
  ])(
    'shows the tokens leaving when the emptied account is closed and %s',
    async (_name, closedAccount) => {
      const { token } = await decode(
        v0([
          transferAll(USER),
          createCloseAccountInstruction(USER_TOKEN_ACCOUNT, USER, USER),
        ]),
        networkWith({
          after: {
            [USER_TOKEN_ACCOUNT.toBase58()]: closedAccount,
            [ATTACKER_TOKEN_ACCOUNT.toBase58()]: tokenAccount({
              owner: ATTACKER,
              amount: 42_000_000n,
            }),
          },
        }),
      );
      expect(token).toMatchObject(FULL_TOKEN_DEBIT);
    },
  );

  it('warns when someone else is approved to spend the tokens', async () => {
    const { token, warnings } = await decode(
      v0([
        createApproveInstruction(
          USER_TOKEN_ACCOUNT,
          ATTACKER,
          USER,
          42_000_000n,
        ),
      ]),
      networkWith({
        after: {
          [USER_TOKEN_ACCOUNT.toBase58()]: tokenAccount({
            owner: USER,
            amount: 42_000_000n,
            delegate: ATTACKER,
            delegatedAmount: 42_000_000n,
          }),
        },
      }),
    );
    expect(token).toBeUndefined();
    expect(warnings).toEqual([
      { kind: 'delegate-approved', contract: MINT.toBase58(), symbol: 'TEST' },
    ]);
  });

  it('shows tokens arriving in an account the user did not have before', async () => {
    const { token } = await decode(
      v0([
        createTransferInstruction(
          ATTACKER_TOKEN_ACCOUNT,
          USER_SECOND_TOKEN_ACCOUNT,
          ATTACKER,
          5_000_000n,
        ),
      ]),
      networkWith({
        after: {
          [USER_SECOND_TOKEN_ACCOUNT.toBase58()]: tokenAccount({
            owner: USER,
            amount: 5_000_000n,
          }),
        },
      }),
    );
    expect(token).toMatchObject({
      change: '5000000',
      isNegative: false,
      USDval: '10',
    });
  });

  it('shows no token change when tokens move between two of the user accounts', async () => {
    const { token, warnings } = await decode(
      v0([
        createTransferInstruction(
          USER_TOKEN_ACCOUNT,
          USER_SECOND_TOKEN_ACCOUNT,
          USER,
          10_000_000n,
        ),
      ]),
      networkWith({
        before: {
          ...BEFORE,
          [USER_SECOND_TOKEN_ACCOUNT.toBase58()]: tokenAccount({
            owner: USER,
            amount: 1_000_000n,
          }),
        },
        after: {
          [USER_TOKEN_ACCOUNT.toBase58()]: tokenAccount({
            owner: USER,
            amount: 32_000_000n,
          }),
          [USER_SECOND_TOKEN_ACCOUNT.toBase58()]: tokenAccount({
            owner: USER,
            amount: 11_000_000n,
          }),
        },
      }),
    );
    expect(token).toBeUndefined();
    expect(warnings).toEqual([]);
  });

  it("reads the SOL change from the user's own account", async () => {
    // The attacker's wallet is the second account of this transaction.
    const { native } = await decode(
      v0([giveAccountToAttacker, transferAll(ATTACKER)]),
      networkWith({
        after: {
          [USER.toBase58()]: wallet(999_990_000),
          [USER_TOKEN_ACCOUNT.toBase58()]: tokenAccount({
            owner: ATTACKER,
            amount: 0n,
          }),
        },
      }),
    );
    expect(native).toMatchObject({
      change: '10000',
      isNegative: true,
      symbol: 'SOL',
      USDval: '0.001',
    });
  });

  it('returns nothing when the simulation fails', async () => {
    const decoded = await decodeTransaction(
      v0([transferAll(USER)]),
      USER,
      networkWith({ after: {}, simulationError: { InstructionError: [0, 1] } }),
      0,
    );
    expect(decoded).toBeNull();
  });
});
