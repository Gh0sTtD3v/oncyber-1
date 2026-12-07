import { bech32 } from "@scure/base";

import {
    cosmosAddressFromBytes,
    isCosmosAddress,
    isCosmosContract,
    toCosmosAddress,
} from "./cosmosAddress";

const ACCOUNT = cosmosAddressFromBytes(new Uint8Array(20).fill(1));
const CONTRACT = cosmosAddressFromBytes(new Uint8Array(32).fill(2));
const STARS = bech32.encode(
    "stars",
    bech32.toWords(new Uint8Array(20).fill(1))
);

describe("cosmos addresses", () => {
    it("reads Hub accounts and contracts", () => {
        expect(isCosmosAddress(ACCOUNT)).toBe(true);
        expect(isCosmosAddress(CONTRACT)).toBe(true);
        expect(isCosmosContract(CONTRACT)).toBe(true);
        expect(isCosmosContract(ACCOUNT)).toBe(false);
    });

    it("reads an old stars1 address as the same cosmos1 account", () => {
        expect(isCosmosAddress(STARS)).toBe(true);
        expect(toCosmosAddress(STARS)).toBe(ACCOUNT);
        expect(toCosmosAddress(ACCOUNT)).toBe(ACCOUNT);
    });

    it.each([
        "",
        "cosmos1",
        ACCOUNT.slice(0, -1) + (ACCOUNT.endsWith("q") ? "p" : "q"),
        ACCOUNT.toUpperCase(),
        bech32.encode("osmo", bech32.toWords(new Uint8Array(20))),
        "0x76db02500f7631d57bc2dcdca9d4cf782b99e119",
        "tz1VSUr8wwNhLAzempoch5d6hLRiTh8Cjcjb",
    ])("refuses %p", (addr) => {
        expect(isCosmosAddress(addr)).toBe(false);
        expect(toCosmosAddress(addr)).toBeNull();
    });
});
