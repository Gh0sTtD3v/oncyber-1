jest.mock("@utils/auth/gnosis", () => ({ onGnosisSignEvent: jest.fn() }));

import { utils } from "ethers";
import { signCosmos, signEthereum } from "./sign";

test("injected wallets sign the nonce with personal_sign", async () => {
    const request = jest.fn().mockResolvedValue("0xsigned");
    const connection: any = {
        type: "ethereum",
        provider: "metamask",
        walletId: "0xabc",
        eth: { request },
    };

    await expect(
        signEthereum("0xabc", "nonce: 12", connection)
    ).resolves.toEqual({
        type: "ethereum",
        sig: "0xsigned",
    });
    expect(request).toHaveBeenCalledWith({
        method: "personal_sign",
        params: [utils.hexlify(utils.toUtf8Bytes("nonce: 12")), "0xabc"],
    });
});

test("Keplr signs the nonce with signArbitrary", async () => {
    const signArbitrary = jest.fn().mockResolvedValue({
        pub_key: { type: "tendermint/PubKeySecp256k1", value: "a2V5" },
        signature: "c2ln",
    });
    const connection: any = {
        type: "cosmos",
        walletId: "cosmos1x",
        signArbitrary,
    };

    await expect(signCosmos("nonce: 12", connection)).resolves.toEqual({
        type: "cosmos",
        publicKey: "a2V5",
        sig: "c2ln",
    });
    expect(signArbitrary).toHaveBeenCalledWith("nonce: 12");
});

test("a Cosmos key the server can't verify is refused before sending", async () => {
    const connection: any = {
        type: "cosmos",
        signArbitrary: async () => ({
            pub_key: { type: "ethermint/PubKeyEthSecp256k1", value: "a2V5" },
            signature: "c2ln",
        }),
    };

    await expect(signCosmos("nonce", connection)).rejects.toMatchObject({
        code: "wallet/cannot-sign",
    });
});
