/** @jest-environment jsdom */
import {
    presentAccount,
    GUEST_IDENTITY,
} from "@features/frame/accountIdentity";
import { rememberTravelAvatar } from "@utils/travelAvatar";
import { resolveLobbyAvatar } from "./avatarSelection";

afterEach(() => sessionStorage.clear());

test("a new guest gets the same Summer model in the lobby and a framed game", async () => {
    const summer = {
        id: "regulars-summer",
        name: "Summer",
        url: "/models/regulars/summer.vrm",
    };
    expect(await resolveLobbyAvatar()).toMatchObject(summer);
    expect(await resolveLobbyAvatar({ walletId: "anon" })).toMatchObject(
        summer
    );
    const guest = await presentAccount(null);
    expect(guest.avatar).toMatchObject(summer);
    // Guests carry their number (1b0cb229): "Guest #234".
    expect(guest.identity).toEqual({
        ...GUEST_IDENTITY,
        name: expect.stringMatching(/^Guest #\d+$/),
    });
    expect(guest.identity.avatarUrl).toBe(summer.url);
    expect(guest.identity.pfp).toBe("/models/regulars/summer.webp");
});

test("choosing the original Summer, another built-in or a custom avatar wins", async () => {
    const classic = await resolveLobbyAvatar({ settings: { vrm: "sunshine" } });
    expect(classic.name).toBe("Summer Classic");
    expect(classic.url).toContain("filename=sunshine.glb");
    const visitor = { settings: { vrm: "regulars-orbit" } };
    expect((await presentAccount(visitor)).avatar?.id).toBe("regulars-orbit");
    const url = "https://example.org/custom.vrm";
    expect((await presentAccount({ vrmUrl: url })).identity.avatarUrl).toBe(
        url
    );
    rememberTravelAvatar(visitor, classic);
    expect((await presentAccount(visitor)).avatar?.id).toBe("sunshine");
});

test("signed-in visitors retain their profile avatars", async () => {
    const profile = { walletId: "owner", avatar: "https://example.org/me.jpg" };
    const owner = await presentAccount(profile);
    expect(owner.avatar?.id).toBe("square");
    expect(owner.identity.pfp).toBe(profile.avatar);
    expect(
        (
            await resolveLobbyAvatar({
                ...profile,
                avatarContractAddress: "0xnft",
            })
        ).id
    ).toBe("check");
});

test("Pip is a selectable built-in and travels with a guest", async () => {
    const pip = {
        id: "regulars-pip",
        name: "Pip",
        url: "/models/regulars/pip.vrm",
    };
    const saved = await resolveLobbyAvatar({ settings: { vrm: pip.id } });
    expect(saved).toMatchObject(pip);
    rememberTravelAvatar(undefined, saved);
    const guest = await presentAccount(null);
    const url = new URL(pip.url, window.location.href).href;
    expect(guest.avatar).toMatchObject({ ...pip, url });
    expect(guest.identity.avatarUrl).toBe(url);
    expect(GUEST_IDENTITY.avatarUrl).toBe("/models/regulars/summer.vrm");
});
