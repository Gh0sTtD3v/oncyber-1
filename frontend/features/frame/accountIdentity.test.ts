import { accountIdentity, GUEST_IDENTITY } from "./accountIdentity";
import { guestId, guestName } from "@utils/guestIdentity";

// A guest goes by this browser's number, "Guest #234" (utils/guestIdentity).
const guest = () => ({ ...GUEST_IDENTITY, name: guestName(guestId()) });

jest.mock("@features/lobby/avatarSelection", () => ({
    GUEST_AVATAR_URL: "/models/regulars/summer.vrm",
    resolveLobbyAvatar: jest.fn(async (account?: { vrmUrl?: string }) => {
        if (account?.vrmUrl === "broken") throw new Error("unavailable");
        return { url: account?.vrmUrl ?? "/models/regulars/summer.vrm" };
    }),
}));

describe("accountIdentity", () => {
    test("a signed-in visitor is presented as their account", async () => {
        expect(
            await accountIdentity({
                username: "ada",
                avatar: "https://cdn.example/ada.png",
                vrmUrl: "https://cdn.example/ada.vrm",
            })
        ).toEqual({
            name: "ada",
            pfp: "https://cdn.example/ada.png",
            avatarUrl: "https://cdn.example/ada.vrm",
        });
    });

    test("no account is the guest", async () => {
        expect(await accountIdentity(null)).toEqual(guest());
        expect(await accountIdentity(undefined)).toEqual(guest());
        expect(guest().name).toMatch(/^Guest #\d+$/);
    });

    test("a missing name or portrait takes the guest's", async () => {
        expect(await accountIdentity({ username: "  " })).toEqual(guest());
    });

    test("an avatar that cannot be resolved takes the default", async () => {
        expect(
            await accountIdentity({ username: "ada", vrmUrl: "broken" })
        ).toEqual({ ...GUEST_IDENTITY, name: "ada" });
    });

    test("a long name is cut to what a frame accepts", async () => {
        const identity = await accountIdentity({ username: "a".repeat(400) });
        expect(identity.name).toHaveLength(120);
    });

    test("a field that is not a public asset never crosses", async () => {
        expect(
            await accountIdentity({
                username: "ada",
                avatar: "javascript:alert(1)",
            })
        ).toEqual(GUEST_IDENTITY);
    });
});
