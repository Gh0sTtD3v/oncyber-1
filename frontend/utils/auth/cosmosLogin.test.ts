/** @jest-environment node */
import { secp256k1 } from "@noble/curves/secp256k1";
import { ripemd160 } from "@noble/hashes/legacy";
import { sha256 } from "@noble/hashes/sha2";

import { cosmosAddressFromBytes } from "@utils/cosmosAddress";

import { adr36SignBytes, verifyCosmos } from "./cosmosLogin";

const NONCE =
    "Welcome to Oncyber! Sign this message to sign in. (Session id: 42)";

function account(seed: number) {
    const secret = new Uint8Array(32).fill(seed);
    const publicKey = secp256k1.getPublicKey(secret, true);
    const address = cosmosAddressFromBytes(ripemd160(sha256(publicKey)));
    return { secret, publicKey, address };
}

/** What Keplr's signArbitrary returns, made the same way. */
function sign(seed: number, nonce = NONCE, signer?: string) {
    const { secret, publicKey, address } = account(seed);
    const signature = secp256k1
        .sign(sha256(adr36SignBytes(signer || address, nonce)), secret, {
            prehash: false,
        })
        .toCompactRawBytes();
    return {
        address,
        publicKey: Buffer.from(publicKey).toString("base64"),
        sig: Buffer.from(signature).toString("base64"),
    };
}

describe("adr36SignBytes", () => {
    it("serialises the sign doc with sorted keys, as wallets sign it", () => {
        const json = new TextDecoder().decode(
            adr36SignBytes("cosmos1abc", "hi")
        );
        expect(json).toBe(
            '{"account_number":"0","chain_id":"","fee":{"amount":[],"gas":"0"},"memo":"","msgs":[{"type":"sign/MsgSignData","value":{"data":"aGk=","signer":"cosmos1abc"}}],"sequence":"0"}'
        );
    });

    it("escapes <, > and & the way amino JSON does", () => {
        const json = new TextDecoder().decode(adr36SignBytes("a<b>&", "x"));
        expect(json).toContain('"signer":"a\\u003cb\\u003e\\u0026"');
    });
});

describe("verifyCosmos", () => {
    it("accepts the account's signature of the nonce", () => {
        const { address, publicKey, sig } = sign(7);
        expect(address.startsWith("cosmos1")).toBe(true);
        expect(verifyCosmos({ publicKey, sig }, address, NONCE)).toBe(true);
    });

    it("refuses another nonce", () => {
        const { address, publicKey, sig } = sign(7);
        expect(verifyCosmos({ publicKey, sig }, address, NONCE + "!")).toBe(
            false
        );
    });

    it("refuses a key that is not the owner's", () => {
        const { publicKey, sig } = sign(7);
        const other = account(8).address;
        expect(verifyCosmos({ publicKey, sig }, other, NONCE)).toBe(false);
    });

    it("refuses a signature made for another signer", () => {
        const other = account(8).address;
        const { address, publicKey, sig } = sign(7, NONCE, other);
        expect(verifyCosmos({ publicKey, sig }, address, NONCE)).toBe(false);
    });

    it("verifies over sha256 of the sign doc once, as Keplr signs", () => {
        const { secret, publicKey, address } = account(7);
        const twice = secp256k1
            .sign(sha256(adr36SignBytes(address, NONCE)), secret, {
                prehash: true,
            })
            .toCompactRawBytes();
        expect(
            verifyCosmos(
                {
                    publicKey: Buffer.from(publicKey).toString("base64"),
                    sig: Buffer.from(twice).toString("base64"),
                },
                address,
                NONCE
            )
        ).toBe(false);
    });

    it.each([
        [{}],
        [{ publicKey: "AAAA", sig: "AAAA" }],
        [{ publicKey: "not base64 at all", sig: 42 as any }],
    ])("fails closed on missing or malformed input %#", (input) => {
        expect(verifyCosmos(input, account(7).address, NONCE)).toBe(false);
    });
});
