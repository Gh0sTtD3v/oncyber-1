/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { useAiVoice, type AiVoiceState } from "./useAiVoice";
import {
    HOST_EXPIRY_MS,
    VOICE_ANIMATION_COMMAND,
    VOICE_CAPTION_COMMAND,
    VOICE_HOST_COMMAND,
} from "./voiceRules";

jest.mock("@components/_3DExhibit-v2/three/camera", () => ({
    __esModule: true,
    default: { isEditing: false },
}));

const mockSession = jest.fn();
const mockUsage = jest.fn((_args: any) => Promise.resolve({ ok: true }));
jest.mock("@api/ai/_api", () => ({
    __esModule: true,
    default: {
        opts: () => ({ avatarVoiceSession: (a: any) => mockSession(a) }),
        avatarVoiceUsage: (a: any) => mockUsage(a),
    },
}));

const mockVoices: any[] = [];
jest.mock("./RealtimeVoice", () => ({
    RealtimeVoice: jest.fn().mockImplementation((opts) => {
        const voice = { opts, start: jest.fn(), close: jest.fn() };
        mockVoices.push(voice);
        return voice;
    }),
}));
jest.mock("./VoiceInputs", () => ({
    VoiceInputs: jest.fn().mockImplementation(() => ({
        inputFor: jest.fn(() => ({ id: "input" })),
        setMic: jest.fn(),
        setMicEnabled: jest.fn(),
        setPeers: jest.fn(),
        setBotVoice: jest.fn(),
        removeBot: jest.fn(),
        dispose: jest.fn(),
    })),
}));

const stream = (id: string) => ({
    id,
    getTracks: () => [],
    getAudioTracks: () => [{}],
});

function pup() {
    return {
        isAvatarModel: true,
        userData: { id: "pup", ai: { enabled: true, botId: "bot_pip" } },
        activeAnimations: { "avatar:idle": true },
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

async function mount(svc: any, artworks: any[]) {
    const world = { current: { getArtworks: () => artworks } };
    await act(async () => {
        root.render(
            <Probe
                world={world}
                exhibitId="space-1"
                multiplayer={{ MultiplayerService: { current: svc } }}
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
    container = document.createElement("div");
    root = createRoot(container);
    Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: {
            getUserMedia: jest.fn(() => Promise.resolve(stream("raw-mic"))),
        },
    });
    (globalThis as any).Audio = jest.fn(() => ({
        play: jest.fn(() => Promise.resolve()),
        pause: jest.fn(),
    }));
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
    });
    expect(mockSession).toHaveBeenCalledWith({
        exhibitId: "space-1",
        avatarId: "pup",
    });
    expect(mockVoices).toHaveLength(1);
    const voice = mockVoices[0];
    expect(voice.start).toHaveBeenCalled();

    // Its voice reaches the room through this visitor's mic.
    const output = stream("pip-voice");
    act(() => voice.opts.onOutput(output));
    await advance(1000);
    expect(voiceChat.setExtraMicAudio).toHaveBeenLastCalledWith([output]);

    // Live: the room is told at once, gated by name.
    act(() => voice.opts.onStatus("live"));
    await advance(1000);
    expect(svc.sendCommand).toHaveBeenLastCalledWith(VOICE_HOST_COMMAND, {
        live: ["pup"],
        gated: ["pup"],
    });
    expect(latest.live).toEqual({ pup: { gated: true } });
    expect(latest.micOn).toBe(true);

    // Usage goes to the server.
    voice.opts.onUsage(99);
    expect(mockUsage).toHaveBeenCalledWith({
        exhibitId: "space-1",
        avatarId: "pup",
        tokens: 99,
    });
});

it("leaves the voices to a visitor already running them", async () => {
    const { svc, deliver, voiceChat } = room("s9");
    await mount(svc, [pup()]);
    expect(mockVoices).toHaveLength(1);
    act(() => mockVoices[0].opts.onOutput(stream("v")));

    act(() => deliver(VOICE_HOST_COMMAND, { live: ["pup"], gated: [] }, "s5"));
    await advance(1000);
    expect(mockVoices[0].close).toHaveBeenCalled();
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

it("plays animations and shows captions only from the visitor running the voices", async () => {
    const { svc, deliver, voiceChat } = room("s9");
    voiceChat.localMicStream = null;
    const avatar = pup();
    await mount(svc, [avatar]);

    act(() => deliver(VOICE_HOST_COMMAND, { live: ["pup"], gated: [] }, "s5"));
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
    expect(latest.captions).toEqual({});

    await act(async () => {
        deliver(
            VOICE_ANIMATION_COMMAND,
            { avatarId: "pup", animation: "wave" },
            "s5"
        );
        deliver(
            VOICE_CAPTION_COMMAND,
            { avatarId: "pup", text: "Hello!" },
            "s5"
        );
    });
    expect(avatar.stopAnimation).toHaveBeenCalledWith("avatar:idle");
    expect(avatar.playAnimation).toHaveBeenCalledWith("avatar:wave");
    expect(latest.captions.pup.text).toBe("Hello!");
});
