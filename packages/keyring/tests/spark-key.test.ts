import { describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "@enkryptcom/utils";
import { Storage } from "@enkryptcom/storage";
import KeyRing from "../src";

describe("Spark spend key", () => {
  // Fixed BIP32 vectors at m/44'/136'/0'/6/1, including the historical wallet.
  it.each([
    ["", "0xb0683c1e3c798a3d6171b3673a588e01fe7059e8ee41da5c908adbbaa3e518f5"],
    [
      "test",
      "0xa4d436b2c14835819fe62ee6aef715d7f274663b9348053ba2e15d2d608d7b63",
    ],
  ])(
    "uses the unlocked mnemonic with extra word %j",
    { timeout: 20_000 },
    async (extraWord, expected) => {
      const storage = new Storage("keyring", { storage: new MemoryStorage() });
      const keyring = new KeyRing(storage, 60_000);
      await keyring.init("password", {
        mnemonic:
          "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about",
        extraWord,
      });
      await expect(keyring.getSparkSpendKey()).rejects.toThrow();
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      try {
        await keyring.unlockMnemonic("password");
        vi.advanceTimersByTime(59_000);
        await expect(keyring.getSparkSpendKey()).resolves.toBe(expected);
        const pending = keyring.getSparkSpendKey();
        vi.advanceTimersByTime(1_000);
        await expect(pending).rejects.toThrow();
        expect(keyring.isLocked()).toBe(true);
        await expect(keyring.getSparkSpendKey()).rejects.toThrow();
      } finally {
        vi.useRealTimers();
      }
    },
  );
});
