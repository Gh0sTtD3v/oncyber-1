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
    onUsage: (tokens: number) => void;
    onAnimation: (name: string) => void;
    /** Injected in tests. */
    fetchImpl?: typeof fetch;
    createPeer?: () => RTCPeerConnection;
}

export const REALTIME_URL = "https://api.openai.com/v1/realtime/calls";

const ICE_WAIT_MS = 3000;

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
                ],
            },
        });
    }

    /** Exposed for tests. */
    handle(data: any) {
        const { session } = this.opts;
        switch (data?.type) {
            case "conversation.item.input_audio_transcription.completed": {
                const heard = typeof data.transcript === "string";
                if (!heard) return;
                if (
                    !session.nameGated ||
                    isAddressed(
                        data.transcript,
                        session.triggers,
                        session.otherTriggers
                    )
                )
                    this.send({ type: "response.create" });
                return;
            }
            case "response.output_audio_transcript.done": {
                const text = captionText(data.transcript);
                if (text) this.opts.onCaption(text);
                return;
            }
            case "response.done": {
                const tokens = data.response?.usage?.total_tokens;
                if (Number.isInteger(tokens) && tokens > 0)
                    this.opts.onUsage(tokens);
                return;
            }
            case "response.function_call_arguments.done":
                this.callFunction(data);
                return;
            case "error":
                console.warn("[ai-voice] model error", data.error);
                return;
        }
    }

    private callFunction(data: any) {
        let args: any = {};
        try {
            args = JSON.parse(data.arguments || "{}");
        } catch {
            args = {};
        }
        let result: Record<string, unknown>;
        if (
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
