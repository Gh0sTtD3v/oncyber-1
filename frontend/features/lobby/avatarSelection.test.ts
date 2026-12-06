/** @jest-environment node */
import {
    figureAvatarOf,
    figureLookFor,
} from "@features/procedural-avatar/catalogue";
import { lobbyAvatarUrl, resolveLobbyAvatar } from "./avatarSelection";

const FIGURE = { id: "figure", url: "/avatars/procedural/figure" };
const WALLET = "0x8Ba1f109551bD432803012645Ac136ddd64DBA72";

describe("a catalogue avatar's address for a visitor", () => {
    it("makes a figure avatar the person that visitor is", () => {
        const url = lobbyAvatarUrl(FIGURE, { walletId: WALLET });
        expect(figureAvatarOf(url)).toEqual({
            id: "figure",
            style: "stagehand",
            look: figureLookFor(WALLET.toLowerCase()),
        });
        // The same on every visit, however the address is written.
        expect(lobbyAvatarUrl(FIGURE, { walletId: WALLET.toLowerCase() })).toBe(
            url
        );
        // An account without a wallet is known by its id.
        expect(lobbyAvatarUrl(FIGURE, { id: "user-7" })).toBe(
            `/avatars/procedural/figure?look=${figureLookFor("user-7")}`
        );
        // Another visitor is another person of the same character.
        const other = lobbyAvatarUrl(FIGURE, { walletId: `${WALLET}1` });
        expect(other).not.toBe(url);
        expect(figureAvatarOf(other).style).toBe("stagehand");
        // And the Usher is the Usher, as that visitor.
        expect(
            figureAvatarOf(
                lobbyAvatarUrl(
                    { id: "usher", url: "/avatars/procedural/usher" },
                    { walletId: WALLET }
                )
            )
        ).toMatchObject({ id: "usher", style: "usher" });
    });

    it("keeps a visitor with no account one person for as long as it can", () => {
        // Nothing is kept here (no browser): one person for the page.
        const url = lobbyAvatarUrl(FIGURE);
        expect(figureAvatarOf(url).look).toBeGreaterThan(0);
        expect(lobbyAvatarUrl(FIGURE, {})).toBe(url);
    });

    it("leaves every other avatar's address as it is", () => {
        for (const entry of [
            { id: "runner", url: "/avatars/procedural/runner" },
            { id: "sunshine", url: "https://example.org/summer.vrm" },
            // Something else that happens to share a figure's id.
            { id: "nobody", url: "/avatars/procedural/figure" },
        ])
            expect(lobbyAvatarUrl(entry, { walletId: WALLET })).toBe(entry.url);
    });

    it("is what a visitor who saved a figure avatar comes back as", async () => {
        const identity = { walletId: WALLET, settings: { vrm: "usher" } };
        const avatar = await resolveLobbyAvatar(identity);
        expect(avatar).toMatchObject({ id: "usher", name: "Usher", scale: 1 });
        expect(avatar.url).toBe(
            lobbyAvatarUrl(
                { id: "usher", url: "/avatars/procedural/usher" },
                identity
            )
        );
    });

    it("is what a visitor who saved an avatar made with the sliders comes back as", async () => {
        const made = "/avatars/procedural/figure?made=1.4.7.6.8.1.0.2";
        const avatar = await resolveLobbyAvatar({
            walletId: WALLET,
            settings: { vrm: made },
        });
        expect(avatar).toEqual({
            id: made,
            name: "Yours",
            url: made,
            scale: 1,
        });
        expect(figureAvatarOf(avatar.url).made).toMatchObject({ skin: 4 });
    });
});
