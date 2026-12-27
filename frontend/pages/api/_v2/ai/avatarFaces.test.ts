/** @jest-environment node */
const mockGetExhibit = jest.fn();
const mockBots = new Map<string, any>();

jest.mock("@utils/rpc/server", () => ({
    NoApi: jest.fn(),
    proc: (options) => Object.assign(options.handler, { _RPC_OPTS: options }),
}));
jest.mock("pages/api/exhibit", () => ({
    getExhibitById: (id: string) => mockGetExhibit(id),
}));
jest.mock("@utils/ai/aiBots", () => ({
    getBot: async (id: string) => mockBots.get(id) ?? null,
}));
jest.mock("@utils/firebaseAdmin", () => ({ db: {} }));

import { avatarFaces } from "./avatarFaces";

const PIP = "bot_pip0000000000000";
const STRANGER = "bot_strngr0000000000";
const PICTURE = "https://cyber.mypinata.cloud/ipfs/QmPip0000000000000000000000";

const space = (gating?: any) => ({
    id: "space-1",
    owner: "0xowner",
    editors: [],
    gating,
    artworks: {
        pup: { data: { id: "pup", ai: { enabled: true, botId: PIP } } },
        off: { data: { id: "off", ai: { enabled: false, botId: PIP } } },
        stolen: {
            data: { id: "stolen", ai: { enabled: true, botId: STRANGER } },
        },
        plain: { data: { id: "plain" } },
    },
});

const call = (userId: string | null) =>
    (avatarFaces as any).call({ userId }, { exhibitId: "space-1" });

beforeEach(() => {
    mockBots.clear();
    mockBots.set(PIP, {
        id: PIP,
        owner: "0xowner",
        name: "Pip",
        picture: PICTURE,
        instructions: "secret",
    });
    mockBots.set(STRANGER, { id: STRANGER, owner: "0xother", name: "Eve" });
});

it("gives every visitor the AI avatars' bot names and pictures, nothing else", async () => {
    mockGetExhibit.mockResolvedValue(space());
    await expect(call(null)).resolves.toEqual({
        faces: { pup: { name: "Pip", picture: PICTURE } },
    });
});

it("answers only editors in a locked space", async () => {
    mockGetExhibit.mockResolvedValue(space({ password: "hash" }));
    await expect(call(null)).resolves.toEqual({ faces: {} });
    const owner = await call("0xowner");
    expect(owner.faces.pup?.name).toBe("Pip");
});

it("answers nothing for a space that isn't there", async () => {
    mockGetExhibit.mockResolvedValue(null);
    await expect(call(null)).resolves.toEqual({ faces: {} });
});
