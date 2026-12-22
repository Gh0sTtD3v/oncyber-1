/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import {
    LEAVE_DISTANCE,
    TALK_DISTANCE,
    useNearbyAiAvatar,
} from "./useNearbyAiAvatar";

const mockPlayer = { position: { x: 0, y: 0, z: 0 } };
jest.mock("@components/_3DExhibit-v2/three/factory/player", () => ({
    __esModule: true,
    default: {
        get main() {
            return mockPlayer;
        },
    },
}));
const mockCamera = { isEditing: false };
jest.mock("@components/_3DExhibit-v2/three/camera", () => ({
    __esModule: true,
    get default() {
        return mockCamera;
    },
}));

function avatar(id: string, x: number, ai: any) {
    return {
        isAvatarModel: true,
        userData: { id, name: `${id}.vrm`, ai },
        position: { x, y: 0, z: 0, clone: () => ({ x, y: 0, z: 0 }) },
        getWorldPosition: () => ({ x, y: 0, z: 0 }),
    };
}

let root: Root;
let latest: ReturnType<typeof useNearbyAiAvatar>;
function Probe(props: any) {
    latest = useNearbyAiAvatar(props);
    return null;
}

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.useFakeTimers();
    root = createRoot(document.createElement("div"));
    mockPlayer.position = { x: 0, y: 0, z: 0 };
    mockCamera.isEditing = false;
});

afterEach(() => {
    act(() => root.unmount());
    jest.useRealTimers();
});

const pip = avatar("pip", 2, { enabled: true });
const off = avatar("off", 1, { enabled: false });
const world = { current: { getArtworks: () => [off, pip] } };

it("finds the AI avatar within reach and keeps it a little further", () => {
    act(() => root.render(<Probe world={world} active />));
    expect(latest).toEqual({ id: "pip", name: "pip" });

    mockPlayer.position = { x: 2 - (TALK_DISTANCE + 1), y: 0, z: 0 };
    act(() => jest.advanceTimersByTime(300));
    expect(latest?.id).toBe("pip");

    mockPlayer.position = { x: 2 - (LEAVE_DISTANCE + 1), y: 0, z: 0 };
    act(() => jest.advanceTimersByTime(300));
    expect(latest).toBeNull();
});

it("is nothing while editing, inactive, or before the space loads", () => {
    mockCamera.isEditing = true;
    act(() => root.render(<Probe world={world} active />));
    expect(latest).toBeNull();

    mockCamera.isEditing = false;
    act(() => root.render(<Probe world={world} active={false} />));
    expect(latest).toBeNull();

    const loading = {
        current: {
            getArtworks() {
                throw new TypeError("no artworks yet");
            },
        },
    };
    act(() => root.render(<Probe world={loading} active />));
    expect(latest).toBeNull();
});
