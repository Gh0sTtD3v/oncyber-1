/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { useAiVoice, type AiVoiceState } from "./useAiVoice";
import {
    VOICE_MOVE_COMMAND,
    HOST_EXPIRY_MS,
    VOICE_ANIMATION_COMMAND,
    VOICE_CAPTION_COMMAND,
    VOICE_HEARD_COMMAND,
    VOICE_HOST_COMMAND,
} from "./voiceRules";

jest.mock("@components/_3DExhibit-v2/three/camera", () => ({
    __esModule: true,
    default: { isEditing: false },
}));

const mockSession = jest.fn();
jest.mock("@api/ai/_api", () => ({
    __esModule: true,
    default: {
        opts: () => ({ avatarVoiceSession: (a: any) => mockSession(a) }),
    },
}));

const mockPlanMove = jest.fn();
const mockApplyMove = jest.fn(() => Promise.resolve(true));
const mockDisposeWalkers = jest.fn();
jest.mock("../avatarMoves", () => ({
    planMove: (...args: any[]) => (mockPlanMove as any)(...args),
    applyMove: (...args: any[]) => (mockApplyMove as any)(...args),
    disposeWalkers: () => mockDisposeWalkers(),
    readMovePlan: (plan: any) => (plan?.type ? plan : null),
    walkableArtworks: () => [{ title: "Sunflowers" }],
}));
jest.mock("../navmesh/worldNavmesh", () => ({
    navmeshPlanner: { plan: jest.fn() },
    resetWorldNavmesh: jest.fn(),
}));

const mockVoices: any[] = [];
jest.mock("./RealtimeVoice", () => ({
    RealtimeVoice: jest.fn().mockImplementation((opts) => {
        const voice = { opts, start: jest.fn(), close: jest.fn() };
        mockVoices.push(voice);
        return voice;
    }),
}));
const mockMain = { position: { x: 0, y: 0, z: 0 } };
jest.mock("@components/_3DExhibit-v2/three/factory/player", () => ({
    __esModule: true,
    default: {
        get main() {
            return mockMain;
        },
    },
}));
const mockPlayers: Record<string, any> = {};
jest.mock("@components/_3DExhibit-v2/three/factory/multiplayer", () => ({
    __esModule: true,
    default: {
        get players() {
            return mockPlayers;
        },
    },
}));

const mockAudios: any[] = [];
jest.mock("./BotAudio", () => ({
    AiBus: jest.fn().mockImplementation(() => ({})),
    BotAudio: jest.fn().mockImplementation((id: string) => {
        const audio: any = {
            id,
            input: { id: `input-${id}` },
            output: null,
            connectRemoteAudio: jest.fn(),
            setMicMuted: jest.fn(),
            setHearing: jest.fn(),
            playOutput: jest.fn((s: any) => (audio.output = s)),
            dispose: jest.fn(),
        };
        mockAudios.push(audio);
        return audio;
    }),
}));

// jsdom has no MediaStream: the room's mic is cloned into one.
(globalThis as any).MediaStream = class {
    constructor(public tracks: any[]) {}
    getTracks() {
        return this.tracks;
    }
    getAudioTracks() {
        return this.tracks;
    }
};

const stream = (id: string) => ({
    id,
    getTracks: () => [],
    getAudioTracks: () => [{}],
});

function pup() {
    return {
        isAvatarModel: true,
        userData: {
            id: "pup",
            ai: { enabled: true, botId: "bot_pip0000000000000" },
        },
        activeAnimations: { "avatar:idle": true },
        position: { x: 2, y: 0, z: 0, clone: () => ({}) },
        getWorldPosition: () => ({ x: 2, y: 0, z: 0 }),
        prepareAnimations: jest.fn(() => Promise.resolve()),
        playAnimation: jest.fn(),
        stopAnimation: jest.fn(),
    };
}

/** A room: commands reach every listener, the sender included. */
function room(sessionId: string) {
    const listeners = new Map<string, Set<Function>>();
    const voiceChat = {
        isVoiceEnabled: jest.fn(() => true),
        localMicStream: stream("published"),
        rawMicTrack: {
            readyState: "live",
            clone: () => ({ readyState: "live", stop: jest.fn() }),
        },
        isMuted: jest.fn(() => false),
        micStreams: {},
        setExtraMicAudio: jest.fn(() => Promise.resolve(true)),
    };
    const svc = {
        roomService: { room: { sessionId }, voiceChat },
        onCommand: (type: string, fn: Function) => {
            if (!listeners.has(type)) listeners.set(type, new Set());
            listeners.get(type).add(fn);
        },
        offCommand: (type: string, fn: Function) =>
            listeners.get(type)?.delete(fn),
        sendCommand: jest.fn((type: string, data: any) =>
            deliver(type, data, sessionId)
        ),
    };
    const deliver = (type: string, data: any, from: string) =>
        listeners.get(type)?.forEach((fn) => fn(data, from));
    return { svc, voiceChat, deliver };
}

let root: Root;
let container: HTMLDivElement;
let latest: AiVoiceState;

function Probe(props: any) {
    latest = useAiVoice(props);
    return null;
}

let chatLines: any[] = [];
const chat = {
    setMessages: (update: (list: any[]) => any[]) => {
        chatLines = update(chatLines);
    },
};

async function mount(svc: any, artworks: any[]) {
    const world = { current: { getArtworks: () => artworks } };
    await act(async () => {
        root.render(
            <Probe
                world={world}
                exhibitId="space-1"
                multiplayer={{ MultiplayerService: { current: svc }, chat }}
            />
        );
    });
}

async function advance(ms: number) {
    await act(async () => {
        jest.advanceTimersByTime(ms);
    });
    await act(async () => {});
}

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockVoices.length = 0;
    mockAudios.length = 0;
    chatLines = [];
    container = document.createElement("div");
    root = createRoot(container);
    // The room's mic is all it uses: no capture of its own.
    Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: { getUserMedia: jest.fn() },
    });
    mockSession.mockResolvedValue({
        type: "session",
        token: "ek_1",
        model: "gpt-realtime",
        name: "Pip",
        nameGated: true,
        triggers: ["pip"],
        otherTriggers: [],
    });
});

afterEach(() => {
    act(() => root.unmount());
    jest.useRealTimers();
});

it("runs the voices when it is the only visitor with a mic on", async () => {
    const { svc, voiceChat } = room("s1");
    await mount(svc, [pup()]);

    expect(svc.sendCommand).toHaveBeenCalledWith(VOICE_HOST_COMMAND, {
        live: [],
        gated: [],
        names: {},
    });
    expect(mockSession).toHaveBeenCalledWith({
        exhibitId: "space-1",
        avatarId: "pup",
    });
    expect(mockVoices).toHaveLength(1);
    const voice = mockVoices[0];
    expect(voice.start).toHaveBeenCalled();
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
    // It hears the room's mic (cloned) and plays its voice from the page.
    const audio = mockAudios[0];
    expect(audio.id).toBe("pup");
    expect(voice.opts.input).toBe(audio.input);
    await advance(1000);
    expect(audio.connectRemoteAudio).toHaveBeenCalledWith({});
    expect(audio.setMicMuted).toHaveBeenLastCalledWith(false);
    // Within 5 m (the default): it hears this visitor.
    expect(audio.setHearing).toHaveBeenLastCalledWith(true, {}, {});
    expect(voice.opts.canAnswer()).toBe(true);

    // Its voice reaches the room through this visitor's mic.
    const output = stream("pip-voice");
    act(() => voice.opts.onOutput(output));
    expect(audio.playOutput).toHaveBeenCalledWith(output);
    await advance(1000);
    expect(voiceChat.setExtraMicAudio).toHaveBeenLastCalledWith([output]);

    // Live: the room is told at once, gated by name.
    act(() => voice.opts.onStatus("live"));
    await advance(1000);
    expect(svc.sendCommand).toHaveBeenLastCalledWith(VOICE_HOST_COMMAND, {
        live: ["pup"],
        gated: ["pup"],
        names: { pup: "Pip" },
    });
    // Everyone sees its name.
    expect(latest.names).toEqual({ pup: "Pip" });
    expect(latest.live).toEqual({ pup: { gated: true } });
    expect(latest.micOn).toBe(true);

    // No dashboard to report usage to: OpenAI bills the space's key.
    expect(voice.opts.onUsage).toBeUndefined();
});

it("leaves the voices to a visitor already running them", async () => {
    const { svc, deliver, voiceChat } = room("s9");
    await mount(svc, [pup()]);
    expect(mockVoices).toHaveLength(1);
    act(() => mockVoices[0].opts.onOutput(stream("v")));

    act(() =>
        deliver(
            VOICE_HOST_COMMAND,
            { live: ["pup"], gated: [], names: { pup: 42, x: "y" } },
            "s5"
        )
    );
    await advance(1000);
    expect(mockVoices[0].close).toHaveBeenCalled();
    expect(mockAudios[0].dispose).toHaveBeenCalled();
    expect(voiceChat.setExtraMicAudio).toHaveBeenLastCalledWith([]);
    expect(latest.live).toEqual({ pup: { gated: false } });

    // That visitor goes quiet: this one takes over.
    await advance(HOST_EXPIRY_MS + 1000);
    expect(mockVoices).toHaveLength(2);
});

it("doesn't run voices without a published mic", async () => {
    const { svc, voiceChat } = room("s1");
    voiceChat.localMicStream = null;
    await mount(svc, [pup()]);
    expect(svc.sendCommand).not.toHaveBeenCalled();
    expect(mockSession).not.toHaveBeenCalled();
    expect(latest.micOn).toBe(false);
});

it("waits before trying again after a refusal", async () => {
    mockSession.mockResolvedValueOnce({ type: "refused", reason: "busy" });
    jest.spyOn(console, "warn").mockImplementation(() => {});
    const { svc } = room("s1");
    await mount(svc, [pup()]);
    await advance(5000);
    expect(mockSession).toHaveBeenCalledTimes(1);
    await advance(60_000);
    expect(mockSession).toHaveBeenCalledTimes(2);
});

it("plays animations and writes lines to the chat only from the visitor running the voices", async () => {
    const { svc, deliver, voiceChat } = room("s9");
    voiceChat.localMicStream = null;
    const avatar = pup();
    await mount(svc, [avatar]);

    act(() =>
        deliver(
            VOICE_HOST_COMMAND,
            { live: ["pup"], gated: [], names: { pup: 42, x: "y" } },
            "s5"
        )
    );
    await advance(1000);

    await act(async () => {
        deliver(
            VOICE_ANIMATION_COMMAND,
            { avatarId: "pup", animation: "wave" },
            "s7"
        );
        deliver(
            VOICE_CAPTION_COMMAND,
            { avatarId: "pup", text: "Hi from s7" },
            "s7"
        );
    });
    expect(avatar.playAnimation).not.toHaveBeenCalled();
    expect(chatLines).toEqual([]);

    await act(async () => {
        deliver(
            VOICE_ANIMATION_COMMAND,
            { avatarId: "pup", animation: "wave" },
            "s5"
        );
        deliver(
            VOICE_CAPTION_COMMAND,
            { avatarId: "pup", name: "Pip", text: "Hello!" },
            "s5"
        );
        deliver(
            VOICE_HEARD_COMMAND,
            { avatarId: "pup", text: "Hi Pip", speaker: "s9" },
            "s5"
        );
        deliver(
            VOICE_HEARD_COMMAND,
            { avatarId: "pup", text: "Hey all", speaker: "" },
            "s5"
        );
    });
    expect(avatar.stopAnimation).toHaveBeenCalledWith("avatar:idle");
    expect(avatar.playAnimation).toHaveBeenCalledWith("avatar:wave");
    // Newest first, as the chat keeps them.
    expect(
        chatLines.map(({ sessionId, username, text }) => ({
            sessionId,
            username,
            text,
        }))
    ).toEqual([
        {
            sessionId: "ai:pup:near",
            username: "Someone near Pip",
            text: "🎤 Hey all",
        },
        { sessionId: "s9", username: "Visitor", text: "🎤 Hi Pip" },
        { sessionId: "ai:pup", username: "Pip", text: "🎤 Hello!" },
    ]);
});

it("hears and answers only who is within its hearing range", async () => {
    const { svc, voiceChat } = room("s1");
    (voiceChat as any).micStreams = { near: stream("n"), far: stream("f") };
    mockPlayers.near = { position: { x: 4, y: 0, z: 3 } };
    mockPlayers.far = { position: { x: 20, y: 0, z: 0 } };
    mockMain.position = { x: 12, y: 0, z: 0 };
    const avatar = pup();
    avatar.userData.ai = { ...avatar.userData.ai, hearingRange: 4 } as any;
    await mount(svc, [avatar]);
    await advance(1000);
    const audio = mockAudios[0];
    expect(audio.setHearing).toHaveBeenLastCalledWith(
        false,
        { near: true, far: false },
        {}
    );
    expect(mockVoices[0].opts.canAnswer()).toBe(true);

    // Nobody near: it doesn't answer.
    mockPlayers.near.position = { x: 30, y: 0, z: 0 };
    expect(mockVoices[0].opts.canAnswer()).toBe(false);

    // Global: everyone, wherever they are.
    avatar.userData.ai = { ...avatar.userData.ai, global: true } as any;
    expect(mockVoices[0].opts.canAnswer()).toBe(true);
    await advance(1000);
    expect(audio.setHearing).toHaveBeenLastCalledWith(
        true,
        { near: true, far: true },
        {}
    );
    mockMain.position = { x: 0, y: 0, z: 0 };
});

it("characters hear each other only within range", async () => {
    const { svc } = room("s1");
    mockMain.position = { x: 100, y: 0, z: 0 };
    const at = (id: string, x: number, ai: any = {}) => {
        const a: any = pup();
        a.userData = {
            id,
            ai: {
                enabled: true,
                botId: `bot_${id.padEnd(16, "0").slice(0, 16)}`,
                hearingRange: 5,
                ...ai,
            },
        };
        a.position = { x, y: 0, z: 0, clone: () => ({}) };
        a.getWorldPosition = () => ({ x, y: 0, z: 0 });
        return a;
    };
    const romy = at("romy", 0);
    const maya = at("maya", 20);
    await mount(svc, [romy, maya]);
    await advance(1000);
    const [romyAudio, mayaAudio] = mockAudios;
    expect(romyAudio.setHearing).toHaveBeenLastCalledWith(
        false,
        {},
        { maya: false }
    );
    // Nobody near romy, maya too far: no reply either.
    expect(mockVoices[0].opts.canAnswer()).toBe(false);

    maya.getWorldPosition = () => ({ x: 4, y: 0, z: 0 });
    await advance(1000);
    expect(romyAudio.setHearing).toHaveBeenLastCalledWith(
        false,
        {},
        { maya: true }
    );
    expect(mayaAudio.setHearing).toHaveBeenLastCalledWith(
        false,
        {},
        { romy: true }
    );
    mockMain.position = { x: 0, y: 0, z: 0 };
});

it("says who it heard when only one visitor was near", async () => {
    const { svc, voiceChat } = room("s1");
    (voiceChat as any).micStreams = { s2: stream("two") };
    mockPlayers.s2 = { position: { x: 50, y: 0, z: 0 } };
    await mount(svc, [pup()]);
    const voice = mockVoices[0];
    act(() => voice.opts.onHeard("What is this?"));
    expect(svc.sendCommand).toHaveBeenLastCalledWith(VOICE_HEARD_COMMAND, {
        avatarId: "pup",
        text: "What is this?",
        speaker: "s1",
    });
    expect(chatLines[0]).toMatchObject({
        sessionId: "s1",
        text: "🎤 What is this?",
    });

    // Two near: nobody in particular.
    mockPlayers.s2.position = { x: 3, y: 0, z: 0 };
    act(() => voice.opts.onHeard("Hello"));
    expect(svc.sendCommand).toHaveBeenLastCalledWith(VOICE_HEARD_COMMAND, {
        avatarId: "pup",
        text: "Hello",
        speaker: "",
    });
});

it("writes a long reply as several chat messages, in order", async () => {
    const { svc, deliver } = room("s9");
    await mount(svc, [pup()]);
    act(() =>
        deliver(
            VOICE_HOST_COMMAND,
            { live: ["pup"], gated: [], names: {} },
            "s5"
        )
    );
    await advance(1000);
    const reply = "Here is a long answer about this work. ".repeat(10).trim();
    act(() =>
        deliver(
            VOICE_CAPTION_COMMAND,
            { avatarId: "pup", name: "Pip", text: reply },
            "s5"
        )
    );
    // Newest first in the chat: the last part on top.
    const parts = chatLines.slice().reverse();
    expect(parts.length).toBeGreaterThan(1);
    expect(parts[0].text.endsWith(`(1/${parts.length})`)).toBe(true);
    expect(
        parts[parts.length - 1].text.endsWith(
            `(${parts.length}/${parts.length})`
        )
    ).toBe(true);
});

function privatePup() {
    const avatar = pup();
    (avatar.userData.ai as any).private = true;
    return avatar;
}

it("a private avatar talks with each visitor on their own, nothing to the room", async () => {
    const { svc, voiceChat } = room("s1");
    const avatar = privatePup();
    await mount(svc, [avatar]);

    // No host election and no room mix for it.
    expect(svc.sendCommand).not.toHaveBeenCalled();
    expect(mockVoices).toHaveLength(1);
    const voice = mockVoices[0];
    const audio = mockAudios[0];
    await advance(1000);
    expect(audio.connectRemoteAudio).not.toHaveBeenCalled();
    // It hears only this visitor.
    expect(audio.setHearing).toHaveBeenLastCalledWith(true, {}, {});
    act(() => voice.opts.onOutput(stream("pip-voice")));
    act(() => voice.opts.onStatus("live"));
    await advance(1000);
    expect(voiceChat.setExtraMicAudio).not.toHaveBeenCalled();
    expect(latest.live).toEqual({ pup: { gated: true } });
    expect(latest.names).toEqual({ pup: "Pip" });

    // What is said and heard goes into this visitor's chat only.
    act(() => voice.opts.onHeard("Hello"));
    act(() => voice.opts.onCaption("Hi there"));
    expect(svc.sendCommand).not.toHaveBeenCalled();
    expect(chatLines.map((m) => [m.username, m.text])).toEqual([
        ["Pip", "🎤 Hi there"],
        ["You", "🎤 Hello"],
    ]);

    // Animations play here, not through the room.
    await act(async () => voice.opts.onAnimation("wave"));
    expect(svc.sendCommand).not.toHaveBeenCalled();
    expect(avatar.playAnimation).toHaveBeenCalled();
});

it("a private conversation starts in range and ends a while after leaving", async () => {
    const { svc } = room("s1");
    mockMain.position = { x: 40, y: 0, z: 0 };
    try {
        await mount(svc, [privatePup()]);
        await advance(1000);
        expect(mockSession).not.toHaveBeenCalled();

        mockMain.position = { x: 3, y: 0, z: 0 };
        await advance(1000);
        expect(mockVoices).toHaveLength(1);
        expect(mockVoices[0].opts.canAnswer()).toBe(true);

        // Out of range: it stops hearing at once, and ends later.
        mockMain.position = { x: 40, y: 0, z: 0 };
        await advance(1000);
        expect(mockAudios[0].setHearing).toHaveBeenLastCalledWith(
            false,
            {},
            {}
        );
        expect(mockVoices[0].opts.canAnswer()).toBe(false);
        expect(mockVoices[0].close).not.toHaveBeenCalled();
        await advance(20_000);
        expect(mockVoices[0].close).toHaveBeenCalled();
        expect(mockAudios[0].dispose).toHaveBeenCalled();
    } finally {
        mockMain.position = { x: 0, y: 0, z: 0 };
    }
});

it("runs a private avatar here even while another visitor hosts the room's", async () => {
    const { svc, deliver } = room("s9");
    await mount(svc, [privatePup()]);
    act(() =>
        deliver(VOICE_HOST_COMMAND, { live: [], gated: [], names: {} }, "s5")
    );
    await advance(1000);
    expect(mockVoices).toHaveLength(1);
    expect(mockVoices[0].close).not.toHaveBeenCalled();
});

const WALK = { type: "walk", x: 1, y: 0, z: 1, face: null };

it("a room avatar's walk is planned by its host and walked by everyone", async () => {
    const { svc } = room("s1");
    const avatar = pup();
    await mount(svc, [avatar]);
    const voice = mockVoices[0];
    expect(voice.opts.artworkTitles).toEqual(["Sunflowers"]);
    mockPlanMove.mockResolvedValueOnce({ plan: WALK });

    let result: any;
    await act(async () => {
        result = await voice.opts.onMove({ to: "visitor" });
    });
    expect(result).toEqual({ success: true });
    // The visitor near it (this one) is who it walks to.
    expect(mockPlanMove.mock.calls[0][2].visitor).toEqual({
        x: 0,
        y: 0,
        z: 0,
    });
    expect(svc.sendCommand).toHaveBeenCalledWith(VOICE_MOVE_COMMAND, {
        avatarId: "pup",
        plan: WALK,
    });
    // The room's echo walks this visitor's copy too.
    expect(mockApplyMove).toHaveBeenCalledWith(avatar, WALK);
});

it("ignores walks from anyone but the host", async () => {
    const { svc, deliver, voiceChat } = room("s9");
    voiceChat.localMicStream = null;
    await mount(svc, [pup()]);
    act(() =>
        deliver(
            VOICE_HOST_COMMAND,
            { live: ["pup"], gated: [], names: {} },
            "s5"
        )
    );
    await advance(1000);
    act(() =>
        deliver(VOICE_MOVE_COMMAND, { avatarId: "pup", plan: WALK }, "s7")
    );
    expect(mockApplyMove).not.toHaveBeenCalled();
    act(() =>
        deliver(VOICE_MOVE_COMMAND, { avatarId: "pup", plan: WALK }, "s5")
    );
    expect(mockApplyMove).toHaveBeenCalledTimes(1);
});

it("a private avatar walks only here, and says why it can't", async () => {
    const { svc } = room("s1");
    const avatar = privatePup();
    await mount(svc, [avatar]);
    const voice = mockVoices[0];
    mockPlanMove.mockResolvedValueOnce({ plan: WALK });
    await act(async () => voice.opts.onMove({ to: "wander" }));
    expect(mockApplyMove).toHaveBeenCalledWith(avatar, WALK);
    expect(svc.sendCommand).not.toHaveBeenCalledWith(
        VOICE_MOVE_COMMAND,
        expect.anything()
    );

    mockPlanMove.mockResolvedValueOnce({ error: "Nobody is near you" });
    let result: any;
    await act(async () => {
        result = await voice.opts.onMove({ to: "visitor" });
    });
    expect(result).toEqual({ success: false, error: "Nobody is near you" });
});

it("sends everyone back to their spot when leaving", async () => {
    const { svc } = room("s1");
    await mount(svc, [pup()]);
    act(() => root.unmount());
    expect(mockDisposeWalkers).toHaveBeenCalled();
    root = createRoot(container);
});
