/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { GUIDE_SAVE_DELAY, GuideSpot } from "./index";

jest.mock("@components/context/I18nContext", () => ({
    tx: (text: string) => text,
}));

const mockMesh: { current: any } = { current: null };
const mockUpdate = jest.fn();
jest.mock("@features/studio/EditWorldMenu/hooks/worldHooks", () => ({
    useSelectedArtwork: () => mockMesh.current,
}));
jest.mock("@features/studio/EditWorldMenu/context/WorldEditContext", () => ({
    useEditWorld: () => ({ handleUpdateArtworkData: mockUpdate }),
}));

const mockGhost = {
    show: jest.fn(),
    update: jest.fn(),
    hide: jest.fn(),
};
const DEFAULT = { offset: { x: 1, y: -1.5, z: 1.5 }, rotationY: 0 };
jest.mock("@components/_3DExhibit-v2/three/factory/artwork/guideGhost", () => ({
    defaultGuideFor: () => DEFAULT,
    showGuideGhost: (...args: any[]) => mockGhost.show(...args),
    updateGuideGhost: (...args: any[]) => mockGhost.update(...args),
    hideGuideGhost: () => mockGhost.hide(),
}));
jest.mock("@features/studio/components/Toggle", () => ({
    Toggle: ({ label, value, onChange }: any) => (
        <button
            aria-label={label}
            aria-pressed={value}
            onClick={() => onChange(!value)}
        />
    ),
}));
jest.mock("@ui/components/IconImg", () => () => null);

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    jest.useFakeTimers();
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mockUpdate.mockClear();
    Object.values(mockGhost).forEach((fn) => fn.mockClear());
    mockMesh.current = {
        userData: { id: "art-1" },
        matrixWorld: { elements: [1, 0, 0, 1] },
    };
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
});

function show() {
    act(() => root.render(<GuideSpot />));
}

function toggle() {
    const button = container.querySelector<HTMLButtonElement>(
        '[aria-label="Guide spot"]'
    )!;
    act(() => button.click());
}

function type(label: string, value: string) {
    const el = container.querySelector<HTMLInputElement>(
        `[aria-label="${label}"]`
    )!;
    const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
    )!.set!;
    act(() => {
        setter.call(el, value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

function savedGuides() {
    return mockUpdate.mock.calls.map(([opts]) => opts.data.guide);
}

it("switching on saves a default spot and shows the guide", () => {
    show();
    expect(container.querySelector('[aria-label="Position X"]')).toBeNull();
    toggle();
    expect(savedGuides()).toEqual([DEFAULT]);
    expect(mockGhost.show).toHaveBeenCalledWith(mockMesh.current, DEFAULT);
    expect(container.querySelector('[aria-label="Rotation X"]')).toBeNull();
});

it("typing moves the guide at once and saves once after a pause", () => {
    show();
    toggle();
    mockUpdate.mockClear();
    type("Position Z", "3");
    type("Rotation Y", "450");
    expect(mockGhost.update).toHaveBeenLastCalledWith(mockMesh.current, {
        offset: { x: 1, y: -1.5, z: 3 },
        rotationY: 90,
    });
    expect(mockUpdate).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(GUIDE_SAVE_DELAY));
    expect(savedGuides()).toEqual([
        { offset: { x: 1, y: -1.5, z: 3 }, rotationY: 90 },
    ]);
});

it("switching off removes the spot, hides the guide, and restores it", () => {
    mockMesh.current.userData.guide = {
        offset: { x: 0, y: 0, z: 2 },
        rotationY: 30,
    };
    show();
    toggle();
    expect(savedGuides()).toEqual([null]);
    expect(mockGhost.hide).toHaveBeenCalled();
    toggle();
    expect(savedGuides()[1]).toEqual({
        offset: { x: 0, y: 0, z: 2 },
        rotationY: 30,
    });
});

it("saves typed values when the panel closes", () => {
    show();
    toggle();
    mockUpdate.mockClear();
    type("Position X", "-2");
    act(() => root.unmount());
    root = createRoot(container);
    expect(savedGuides()).toEqual([
        { offset: { x: -2, y: -1.5, z: 1.5 }, rotationY: 0 },
    ]);
    expect(mockGhost.hide).toHaveBeenCalled();
});
