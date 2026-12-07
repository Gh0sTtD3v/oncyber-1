import type {
    CosmosConnection,
    EthereumConnection,
    SolanaWallet,
} from "@dapp/connect";
import { onGnosisSignEvent } from "@utils/auth/gnosis";
import { delay } from "@utils/js";

export type Signature =
    | {
          type: "ethereum";
          sig: string;
      }
    | {
          type: "solana";
          sig: number[];
      }
    | {
          type: "tezos";
          publicKey: string;
          sig: string;
      }
    | {
          type: "cosmos";
          /** base64 compressed secp256k1 key. */
          publicKey: string;
          /** base64 64-byte signature over the ADR-36 sign doc. */
          sig: string;
      };

function toHex(s) {
    var hex = "";
    for (var i = 0; i < s.length; i++) {
        hex += "" + s.charCodeAt(i).toString(16);
    }
    return `0x${hex}`;
}

export async function signEthereum(
    walletId: string,
    nonce: string,
    connection: EthereumConnection
): Promise<Signature> {
    //
    let sig = null;

    if (connection.provider === "wallet_connect") {
        //
        sig = await connection.eth.signMessage({
            message: nonce,
            account: connection.walletId,
        });
    } else {
        //
        const { utils } = await import("ethers");

        sig = await connection.eth.request({
            method: "personal_sign",
            params: [utils.hexlify(utils.toUtf8Bytes(nonce)), walletId],
        });
    }

    if (sig == "0x") {
        await onGnosisSignEvent(walletId, nonce);
    }

    return {
        type: "ethereum",
        sig,
    };
}

export async function signSolana(
    walletId: string,
    nonce: string,
    wallet: SolanaWallet
): Promise<Signature> {
    const msg = new TextEncoder().encode(nonce);

    const signedMessage = await wallet.signMessage(msg, "utf8");

    const buffer = Array.from(signedMessage.values());

    console.log(signedMessage);

    return {
        type: "solana",
        sig: buffer,
    };
}

/** Same packing as the server's tezosLoginPayload (utils/auth/loginNonce). */
export function tezosLoginPayload(nonce: string) {
    const bytes = new TextEncoder().encode(`Tezos Signed Message: ${nonce}`);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
        ""
    );
    return `0501${bytes.length.toString(16).padStart(8, "0")}${hex}`;
}

const COSMOS_KEY_TYPE = "tendermint/PubKeySecp256k1";

/** An ADR-36 signature of the nonce, checked by utils/auth/cosmosLogin. */
export async function signCosmos(
    nonce: string,
    connection: CosmosConnection
): Promise<Signature> {
    const { pub_key, signature } = await connection.signArbitrary(nonce);
    if (pub_key?.type !== COSMOS_KEY_TYPE)
        throw Object.assign(
            new Error("This Cosmos account's key type cannot sign in"),
            { code: "wallet/cannot-sign" }
        );
    return { type: "cosmos", publicKey: pub_key.value, sig: signature };
}
