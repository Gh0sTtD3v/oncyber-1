import { secp256k1 } from "@noble/curves/secp256k1";
import { ripemd160 } from "@noble/hashes/legacy";
import { sha256 } from "@noble/hashes/sha2";

import { cosmosAddressFromBytes } from "@utils/cosmosAddress";

/**
 * A Cosmos sign-in is an ADR-36 off-chain signature (Keplr's
 * `signArbitrary`) over the server nonce. Verifying it needs no network: the
 * public key must hash to the signing address and sign the exact sign doc
 * the wallet built.
 */

function base64(bytes: Uint8Array) {
    return Buffer.from(bytes).toString("base64");
}

/** Keys sorted at every level, the way amino JSON sign docs are serialised. */
function sortedJson(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(sortedJson).join(",")}]`;
    if (value && typeof value === "object") {
        const entries = Object.keys(value)
            .sort()
            .map((key) => `${JSON.stringify(key)}:${sortedJson(value[key])}`);
        return `{${entries.join(",")}}`;
    }
    return JSON.stringify(value);
}

/** The bytes an ADR-36 wallet signs for `data` from `signer`. */
export function adr36SignBytes(signer: string, data: string) {
    const doc = {
        chain_id: "",
        account_number: "0",
        sequence: "0",
        fee: { gas: "0", amount: [] },
        msgs: [
            {
                type: "sign/MsgSignData",
                value: {
                    signer,
                    data: base64(new TextEncoder().encode(data)),
                },
            },
        ],
        memo: "",
    };
    // Wallets escape these three, as Cosmos SDK amino JSON does.
    const json = sortedJson(doc)
        .replace(/&/g, "\\u0026")
        .replace(/</g, "\\u003c")
        .replace(/>/g, "\\u003e");
    return new TextEncoder().encode(json);
}

export interface CosmosLoginSignature {
    publicKey?: string;
    sig?: string;
}

/** True when `sig` proves `owner` signed `nonce`. Fails closed. */
export function verifyCosmos(
    { publicKey, sig }: CosmosLoginSignature,
    owner: string,
    nonce: string
) {
    if (!publicKey || !sig || !owner || !nonce) return false;
    try {
        const key = new Uint8Array(Buffer.from(publicKey, "base64"));
        const signature = new Uint8Array(Buffer.from(sig, "base64"));
        if (key.length !== 33 || signature.length !== 64) return false;

        const address = cosmosAddressFromBytes(ripemd160(sha256(key)));
        if (address !== owner) return false;

        // The wallet signs sha256 of the sign doc, hashed once here; noble
        // must not hash it again (`prehash` defaults to true from noble v2).
        return secp256k1.verify(
            signature,
            sha256(adr36SignBytes(owner, nonce)),
            key,
            { format: "compact", prehash: false, lowS: true }
        );
    } catch {
        return false;
    }
}
