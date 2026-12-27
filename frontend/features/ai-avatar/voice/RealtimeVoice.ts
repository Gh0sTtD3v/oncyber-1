/**
 * One voiced avatar's live conversation with the model, in the browser of
 * the visitor who runs the room's AI voices.
 *
 * The server got a one-minute token for it from the AI console, with the
 * bot's instructions, knowledge and voice already set; this only offers the
 * audio and adds the one tool the console can't know about: playing the
 * avatar's animations.
 */
import { captionText, isAddressed, VOICE_ANIMATIONS } from "./voiceRules";

export interface VoiceSessionInfo {
    token: string;
    model: string;
    name: string;
    nameGated: boolean;
    triggers: string[];
    otherTriggers: string[];
}

export type RealtimeStatus = "connecting" | "live" | "failed" | "closed";

export interface RealtimeVoiceOptions {
    session: VoiceSessionInfo;
    /** What it hears: the room mixed for this avatar (see VoiceInputs). */
    input: MediaStream;
    onOutput: (stream: MediaStream) => void;
    onStatus: (status: RealtimeStatus, detail?: string) => void;
    onCaption: (text: string) => void;
    /** Tokens one response used (the model's own count). */
    onUsage?: (tokens: number) => void;
    onAnimation: (name: string) => void;
    /**
     * Walking: when given, the bot gets a `move` tool. Resolves with what
     * to tell the model (success, or why not).
     */
    onMove?: (request: {
        to: string;
        artwork?: string;
    }) => Promise<{ success: boolean; error?: string }>;
    /** Artworks it can walk to, by title (listed to the model). */
    artworkTitles?: string[];
    /** What it heard someone in range say (for the chat transcript). */
    onHeard?: (text: string) => void;
    /** Someone is within its hearing range (else it doesn't answer). */
    canAnswer?: () => boolean;
    /** Injected in tests. */
    fetchImpl?: typeof fetch;
    createPeer?: () => RTCPeerConnection;
}

export const REALTIME_URL = "https://api.openai.com/v1/realtime/calls";

const ICE_WAIT_MS = 3000;

/**
 * The direction of the answer's audio line: "sendrecv" or "sendonly" when
 * the model will send its voice, "recvonly"/"inactive" when it won't.
 */
export function answerAudioDirection(sdp: string): string {
    const audio = sdp
        .split(/\r?\nm=/)
        .find((part) => part.replace(/^m=/, "").startsWith("audio"));
    if (!audio) return "no audio line";
    const match = audio.match(/\na=(sendrecv|sendonly|recvonly|inactive)/);
    return match ? match[1] : "sendrecv";
}

export class RealtimeVoice {
    private peer: RTCPeerConnection | null = null;
    private events: RTCDataChannel | null = null;
    private closed = false;
    status: RealtimeStatus = "connecting";

    constructor(private readonly opts: RealtimeVoiceOptions) {}

    private setStatus(status: RealtimeStatus, detail?: string) {
        if (this.closed && status !== "closed") return;
        this.status = status;
        this.opts.onStatus(status, detail);
    }

    async start() {
        const { session, input } = this.opts;
        const fetchImpl = this.opts.fetchImpl ?? fetch;
        const peer = (
            this.opts.createPeer ?? (() => new RTCPeerConnection())
        )();
        this.peer = peer;

        peer.ontrack = (event) => {
            console.info(
                `[ai-voice] ${session.name || "avatar"} sent a`,
                event.track?.kind,
                "track"
            );
            const stream = event.streams?.[0] ?? new MediaStream([event.track]);
            this.opts.onOutput(stream);
        };
        peer.onconnectionstatechange = () => {
            if (peer.connectionState === "connected") this.setStatus("live");
            // Sessions end (time limit, network): the host starts a new one.
            if (
                peer.connectionState === "failed" ||
                peer.connectionState === "closed"
            )
                this.setStatus("failed", "connection");
        };

        input.getAudioTracks().forEach((track) => peer.addTrack(track, input));

        const events = peer.createDataChannel("oai-events");
        this.events = events;
        events.onopen = () => this.sendTools();
        events.onmessage = (event) => {
            try {
                this.handle(JSON.parse(event.data));
            } catch (error) {
                console.warn("[ai-voice] unreadable event", error);
            }
        };

        try {
            await peer.setLocalDescription(await peer.createOffer());
            await this.waitForIce(peer);
            if (this.closed) return;
            const response = await fetchImpl(
                `${REALTIME_URL}?model=${encodeURIComponent(session.model)}`,
                {
                    method: "POST",
                    headers: {
                        Authorization: `Bearer ${session.token}`,
                        "Content-Type": "application/sdp",
                    },
                    body: peer.localDescription?.sdp,
                }
            );
            if (!response.ok) throw new Error(`model ${response.status}`);
            const sdp = await response.text();
            if (this.closed) return;
            // Whether the model will send its voice back at all.
            console.info(
                `[ai-voice] ${session.name || "avatar"} audio back:`,
                answerAudioDirection(sdp)
            );
            await peer.setRemoteDescription({ type: "answer", sdp });
        } catch (error) {
            console.warn("[ai-voice] could not connect", error);
            this.setStatus("failed", "connect");
            this.close();
        }
    }

    private waitForIce(peer: RTCPeerConnection) {
        if (peer.iceGatheringState === "complete") return Promise.resolve();
        return new Promise<void>((resolve) => {
            const done = () => {
                peer.removeEventListener("icegatheringstatechange", check);
                clearTimeout(timer);
                resolve();
            };
            const check = () => {
                if (peer.iceGatheringState === "complete") done();
            };
            // Enough candidates are usually there long before "complete".
            const timer = setTimeout(done, ICE_WAIT_MS);
            peer.addEventListener("icegatheringstatechange", check);
        });
    }

    private send(data: unknown) {
        if (this.events?.readyState === "open")
            this.events.send(JSON.stringify(data));
    }

    /**
     * Only what the console can't know: the avatar's animations. Its
     * instructions, voice and turn taking were set with the token.
     */
    private sendTools() {
        this.send({
            type: "session.update",
            session: {
                type: "realtime",
                tools: [
                    {
                        type: "function",
                        name: "play_animation",
                        description:
                            "Play one of the character's body animations.",
                        parameters: {
                            type: "object",
                            properties: {
                                animation: {
                                    type: "string",
                                    enum: Object.keys(VOICE_ANIMATIONS),
                                },
                            },
                            required: ["animation"],
                        },
                    },
                    ...(this.opts.onMove ? [this.moveTool()] : []),
                ],
            },
        });
    }

    private moveTool() {
        const titles = (this.opts.artworkTitles ?? []).filter(Boolean);
        return {
            type: "function",
            name: "move",
            description:
                "Walk somewhere in the space: to the visitor talking to you, " +
                "to an artwork (by its title), around nearby, back to your " +
                "own spot, or stop where you are.",
            parameters: {
                type: "object",
                properties: {
                    to: {
                        type: "string",
                        enum: ["visitor", "artwork", "wander", "home", "stop"],
                    },
                    ...(titles.length
                        ? {
                              artwork: {
                                  type: "string",
                                  enum: titles,
                                  description: "With to: artwork.",
                              },
                          }
                        : {}),
                },
                required: ["to"],
            },
        };
    }

    /** Exposed for tests. */
    handle(data: any) {
        const { session } = this.opts;
        switch (data?.type) {
            case "conversation.item.input_audio_transcription.completed": {
                const heard = typeof data.transcript === "string";
                if (!heard) return;
                const near = this.opts.canAnswer?.() ?? true;
                const addressed =
                    near &&
                    (!session.nameGated ||
                        isAddressed(
                            data.transcript,
                            session.triggers,
                            session.otherTriggers
                        ));
                // What it heard, to check that the room reaches it.
                console.info(
                    `[ai-voice] ${session.name || "avatar"} heard:`,
                    data.transcript,
                    addressed
                        ? "(answering)"
                        : near
                        ? "(not named, ignored)"
                        : "(nobody in range, ignored)"
                );
                if (near) this.opts.onHeard?.(data.transcript);
                if (addressed) this.answer();
                return;
            }
            case "input_audio_buffer.speech_started":
                console.info(
                    `[ai-voice] ${session.name || "avatar"} hears speech`
                );
                return;
            case "session.created":
            case "session.updated": {
                // The server sets how it answers; text alone means visitors
                // read it but never hear it.
                const modes =
                    data.session?.output_modalities ?? data.session?.modalities;
                if (data.type === "session.created")
                    console.info(
                        `[ai-voice] ${
                            session.name || "avatar"
                        } session answers in:`,
                        Array.isArray(modes) ? modes.join(", ") : "(not said)"
                    );
                if (Array.isArray(modes) && !modes.includes("audio"))
                    console.warn(
                        `[ai-voice] ${
                            session.name || "avatar"
                        } answers in text only (${modes.join(
                            ", "
                        )}): check the session setup on the server`
                    );
                return;
            }
            case "response.created":
                // The model may answer on its own: not with nobody near.
                if (this.opts.canAnswer && !this.opts.canAnswer()) {
                    console.info(
                        `[ai-voice] ${
                            session.name || "avatar"
                        } nobody in range: reply cancelled`
                    );
                    this.send({ type: "response.cancel" });
                }
                return;
            case "response.output_audio_transcript.done":
            case "response.output_text.done": {
                const said = data.transcript ?? data.text;
                if (typeof said === "string" && said.trim())
                    console.info(
                        `[ai-voice] ${session.name || "avatar"} said:`,
                        said
                    );
                const text = captionText(said);
                if (text) this.opts.onCaption(text);
                return;
            }
            case "response.done": {
                const reply = data.response;
                const kinds = (reply?.output ?? []).flatMap((item: any) =>
                    (item?.content ?? []).map((part: any) => part?.type)
                );
                console.info(
                    `[ai-voice] ${session.name || "avatar"} reply ${
                        reply?.status ?? "done"
                    }:`,
                    kinds.join(", ") || "(nothing)",
                    reply?.status_details?.reason ?? ""
                );
                if (kinds.includes("output_audio")) this.logReceived();
                const tokens = reply?.usage?.total_tokens;
                if (Number.isInteger(tokens) && tokens > 0)
                    this.opts.onUsage?.(tokens);
                return;
            }
            case "response.function_call_arguments.done":
                void this.callFunction(data);
                return;
            case "error":
                console.warn("[ai-voice] model error", data.error);
                return;
        }
    }

    private async callFunction(data: any) {
        let args: any = {};
        try {
            args = JSON.parse(data.arguments || "{}");
        } catch {
            args = {};
        }
        let result: Record<string, unknown>;
        if (data.name === "move" && this.opts.onMove) {
            try {
                result = await this.opts.onMove({
                    to: typeof args.to === "string" ? args.to : "",
                    artwork:
                        typeof args.artwork === "string"
                            ? args.artwork
                            : undefined,
                });
            } catch {
                result = { success: false, error: "Could not walk" };
            }
            if (this.closed) return;
        } else if (
            data.name === "play_animation" &&
            Object.prototype.hasOwnProperty.call(
                VOICE_ANIMATIONS,
                args.animation
            )
        ) {
            this.opts.onAnimation(args.animation);
            result = { success: true, animation: args.animation };
        } else {
            result = { success: false, error: "Not available" };
        }
        this.send({
            type: "conversation.item.create",
            item: {
                type: "function_call_output",
                call_id: data.call_id,
                output: JSON.stringify(result),
            },
        });
        this.answer();
    }

    /**
     * Whether its voice actually reaches this browser: packets received
     * and how loud they were. Checked just after a spoken reply.
     */
    private logReceived() {
        const peer = this.peer;
        const name = this.opts.session.name || "avatar";
        setTimeout(() => {
            peer?.getStats?.()
                .then((stats) => {
                    let found = false;
                    stats.forEach((report: any) => {
                        if (report.type !== "inbound-rtp") return;
                        if (report.kind !== "audio") return;
                        found = true;
                        console.info(`[ai-voice] ${name} voice received:`, {
                            packets: report.packetsReceived,
                            bytes: report.bytesReceived,
                            lost: report.packetsLost,
                            level: report.audioLevel,
                            energy: report.totalAudioEnergy,
                            concealed: report.concealedSamples,
                            samples: report.totalSamplesReceived,
                        });
                    });
                    if (!found)
                        console.info(
                            `[ai-voice] ${name} voice received: no audio stream`
                        );
                })
                .catch(() => {});
        }, 1500);
    }

    /** Asks for a reply; how it answers is set when the session starts. */
    private answer() {
        this.send({ type: "response.create" });
    }

    close() {
        if (this.closed) return;
        this.closed = true;
        try {
            this.events?.close();
        } catch {}
        try {
            this.peer?.close();
        } catch {}
        this.events = null;
        this.peer = null;
        this.setStatus("closed");
    }
}
