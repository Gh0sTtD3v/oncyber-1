/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { RETURN_HOME_MS, useAiAvatarChat } from "./useAiAvatarChat";

const mockPlayer = { position: { x: 0, y: 0, z: 0 } };
jest.mock("@components/_3DExhibit-v2/three/factory/player", () => ({
    __esModule: true,
    default: {
        get main() {
            return mockPlayer;
        },
    },
}));
jest.mock("@components/_3DExhibit-v2/three/camera", () => ({
    __esModule: true,
    default: { isEditing: false },
}));

const mockChat = jest.fn();
jest.mock("@api/ai/_api", () => ({
    __esModule: true,
    default: { opts: () => ({ avatarChat: (a: any) => mockChat(a) }) },
}));

const mockWalker = {
    walkTo: jest.fn(() => Promise.resolve(true)),
    faceToward: jest.fn(),
    goHome: jest.fn(),
    dispose: jest.fn(),
    isMoving: false,
};
jest.mock("./AvatarWalker", () => ({
    AvatarWalker: jest.fn().mockImplementation((artwork) => ({
        ...mockWalker,
        artwork,
    })),
}));
jest.mock("@components/_3DExhibit-v2/three/factory/artwork/guideGhost", () => ({
    defaultGuideFor: () => ({ offset: { x: 0, y: 0, z: 1 }, rotationY: 0 }),
}));
jest.mock("@components/_3DExhibit-v2/three/factory/artwork/guideSpot", () => ({
    AVATAR_YAW_OFFSET: Math.PI,
    normalizeGuide: (g: any) => g ?? null,
    guideWorldPose: () => ({
        position: { x: 5, y: 0, z: 5 },
        rotationY: Math.PI,
    }),
}));
jest.mock(
    "@components/_3DExhibit-v2/three/factory/border/galleryFrame",
    () => ({
        artworkTitle: (d: any) => d.name,
    })
);

function artwork(id: string, x: number, data: any = {}) {
    const position = { x, y: 0, z: 0, clone: () => ({ x, y: 0, z: 0 }) };
    return {
        isAvatarModel: !!data.ai,
        userData: { id, ...data },
        position,
        getWorldPosition: () => ({ x, y: 0, z: 0 }),
    };
}

const guide = artwork("guide", 1, {
    name: "sunshine.vrm",
    ai: { enabled: true, name: "Ada" },
});
const plain = artwork("plain", 0.5, { name: "Bob", ai: { enabled: false } });
const dusk = artwork("dusk", 8, { name: "Dusk" });
const world = { current: { getArtworks: () => [plain, guide, dusk] } };

let latest: ReturnType<typeof useAiAvatarChat>;
function Probe({ active = true }) {
    latest = useAiAvatarChat({ world, exhibitId: "space-1", active });
    return null;
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    jest.useFakeTimers();
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    root = createRoot(container);
    jest.clearAllMocks();
    mockPlayer.position = { x: 0, y: 0, z: 0 };
});

afterEach(() => {
    act(() => root.unmount());
    jest.useRealTimers();
});

it("finds the AI avatar in reach, ignoring others", () => {
    act(() => root.render(<Probe />));
    expect(latest.nearby).toEqual({ id: "guide", name: "Ada" });
    mockPlayer.position = { x: 20, y: 0, z: 0 };
    act(() => jest.advanceTimersByTime(400));
    expect(latest.nearby).toBeNull();
});

it("finds nothing while inactive", () => {
    act(() => root.render(<Probe active={false} />));
    expect(latest.nearby).toBeNull();
});

it("talks, then walks to the artwork it presents", async () => {
    mockChat.mockResolvedValue({
        type: "reply",
        reply: "Follow me",
        goTo: "dusk",
    });
    act(() => root.render(<Probe />));
    act(() => latest.openChat());
    expect(latest.open).toBe(true);
    expect(mockWalker.faceToward).toHaveBeenCalled();
    await act(async () => {
        await latest.send(" Show me Dusk ");
    });
    expect(mockChat).toHaveBeenCalledWith({
        exhibitId: "space-1",
        avatarId: "guide",
        messages: [{ role: "visitor", text: "Show me Dusk" }],
    });
    expect(latest.messages).toEqual([
        { role: "visitor", text: "Show me Dusk" },
        { role: "avatar", text: "Follow me" },
    ]);
    // Faces the way the guide spot faces (the pose minus the avatar offset).
    expect(mockWalker.walkTo).toHaveBeenCalledWith({ x: 5, y: 0, z: 5 }, 0);
});

it("shows refusals and network failures", async () => {
    act(() => root.render(<Probe />));
    act(() => latest.openChat());
    mockChat.mockResolvedValue({ type: "refused", reason: "busy" });
    await act(async () => {
        await latest.send("Hi");
    });
    expect(latest.status).toEqual({ type: "error", reason: "busy" });
    mockChat.mockRejectedValue(new Error("offline"));
    await act(async () => {
        await latest.send("Hi again");
    });
    expect(latest.status).toEqual({ type: "error", reason: "network" });
});

it("walks back to its place a while after the conversation ends", async () => {
    mockChat.mockResolvedValue({ type: "reply", reply: "Here", goTo: "dusk" });
    act(() => root.render(<Probe />));
    act(() => latest.openChat());
    await act(async () => {
        await latest.send("Tour?");
    });
    act(() => latest.closeChat());
    expect(mockWalker.goHome).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(RETURN_HOME_MS));
    expect(mockWalker.goHome).toHaveBeenCalled();
});
