import {
    FRAME_STYLE_DEFAULTS,
    normalizeFrame,
} from "@components/_3DExhibit-v2/three/factory/border/galleryFrame";
import {
    FrameEditorEvent,
    FrameEditorState,
    frameEditorState,
    pickedStyle,
    shownFrame,
    transition,
} from "./frameEditorMachine";

const gallery = normalizeFrame({ style: "gallery" })!;
const framed: FrameEditorState = {
    name: "framed",
    frame: gallery,
    color: "#141414",
};
const classic: FrameEditorState = { name: "classic", color: "#5d4e43" };
const none: FrameEditorState = {
    name: "none",
    color: "transparent-borderless",
};
const dragging: FrameEditorState = {
    name: "dragging",
    frame: gallery,
    color: "#141414",
    key: "width",
    value: 9,
};

describe("frameEditorState", () => {
    it.each([
        [null, "transparent-borderless", "none"],
        [null, "black-borderless", "none"],
        [null, "#020202", "classic"],
        [{ style: "lobby" }, "#b8832e", "framed"],
        [{ style: "baroque" }, "#020202", "classic"],
    ])("frame %j, colour %s is %s", (frame, color, name) => {
        expect(frameEditorState(frame as any, color).name).toBe(name);
    });

    it("shows classic as Flat", () => {
        expect(pickedStyle(classic)).toBe("flat");
        expect(pickedStyle(none)).toBe("none");
        expect(pickedStyle(framed)).toBe("gallery");
    });
});

// [from, event, next state, effect type]
const table: [
    string,
    FrameEditorState,
    FrameEditorEvent,
    string,
    string | null
][] = [
    [
        "none → Gallery",
        none,
        { type: "style", style: "gallery" },
        "framed",
        "save",
    ],
    [
        "classic → Lobby",
        classic,
        { type: "style", style: "lobby" },
        "framed",
        "save",
    ],
    [
        "framed → no frame",
        framed,
        { type: "style", style: "none" },
        "none",
        "save",
    ],
    [
        "same style is a no-op",
        framed,
        { type: "style", style: "gallery" },
        "framed",
        null,
    ],
    [
        "Flat on classic is a no-op",
        classic,
        { type: "style", style: "flat" },
        "classic",
        null,
    ],
    [
        "classic slider makes a Flat frame",
        classic,
        { type: "slide", key: "depth", value: 2 },
        "dragging",
        "preview",
    ],
    [
        "framed slide previews",
        framed,
        { type: "slide", key: "width", value: 8 },
        "dragging",
        "preview",
    ],
    [
        "the current style mid-drag changes nothing",
        dragging,
        { type: "style", style: "gallery" },
        "dragging",
        null,
    ],
    [
        "release saves",
        dragging,
        { type: "release", key: "width", value: 9 },
        "framed",
        "save",
    ],
    [
        "no frame has no sliders",
        none,
        { type: "slide", key: "width", value: 8 },
        "none",
        null,
    ],
    [
        "framed colour saves the frame",
        framed,
        { type: "color", color: "#cba781" },
        "framed",
        "save",
    ],
    [
        "classic colour stays classic",
        classic,
        { type: "color", color: "#cba781" },
        "classic",
        "border",
    ],
    [
        "classic to borderless",
        classic,
        { type: "color", color: "transparent-borderless" },
        "none",
        "border",
    ],
    [
        "bad colour ignored",
        framed,
        { type: "color", color: "red" },
        "framed",
        null,
    ],
    [
        "label on",
        framed,
        { type: "set", patch: { label: true } },
        "framed",
        "save",
    ],
    [
        "unchanged setting ignored",
        framed,
        { type: "set", patch: { label: false } },
        "framed",
        null,
    ],
    [
        "a setting turns the classic border into a frame",
        classic,
        { type: "set", patch: { label: true } },
        "framed",
        "save",
    ],
    [
        "credit preview",
        framed,
        { type: "previewCredit", credit: { artist: "A" } },
        "framed",
        "preview",
    ],
];

describe("transition", () => {
    it.each(table)("%s", (_, from, event, name, effect) => {
        const step = transition(from, event);
        expect(step.state.name).toBe(name);
        expect(step.effect?.type ?? null).toBe(effect);
        if (!effect) expect(step.state).toBe(from);
    });

    it("switching style takes the style's width and depth", () => {
        const { state, effect } = transition(framed, {
            type: "style",
            style: "lobby",
        });
        const frame = shownFrame(state)!;
        expect(frame.width).toBe(FRAME_STYLE_DEFAULTS.lobby.width);
        // untouched padding and colour follow the new style
        expect(frame.padding).toBe(FRAME_STYLE_DEFAULTS.lobby.padding);
        expect(effect).toMatchObject({
            color: FRAME_STYLE_DEFAULTS.lobby.color,
        });
    });

    it("a classic border takes the new style's colour", () => {
        const { effect } = transition(classic, {
            type: "style",
            style: "lobby",
        });
        expect(effect).toMatchObject({
            color: FRAME_STYLE_DEFAULTS.lobby.color,
        });
    });

    it("keeps padding and colour the user chose", () => {
        const custom: FrameEditorState = {
            name: "framed",
            frame: { ...gallery, padding: 20, label: true },
            color: "#cba781",
        };
        const { state, effect } = transition(custom, {
            type: "style",
            style: "metal",
        });
        expect(shownFrame(state)).toMatchObject({ padding: 20, label: true });
        expect(effect).toMatchObject({ color: "#cba781" });
    });

    it("saves a frame without the old mat fields", () => {
        const old = frameEditorState(
            { style: "gallery", mat: true, matWidth: 18 },
            "#141414"
        );
        const { effect } = transition(old, {
            type: "set",
            patch: { label: true },
        });
        expect(effect).toMatchObject({ frame: { padding: 18 } });
        expect((effect as any).frame).not.toHaveProperty("mat");
    });

    it("a drag survives the echo of its own preview", () => {
        const step = transition(dragging, {
            type: "sync",
            frame: { style: "gallery", width: 9 },
            color: "#141414",
        });
        expect(step.state.name).toBe("dragging");
    });

    it("an undo replaces the editor's state", () => {
        const step = transition(framed, {
            type: "sync",
            frame: null,
            color: "transparent-borderless",
        });
        expect(step.state.name).toBe("none");
        expect(step.effect).toBeNull();
    });

    it("clamps slider values", () => {
        const step = transition(framed, {
            type: "slide",
            key: "padding",
            value: 999,
        });
        expect(shownFrame(step.state)!.padding).toBe(30);
    });
});

describe("no frame with a wall label", () => {
    it("turning the label on with no frame saves a bare frame", () => {
        const step = transition(none, {
            type: "set",
            patch: { label: true },
        });
        expect(step.state.name).toBe("framed");
        expect(pickedStyle(step.state)).toBe("none");
        expect(step.effect).toMatchObject({
            type: "save",
            frame: { style: "bare", label: true, padding: 0 },
            color: "transparent-borderless",
        });
    });

    it("picking No frame keeps a label that was on", () => {
        const labelled: FrameEditorState = {
            ...framed,
            frame: { ...gallery, label: true },
        };
        const step = transition(labelled, { type: "style", style: "none" });
        expect(pickedStyle(step.state)).toBe("none");
        expect(step.effect).toMatchObject({
            type: "save",
            frame: { style: "bare", label: true },
            color: "transparent-borderless",
        });
    });

    it("picking No frame without a label removes the frame", () => {
        const step = transition(framed, { type: "style", style: "none" });
        expect(step.state.name).toBe("none");
        expect(step.effect).toMatchObject({ type: "save", frame: null });
    });

    it("a bare frame reads back as No frame", () => {
        const state = frameEditorState(
            { style: "bare", label: true },
            "transparent-borderless"
        );
        expect(state.name).toBe("framed");
        expect(pickedStyle(state)).toBe("none");
    });

    it("a style picked from a bare frame brings its own colour", () => {
        const bare = frameEditorState(
            { style: "bare", label: true },
            "transparent-borderless"
        );
        const step = transition(bare, { type: "style", style: "lobby" });
        expect(step.effect).toMatchObject({
            type: "save",
            frame: { style: "lobby", label: true },
            color: FRAME_STYLE_DEFAULTS.lobby.color,
        });
    });

    it("a label on the classic border makes it a Flat frame", () => {
        const step = transition(classic, {
            type: "set",
            patch: { label: true },
        });
        expect(step.effect).toMatchObject({
            type: "save",
            frame: { style: "flat", label: true },
            color: "#5d4e43",
        });
    });
});

describe("what is behind a frameless artwork", () => {
    it("No frame is transparent: nothing behind the art", () => {
        const step = transition(framed, { type: "style", style: "none" });
        expect(step.effect).toMatchObject({
            color: "transparent-borderless",
        });
    });

    it("a black backing and back to transparent", () => {
        const black = transition(none, {
            type: "color",
            color: "black-borderless",
        });
        expect(black.state).toEqual({
            name: "none",
            color: "black-borderless",
        });
        expect(black.effect).toEqual({
            type: "border",
            color: "black-borderless",
        });
        const back = transition(black.state, {
            type: "color",
            color: "transparent-borderless",
        });
        expect(back.effect).toEqual({
            type: "border",
            color: "transparent-borderless",
        });
    });

    it("the backing is kept with a wall label", () => {
        const bare = frameEditorState(
            { style: "bare", label: true },
            "transparent-borderless"
        );
        const step = transition(bare, {
            type: "color",
            color: "black-borderless",
        });
        expect(pickedStyle(step.state)).toBe("none");
        expect(step.effect).toMatchObject({
            type: "save",
            frame: { style: "bare", label: true },
            color: "black-borderless",
        });
    });
});
