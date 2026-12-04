/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import SeeArtwork from "./SeeArtwork";

const mockMoreDetails = jest.fn();
const mockSetOpened = jest.fn();
let mockBulle: any;
let mockArtworks: any[] = [];

jest.mock("@components/context/I18nContext", () => ({
    useCyberTranslation: () => ({ t: ([key]) => key }),
}));
jest.mock("@components/_3DExhibit-v2/hooks/useWorld", () => ({
    useWorld: () => ({ current: { getArtworks: () => mockArtworks } }),
}));
jest.mock("../../context/PanelProvider", () => ({
    usePanel: () => ({ setIsMobileArtworkInfoOpened: mockSetOpened }),
}));
jest.mock("../../ArtworkInfoBulle/useArtworkInfoBulle", () => ({
    __esModule: true,
    default: () => mockBulle,
}));
jest.mock("@ui/components/IconImg", () => ({
    __esModule: true,
    default: ({ className }) => <i className={className} />,
}));

let node: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks();
    mockArtworks = [];
    mockBulle = {
        assetType: "Nft",
        assetIcon: "/nft.svg",
        creator: "0x76db...",
        moreDetails: mockMoreDetails,
        hasDetails: false,
        title: null,
    };
    node = document.createElement("div");
    document.body.appendChild(node);
    root = createRoot(node);
});
afterEach(() => {
    act(() => root.unmount());
    node.remove();
});
function render(artwork: any) {
    act(() =>
        root.render(
            <SeeArtwork
                artwork={artwork}
                exhibit={{}}
                toggleArtworkInfo={jest.fn()}
            />
        )
    );
    return node.querySelector("button");
}

test("an NFT with no name reads as its collection and number, with its badge", () => {
    const label = render({
        id: "a",
        name: "",
        collection: { name: "Bored Ape Yacht Club" },
        token_id: "848",
    });
    expect(node.querySelector(".name").textContent).toBe(
        "Bored Ape Yacht Club #848"
    );
    expect(node.querySelector(".maker").textContent).toBe("CREATOR: 0x76db...");
    expect(node.querySelector("img.icon").getAttribute("src")).toBe("/nft.svg");
    expect(node.querySelector(".more")).not.toBeNull();
    act(() => label.click());
    expect(mockMoreDetails).toHaveBeenCalledTimes(1);
});

test("an upload with Studio details opens them; one without doesn't", () => {
    mockBulle = { ...mockBulle, assetType: "Upload", hasDetails: true };
    let label = render({ id: "u", name: "Sunrise" });
    act(() => label.click());
    expect(mockMoreDetails).toHaveBeenCalledTimes(1);

    mockBulle = { ...mockBulle, hasDetails: false };
    label = render({ id: "u", name: "Sunrise" });
    expect(node.querySelector(".more")).toBeNull();
    act(() => label.click());
    expect(mockMoreDetails).toHaveBeenCalledTimes(1);
});

test("a mintable work opens its mint sheet", () => {
    const label = render({ id: "m", name: "Drop", mintable: true });
    act(() => label.click());
    expect(mockSetOpened).toHaveBeenCalledWith(true);
    expect(mockMoreDetails).not.toHaveBeenCalled();
});

test("leaving plays the bubble's exit", () => {
    act(() =>
        root.render(
            <SeeArtwork
                artwork={{ id: "a", name: "Sunrise" }}
                exhibit={{}}
                toggleArtworkInfo={jest.fn()}
                leaving
            />
        )
    );
    expect(node.querySelector("button").hasAttribute("data-leaving")).toBe(
        true
    );
});

test("a tap on the work in the 3D view opens it like the label, with no flight", () => {
    const { tapArtwork } = require("./artworkTap");
    const preview = jest.fn();
    const release = jest.fn();
    render({ id: "x", name: "Other", token_id: "1", contract_address: "0x" });
    act(() => tapArtwork({ id: "tapped", preview, release }));
    render({
        id: "tapped",
        name: "Tapped",
        token_id: "2",
        contract_address: "0x",
    });
    expect(mockMoreDetails).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
    expect(preview).not.toHaveBeenCalled();
});

test("a tapped work with nothing to open keeps the look-closer flight", () => {
    const { tapArtwork } = require("./artworkTap");
    mockBulle = { ...mockBulle, assetType: "Unknown", hasDetails: false };
    const preview = jest.fn();
    render({ id: "plain", name: "Plain" });
    act(() => tapArtwork({ id: "plain", preview }));
    expect(mockMoreDetails).not.toHaveBeenCalled();
    expect(preview).toHaveBeenCalledTimes(1);
});
