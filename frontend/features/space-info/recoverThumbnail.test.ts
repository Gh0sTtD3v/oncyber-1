import { recoverThumbnail } from "./recoverThumbnail";

jest.mock("@env", () => ({ nodeEnv: {} }));

const identity = {
    chain: "ethereum",
    contract: "0x" + "a".repeat(40),
    token: "1",
};

const reply = (body: any, ok = true) =>
    Promise.resolve({ ok, json: () => Promise.resolve(body) } as Response);

test("a recovered OpenSea image comes back as a 256px thumbnail", async () => {
    const fetcher = jest.fn(() =>
        reply({ image: "https://i2c.seadn.io/s/raw/files/a.png" })
    );
    await expect(recoverThumbnail(identity, 256, fetcher)).resolves.toBe(
        "https://i2c.seadn.io/s/raw/files/a.png?w=256"
    );
    expect(fetcher).toHaveBeenCalledWith(
        expect.stringMatching(/^\/api\/artwork-media\?chain=ethereum&/)
    );
    // Asked once per page.
    await recoverThumbnail(identity, 256, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
});

test("a missing or dead image resolves empty and may be asked again", async () => {
    const other = { ...identity, token: "2" };
    const fetcher = jest.fn(() => reply({}, false));
    await expect(recoverThumbnail(other, 256, fetcher)).resolves.toBe("");
    const dead = jest.fn(() =>
        reply({ image: "https://i.seadn.io/gcs/files/b.png" })
    );
    await expect(recoverThumbnail(other, 256, dead)).resolves.toBe("");
    expect(dead).toHaveBeenCalledTimes(1);
});
