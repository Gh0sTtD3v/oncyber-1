/** @jest-environment jsdom */
import React from "react";
import { createRoot, Root } from "react-dom/client";
import { act } from "react-dom/test-utils";
import { recoverThumbnail } from "./recoverThumbnail";
import { FallbackImage } from "./SpaceInfoSidebar";

jest.mock("@env", () => ({ nodeEnv: {} }));
jest.mock("./recoverThumbnail", () => ({ recoverThumbnail: jest.fn() }));
jest.mock("next/dynamic", () => () => () => null);
jest.mock("./ProfileView", () => () => null);
jest.mock("./SpaceActions", () => () => null);

const recover = {
    chain: "ethereum",
    contract: "0x" + "a".repeat(40),
    token: "1",
};
const small = "https://i2c.seadn.io/s/raw/files/a.png?w=256";
const pinata =
    "https://cyber.mypinata.cloud/ipfs/Qm1?img-width=256&img-height=256&img-fit=scale-down";
const original = "https://arweave.net/big";

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    (recoverThumbnail as jest.Mock).mockReset();
});
afterEach(() => {
    act(() => root.unmount());
    host.remove();
});
const flush = () => act(async () => void (await Promise.resolve()));
const src = () => host.querySelector("img")?.getAttribute("src");

test("an NFT with only a full-size original shows the recovered thumbnail first", async () => {
    (recoverThumbnail as jest.Mock).mockResolvedValue(small);
    act(() =>
        root.render(<FallbackImage urls={[original]} recover={recover} />)
    );
    expect(src()).toBeUndefined();
    await flush();
    expect(src()).toBe(small);
    act(() => host.querySelector("img")!.dispatchEvent(new Event("error")));
    expect(src()).toBe(original);
});

test("a resizable saved thumbnail loads without asking", async () => {
    act(() => root.render(<FallbackImage urls={[pinata]} recover={recover} />));
    expect(src()).toBe(pinata);
    expect(recoverThumbnail).not.toHaveBeenCalled();
    (recoverThumbnail as jest.Mock).mockResolvedValue(small);
    act(() => host.querySelector("img")!.dispatchEvent(new Event("error")));
    await flush();
    expect(src()).toBe(small);
});

test("nothing shows when nothing loads", async () => {
    (recoverThumbnail as jest.Mock).mockResolvedValue("");
    act(() => root.render(<FallbackImage urls={[]} recover={recover} />));
    await flush();
    expect(host.innerHTML).toBe("");
});
