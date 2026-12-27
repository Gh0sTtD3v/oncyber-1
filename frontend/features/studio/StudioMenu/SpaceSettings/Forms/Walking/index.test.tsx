/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";

const mockStore = { updateExhibitParams: jest.fn() };
let mockParams: any;
const mockSliders: any[] = [];
const mockToggles: any[] = [];

jest.mock("@features/studio/context/ExhibitContext", () => ({
    useCurrentExhibit: () => ({
        exhibit: { params: mockParams },
        exhibitStore: mockStore,
        userRole: "owner",
    }),
}));
jest.mock("@components/context/I18nContext", () => ({
    tx: (text: string) => text,
}));
jest.mock("@features/studio/components/Toggle", () => ({
    Toggle: (props: any) => {
        mockToggles.push(props);
        return null;
    },
}));
jest.mock("@features/studio/styles/Slider", () => ({
    __esModule: true,
    default: (props: any) => {
        mockSliders.push(props);
        return null;
    },
}));
jest.mock("@features/ai-avatar/navmesh/worldNavmesh", () => ({
    setNavmeshSettings: jest.fn(),
}));
jest.mock("@features/ai-avatar/navmesh/navmeshOverlay", () => ({
    isWalkableAreaShown: () => false,
    showWalkableArea: jest.fn(),
}));

import { Walking } from "./index";
import { setNavmeshSettings } from "@features/ai-avatar/navmesh/worldNavmesh";
import { showWalkableArea } from "@features/ai-avatar/navmesh/navmeshOverlay";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    mockSliders.length = 0;
    mockToggles.length = 0;
    jest.clearAllMocks();
    mockParams = { navmesh: { radius: 0.5, climb: 0.4, slope: 45 } };
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => root.render(<Walking />));
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

const last = (n: number) => mockSliders[mockSliders.length - 3 + n];

it("starts from the space's saved settings", () => {
    expect(last(0).value).toBe(0.5);
    expect(last(1).value).toBe(0.4);
    expect(last(2).value).toBe(45);
});

it("saves a change with the space and rebuilds the walkable area", () => {
    act(() => last(2).onChange(30, false));
    const saved = { radius: 0.5, climb: 0.4, slope: 30 };
    expect(mockStore.updateExhibitParams).toHaveBeenCalledWith({
        navmesh: saved,
    });
    expect(setNavmeshSettings).toHaveBeenCalledWith(saved);
});

it("doesn't save while a slider is being dragged", () => {
    act(() => last(0).onChange(0.8, true));
    expect(mockStore.updateExhibitParams).not.toHaveBeenCalled();
    expect(last(0).value).toBe(0.8);
});

it("shows and hides the walkable area", () => {
    act(() => mockToggles[mockToggles.length - 1].onChange(true));
    expect(showWalkableArea).toHaveBeenCalledWith(true);
});
