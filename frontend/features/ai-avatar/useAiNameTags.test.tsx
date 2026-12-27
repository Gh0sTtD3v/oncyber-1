/** @jest-environment jsdom */
import { act } from "react";
import { createRoot } from "react-dom/client";

const mockCamera = { isEditing: false };
jest.mock("@components/_3DExhibit-v2/three/camera", () => ({
    __esModule: true,
    get default() {
        return mockCamera;
    },
}));
jest.mock(
    "@components/_3DExhibit-v2/three/factory/artwork/meshes/model/avatarAnimations",
    () => ({
        getAvatarPicture: (asset: any) =>
            asset?.token_id === "oncyber-avatar-lemon"
                ? "/lemon.webp"
                : undefined,
    })
);
let mockFaces: Record<string, any> = {};
jest.mock("@api/ai/_api", () => ({
    __esModule: true,
    default: { avatarFaces: async () => ({ faces: mockFaces }) },
}));
let mockArtworks: any[] = [];
jest.mock("./worldArtworks", () => ({
    worldArtworks: () => mockArtworks,
}));
const mockTags: any[] = [];
jest.mock("./AiNameTag", () => ({
    AiNameTag: class {
        artwork: any;
        said: string[] = [];
        disposed = false;
        opacity = 0.5;
        constructor(artwork: any) {
            this.artwork = artwork;
            mockTags.push(this);
        }
        position() {
            return { x: this.artwork.x, y: 3, z: 0 };
        }
        say(text: string) {
            this.said.push(text);
        }
        dispose() {
            this.disposed = true;
        }
    },
}));

import { extraNameTags } from "@features/name-tags/extraNameTags";
import { emitAiSpeech } from "./aiSpeech";
import { useAiNameTags } from "./useAiNameTags";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function avatar(id: string, ai: any = { enabled: true }) {
    return {
        x: 5,
        isAvatarModel: true,
        userData: { id, name: "Lemon", ai, token_id: "oncyber-avatar-lemon" },
    };
}

function Tags({ names }: { names: Record<string, string> }) {
    useAiNameTags({ world: { current: null }, names, exhibitId: "space-1" });
    return null;
}

let root: ReturnType<typeof createRoot>;
const render = (names: Record<string, string> = {}) =>
    act(() => root.render(<Tags names={names} />));

beforeEach(() => {
    jest.useFakeTimers();
    mockCamera.isEditing = false;
    mockTags.length = 0;
    mockFaces = {};
    root = createRoot(document.createElement("div"));
});
afterEach(() => {
    act(() => root.unmount());
    jest.useRealTimers();
});

it("tags AI avatars only, with the avatar's name and picker picture", () => {
    mockArtworks = [avatar("a"), avatar("b", { enabled: false })];
    render();
    const tags = extraNameTags();
    expect([...tags.keys()]).toEqual(["ai-avatar:a"]);
    const tag = tags.get("ai-avatar:a")!;
    expect(tag.name).toBe("Lemon");
    expect(tag.photo).toBe("/lemon.webp");
    expect(tag.position()).toEqual({ x: 5, y: 3, z: 0 });
    expect(tag.opacity!()).toBe(0.5);
});

it("uses its bot's name and picture from the dashboard", async () => {
    mockArtworks = [avatar("a")];
    mockFaces = { a: { name: "Jane", picture: "https://pin/jane" } };
    render();
    await act(async () => {
        await Promise.resolve();
    });
    act(() => jest.advanceTimersByTime(600));
    const tag = extraNameTags().get("ai-avatar:a")!;
    expect(tag.name).toBe("Jane");
    expect(tag.photo).toBe("https://pin/jane");
});

it("prefers the name its voice shares", () => {
    mockArtworks = [avatar("a")];
    render({ a: "Romy" });
    expect(extraNameTags().get("ai-avatar:a")!.name).toBe("Romy");
});

it("shows what an avatar says in its bubble", () => {
    mockArtworks = [avatar("a")];
    render();
    emitAiSpeech("a", "Hello there");
    emitAiSpeech("nobody", "Lost");
    expect(mockTags[0].said).toEqual(["Hello there"]);
});

it("drops tags while editing, when an avatar goes and on unmount", () => {
    mockArtworks = [avatar("a"), avatar("c")];
    render();
    expect(extraNameTags().size).toBe(2);
    mockArtworks = [mockArtworks[0]];
    act(() => jest.advanceTimersByTime(600));
    expect([...extraNameTags().keys()]).toEqual(["ai-avatar:a"]);
    expect(mockTags[1].disposed).toBe(true);
    mockCamera.isEditing = true;
    act(() => jest.advanceTimersByTime(600));
    expect(extraNameTags().size).toBe(0);
    act(() => root.unmount());
    expect(extraNameTags().size).toBe(0);
    root = createRoot(document.createElement("div"));
});
