import {
    answerAudioDirection,
    RealtimeVoice,
    REALTIME_URL,
} from "./RealtimeVoice";
import { FakeStream } from "@utils/voiceChat/audioFakes";

class FakeChannel {
    readyState = "open";
    sent: any[] = [];
    onopen: () => void;
    onmessage: (e: any) => void;
    send(data: string) {
        this.sent.push(JSON.parse(data));
    }
    close = jest.fn();
}

class FakePeer {
    channel = new FakeChannel();
    connectionState = "new";
    iceGatheringState = "complete";
    localDescription: any = null;
    remote: any = null;
    tracks: any[] = [];
    ontrack: (e: any) => void;
    onconnectionstatechange: () => void;
    addTrack(track: any) {
        this.tracks.push(track);
    }
    createDataChannel() {
        return this.channel;
    }
    async createOffer() {
        return { type: "offer", sdp: "offer-sdp" };
    }
    async setLocalDescription(d: any) {
        this.localDescription = d;
    }
    async setRemoteDescription(d: any) {
        this.remote = d;
    }
    addEventListener() {}
    removeEventListener() {}
    close = jest.fn();
}

const session = {
    token: "ek_1",
    model: "gpt-realtime",
    name: "Romy",
    nameGated: true,
    triggers: ["romy"],
    otherTriggers: ["maya"],
};

function setup(overrides: any = {}, extra: any = {}) {
    const peer = new FakePeer();
    const calls = {
        output: jest.fn(),
        status: jest.fn(),
        caption: jest.fn(),
        usage: jest.fn(),
        animation: jest.fn(),
    };
    const fetchImpl = jest.fn(async () => ({
        ok: true,
        text: async () => "answer-sdp",
    }));
    const voice = new RealtimeVoice({
        session: { ...session, ...overrides },
        input: new FakeStream() as any,
        onOutput: calls.output,
        onStatus: calls.status,
        onCaption: calls.caption,
        onUsage: calls.usage,
        onAnimation: calls.animation,
        fetchImpl: fetchImpl as any,
        createPeer: () => peer as any,
        ...extra,
    });
    return { voice, peer, calls, fetchImpl };
}

it("offers the room's audio to the model with the one-minute token", async () => {
    const { voice, peer, fetchImpl, calls } = setup();
    await voice.start();
    expect(peer.tracks).toHaveLength(1);
    expect(fetchImpl).toHaveBeenCalledWith(
        `${REALTIME_URL}?model=gpt-realtime`,
        expect.objectContaining({
            method: "POST",
            headers: expect.objectContaining({ Authorization: "Bearer ek_1" }),
            body: "offer-sdp",
        })
    );
    expect(peer.remote).toEqual({ type: "answer", sdp: "answer-sdp" });

    peer.connectionState = "connected";
    peer.onconnectionstatechange();
    expect(calls.status).toHaveBeenLastCalledWith("live", undefined);

    const stream = new FakeStream();
    peer.ontrack({ streams: [stream] });
    expect(calls.output).toHaveBeenCalledWith(stream);
});

it("adds only the animation tool when the channel opens", async () => {
    const { voice, peer } = setup();
    await voice.start();
    peer.channel.onopen();
    const update = peer.channel.sent[0];
    expect(update.type).toBe("session.update");
    expect(update.session.tools.map((t: any) => t.name)).toEqual([
        "play_animation",
    ]);
    // Instructions and voice come from the console, not from here.
    expect(update.session.instructions).toBeUndefined();
});

it("adds a move tool listing the artworks when it can walk", async () => {
    const onMove = jest.fn(async () => ({ success: true }));
    const { voice, peer } = setup(
        {},
        { onMove, artworkTitles: ["Sunflowers", "Dusk"] }
    );
    await voice.start();
    peer.channel.onopen();
    const tools = peer.channel.sent[0].session.tools;
    expect(tools.map((t: any) => t.name)).toEqual(["play_animation", "move"]);
    const move = tools[1].parameters.properties;
    expect(move.to.enum).toEqual([
        "visitor",
        "artwork",
        "wander",
        "home",
        "stop",
    ]);
    expect(move.artwork.enum).toEqual(["Sunflowers", "Dusk"]);
});

it("walks when asked and tells the model how it went", async () => {
    const onMove = jest
        .fn()
        .mockResolvedValueOnce({ success: true })
        .mockResolvedValueOnce({ success: false, error: "Nobody is near you" });
    const { voice, peer } = setup({}, { onMove });
    await voice.start();
    const call = (id: string, args: string) =>
        voice.handle({
            type: "response.function_call_arguments.done",
            name: "move",
            call_id: id,
            arguments: args,
        });
    call("m1", '{"to":"artwork","artwork":"Dusk"}');
    call("m2", '{"to":"visitor"}');
    await new Promise((r) => setTimeout(r, 0));
    expect(onMove).toHaveBeenNthCalledWith(1, {
        to: "artwork",
        artwork: "Dusk",
    });
    expect(onMove).toHaveBeenNthCalledWith(2, {
        to: "visitor",
        artwork: undefined,
    });
    const outputs = peer.channel.sent
        .filter((e) => e.type === "conversation.item.create")
        .map((e) => [e.item.call_id, JSON.parse(e.item.output)]);
    expect(outputs).toEqual([
        ["m1", { success: true }],
        ["m2", { success: false, error: "Nobody is near you" }],
    ]);
});

it("answers only when named first, if the bot is name gated", async () => {
    const { voice, peer } = setup();
    await voice.start();
    const heard = (transcript: string) =>
        voice.handle({
            type: "conversation.item.input_audio_transcription.completed",
            transcript,
        });
    heard("what is this painting?");
    heard("Maya and Romy, hello");
    expect(peer.channel.sent).toEqual([]);
    heard("Romy, what is this?");
    expect(peer.channel.sent).toEqual([{ type: "response.create" }]);
});

it("answers everything when not gated", async () => {
    const { voice, peer } = setup({ nameGated: false });
    await voice.start();
    voice.handle({
        type: "conversation.item.input_audio_transcription.completed",
        transcript: "hello",
    });
    expect(peer.channel.sent).toEqual([{ type: "response.create" }]);
});

it("reports captions and usage", async () => {
    const { voice, calls } = setup();
    voice.handle({
        type: "response.output_audio_transcript.done",
        transcript: " This is  Dusk. ",
    });
    voice.handle({
        type: "response.done",
        response: { usage: { total_tokens: 321 } },
    });
    voice.handle({ type: "response.done", response: {} });
    expect(calls.caption).toHaveBeenCalledWith("This is Dusk.");
    expect(calls.usage).toHaveBeenCalledTimes(1);
    expect(calls.usage).toHaveBeenCalledWith(321);
});

it("plays known animations and answers the call either way", async () => {
    const { voice, peer, calls } = setup();
    await voice.start();
    voice.handle({
        type: "response.function_call_arguments.done",
        name: "play_animation",
        call_id: "c1",
        arguments: '{"animation":"wave"}',
    });
    voice.handle({
        type: "response.function_call_arguments.done",
        name: "play_animation",
        call_id: "c2",
        arguments: '{"animation":"moonwalk"}',
    });
    expect(calls.animation).toHaveBeenCalledTimes(1);
    expect(calls.animation).toHaveBeenCalledWith("wave");
    const outputs = peer.channel.sent.filter(
        (e) => e.type === "conversation.item.create"
    );
    expect(outputs.map((e) => JSON.parse(e.item.output).success)).toEqual([
        true,
        false,
    ]);
    expect(outputs.map((e) => e.item.call_id)).toEqual(["c1", "c2"]);
});

it("fails cleanly when the model refuses the offer", async () => {
    const { voice, peer, fetchImpl, calls } = setup();
    fetchImpl.mockResolvedValueOnce({ ok: false, status: 401 } as any);
    jest.spyOn(console, "warn").mockImplementation(() => {});
    await voice.start();
    expect(calls.status).toHaveBeenCalledWith("failed", "connect");
    expect(peer.close).toHaveBeenCalled();
});

it("reports a dropped session so it can be started again", async () => {
    const { voice, peer, calls } = setup();
    await voice.start();
    peer.connectionState = "closed";
    peer.onconnectionstatechange();
    expect(calls.status).toHaveBeenLastCalledWith("failed", "connection");
});

it("warns when the session answers in text only", () => {
    const { voice, calls } = setup();
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    voice.handle({
        type: "session.created",
        session: { output_modalities: ["text"] },
    });
    const textOnly = () =>
        warn.mock.calls.some(([m]) => String(m).includes("text only"));
    expect(textOnly()).toBe(true);
    warn.mockClear();
    voice.handle({
        type: "session.updated",
        session: { output_modalities: ["audio"] },
    });
    expect(textOnly()).toBe(false);
    // Text answers still show as captions.
    voice.handle({ type: "response.output_text.done", text: "Hi there" });
    expect(calls.caption).toHaveBeenCalledWith("Hi there");
    warn.mockRestore();
});

it("reads whether the model will send its voice back", () => {
    const sdp = (audio: string) =>
        `v=0\r\no=- 1 2 IN IP4 0.0.0.0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n${audio}m=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=sendrecv\r\n`;
    expect(answerAudioDirection(sdp("a=sendrecv\r\n"))).toBe("sendrecv");
    expect(answerAudioDirection(sdp("a=recvonly\r\n"))).toBe("recvonly");
    // The data channel's line doesn't count for audio.
    expect(answerAudioDirection(sdp(""))).toBe("sendrecv");
    expect(answerAudioDirection("v=0\r\nm=application 9\r\n")).toBe(
        "no audio line"
    );
});

it("doesn't answer, or cancels, with nobody in range; logs both sides", async () => {
    let near = false;
    const { voice, peer } = setup({ nameGated: false });
    (voice as any).opts.canAnswer = () => near;
    await voice.start();
    const info = jest.spyOn(console, "info").mockImplementation(() => {});
    voice.handle({
        type: "conversation.item.input_audio_transcription.completed",
        transcript: "hello",
    });
    expect(peer.channel.sent).toEqual([]);
    expect(info).toHaveBeenCalledWith(
        expect.stringContaining("heard:"),
        "hello",
        "(nobody in range, ignored)"
    );
    // A reply the model starts by itself is cancelled.
    voice.handle({ type: "response.created" });
    expect(peer.channel.sent).toEqual([{ type: "response.cancel" }]);

    near = true;
    voice.handle({ type: "response.created" });
    expect(peer.channel.sent).toHaveLength(1);
    voice.handle({
        type: "response.output_audio_transcript.done",
        transcript: "Hi!",
    });
    expect(info).toHaveBeenCalledWith(expect.stringContaining("said:"), "Hi!");
    info.mockRestore();
});

it("reports what it heard in range, named or not", async () => {
    const { voice } = setup();
    const heard = jest.fn();
    (voice as any).opts.onHeard = heard;
    let near = true;
    (voice as any).opts.canAnswer = () => near;
    const info = jest.spyOn(console, "info").mockImplementation(() => {});
    const say = (transcript: string) =>
        voice.handle({
            type: "conversation.item.input_audio_transcription.completed",
            transcript,
        });
    say("what is this painting?");
    expect(heard).toHaveBeenLastCalledWith("what is this painting?");
    near = false;
    say("far away");
    expect(heard).toHaveBeenCalledTimes(1);
    info.mockRestore();
});
