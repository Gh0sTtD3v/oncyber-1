import { Failure, Result, Success } from "@utils/js";
// import VoiceChatApi from "@api/voiceChat/_api";
import type { Room } from "colyseus.js";
import { VoiceChatState, VoiceChatProvider } from "./VoiceChatProvider";
import { AgoraChannel } from "./AgoraChannel";
import { ColyseusSignaling } from "./ColyseusSignaling";
import { WebRTCClient } from "./WebRTCClient";
import { isPhone, type VoicePlan } from "./voicePlan";
import { Role, Events, ChannelType, TypedEmitter } from "./types";
import { MicMix } from "./micMix";

type VoiceJoinOptions = {
    channelId: string;
    uid: string;
    spaceSlug: string;
    tokens: Record<ChannelType, string>;
    isPublisher: boolean;
    room: Room;
};

export class AgoraVoiceChatProvider extends TypedEmitter {
    //

    public readonly Events = Events;

    public state: VoiceChatState = VoiceChatState.Disconnected;

    public role: Role = "audience";
    private generation = 0;
    private micRequest = 0;
    private shareRequest = 0;
    private roleRequest = 0;
    private session: VoiceJoinOptions | null = null;
    /** The mic with AI voices mixed in, while there are any (see micMix). */
    private micMix: MicMix | null = null;
    private mixRequest = 0;
    private transport: ColyseusSignaling | null = null;
    /** The room's voice plan (who connects to whom); null in a room without one. */
    public plan: VoicePlan | null = null;
    private joining: Promise<unknown> | null = null;

    private _channels: [AgoraChannel, AgoraChannel] = [
        new AgoraChannel(this, {
            type: "mic",
            isPrimary: true,
            enableVolumeStats: true,
        }),
        new AgoraChannel(this, {
            type: "stream",
            isPrimary: false,
            enableVolumeStats: false,
        }),
    ];

    public channels = {
        mic: this._channels[0],
        stream: this._channels[1],
    };

    async setRole(role: Role) {
        //
        const generation = this.generation;
        const request = ++this.roleRequest;
        await Promise.all(
            this._channels.map((ch) => {
                return ch.setRole(role);
            })
        );

        if (generation === this.generation && request === this.roleRequest) {
            this.role = role;
        }
    }

    async getToken(
        uid: string,
        spaceSlug: string,
        isPublisher = false,
        abortController: AbortController | null
    ): Promise<Record<ChannelType, string>> {
        //
        /*
        const channelNames = this._channels.map((chan) => {
            return chan.roomId;
        }) as [string, string];

        const tokens = await VoiceChatApi.opts({
            encode: true,
            checksum: true,
            signal: abortController?.signal,
        }).authenticate({
            uid,
            channels: channelNames,
            space: spaceSlug,
            host: isPublisher,
        });

        const result = {};

        this._channels.forEach((ch, index) => {
            //
            result[ch.config.type] = tokens[index];
        });

        return result as any;
        */
        return {
            mic: "",
            stream: "",
        };
    }

    get micStreams() {
        return this._channels[0].streams;
    }

    get loopbackStreams() {
        return this._channels[1].streams;
    }

    get localMicStream() {
        return this._channels[0].localStream;
    }

    /**
     * This visitor's own mic track, never the mix with the AI avatars'
     * voices: what those avatars hear.
     */
    get rawMicTrack(): MediaStreamTrack | null {
        if (this.mixIsLive()) return this.micMix.micTrack;
        return this._channels[0].localStream?.getAudioTracks()[0] ?? null;
    }

    get localLoopbackStream() {
        return this._channels[1].localStream;
    }

    async join(
        opts: VoiceJoinOptions,
        abortController: AbortController | null
    ) {
        if (!opts.room) {
            throw new Error("voice requires an active multiplayer room");
        }
        if (abortController?.signal.aborted) {
            throw new Error("voice join aborted");
        }
        if (
            this.state !== VoiceChatState.Disconnected &&
            this.session?.room === opts.room &&
            this.session.uid === opts.uid &&
            this.session.channelId === opts.channelId
        ) {
            return this.joining ?? true;
        }
        // Preserve facade listeners registered for the incoming room. Channel
        // teardown itself completes synchronously, before the new init starts.
        const cleanup = this.resetSession();
        this.session = opts;
        this.state = VoiceChatState.Connecting;
        this.joining = this.joinSession(
            opts,
            abortController,
            this.generation,
            cleanup
        );
        return this.joining;
    }

    private async joinSession(
        opts: VoiceJoinOptions,
        abortController: AbortController | null,
        generation: number,
        cleanup: Promise<unknown>
    ) {
        let { channelId, uid, spaceSlug, tokens, isPublisher, room } = opts;
        const checkpoint = () => {
            if (
                generation !== this.generation ||
                abortController?.signal.aborted
            ) {
                throw new Error("voice join aborted");
            }
        };
        const abort = () => {
            if (generation === this.generation) void this.leave();
        };
        abortController?.signal.addEventListener("abort", abort, {
            once: true,
        });
        try {
            await cleanup;
            checkpoint();
            this._channels.forEach((ch) => {
                //
                ch.setBaseRoomId(channelId);
            });

            if (tokens == null) {
                //
                tokens = await this.getToken(
                    uid,
                    spaceSlug,
                    isPublisher,
                    abortController
                );
            }
            checkpoint();

            // One transport for both channels (they share the WebRTCClient
            // singleton); started once on the first channel's init.
            // Galleries keep the old voice for now: most visitors' pages
            // don't report their microphone yet, so a plan would fill each
            // listener's few places with silent neighbours and drop the
            // speaker (26pov, 2026-12-19). Games and worlds use the plan.
            const transport = new ColyseusSignaling(room, { plan: false });
            this.transport = transport;
            transport.onPlan((plan) => {
                if (this.transport !== transport) return;
                // Warm peers keep a silent sender: walking closer is a track swap.
                WebRTCClient.instance.prewarmMic = true;
                this.plan = plan;
                plan.peers.forEach((peer) =>
                    this.setMicGated(peer.id, !peer.send)
                );
                this.emit(Events.VOICE_PLAN, plan);
            });
            transport.setFlags({
                mic:
                    !!this._channels[0].hasStream &&
                    !!this._channels[0].enabled,
                phone: isPhone(),
            });

            // Join an RTC channel.
            await Promise.all(
                this._channels.map((ch) => {
                    return ch.join(uid, tokens[ch.config.type], transport);
                })
            );
            checkpoint();
            await this.setRole(isPublisher ? "host" : "audience");
            checkpoint();

            this.state = VoiceChatState.Connected;
        } catch (error) {
            // A stale failure must not disconnect a subsequent room.
            if (generation === this.generation) await this.resetSession();
            throw error;
        } finally {
            abortController?.signal.removeEventListener("abort", abort);
            if (generation === this.generation) this.joining = null;
        }
    }

    private resetSession() {
        this.generation++;
        this.micRequest++;
        this.shareRequest++;
        this.roleRequest++;
        this.session = null;
        this.joining = null;
        this.transport = null;
        if (this.plan) {
            this.plan = null;
            this.emit(Events.VOICE_PLAN, null);
        }
        this.state = VoiceChatState.Disconnected;
        this.role = "audience";
        this.disposeMicMix();
        return Promise.all(this._channels.map((ch) => ch.leave()));
    }

    leave() {
        this.removeAllListeners();
        return this.resetSession();
    }

    isVoiceEnabled() {
        //
        return this.role === "host";
    }

    setMicGated(uid: string, gated: boolean) {
        //
        this.channels.mic.setMicGated(uid, gated);
    }

    async enableVoice(tokens: Record<ChannelType, string>): Promise<void> {
        //
        if (this.state !== VoiceChatState.Connected) return;
        const generation = this.generation;
        const request = ++this.roleRequest;

        await Promise.all(
            this._channels.map((ch) => {
                return ch.refreshToken(tokens[ch.config.type]);
            })
        );
        if (
            generation !== this.generation ||
            request !== this.roleRequest ||
            this.state !== VoiceChatState.Connected
        )
            return;
        await this.setRole("host");
    }

    async disableVoice(): Promise<void> {
        //
        this.micRequest++;
        this.shareRequest++;
        const generation = this.generation;
        const request = ++this.roleRequest;
        if (this.state !== VoiceChatState.Connected) return;
        this.disposeMicMix();
        await Promise.all(this._channels.map((ch) => ch.unpublish()));
        if (
            generation !== this.generation ||
            request !== this.roleRequest ||
            this.state !== VoiceChatState.Connected
        )
            return;
        await this.setRole("audience");
    }

    async getMicrophones(skipPermissionCheck?: boolean) {
        // return AgoraRTC.getMicrophones(skipPermissionCheck);
        return [];
    }

    async getPlaybackDevices(skipPermissionCheck?: boolean) {
        // return AgoraRTC.getPlaybackDevices(skipPermissionCheck);
        return [];
    }

    private async enableLoopback(audioOnly: boolean): Promise<boolean> {
        //

        const channel = this._channels[1];

        // Create a local audio track from the audio sampled by a microphone.
        if (channel.hasStream) return true;
        const generation = this.generation;
        const request = ++this.shareRequest;
        const current = () =>
            generation === this.generation &&
            request === this.shareRequest &&
            this.state === VoiceChatState.Connected;

        let audioTrack: MediaStreamTrack;

        let videoTrack: MediaStreamTrack;

        // const result = await AgoraRTC.createScreenVideoTrack(
        //     {},
        //     audioOnly ? "enable" : "auto"
        // ).catch((err) => {
        //     console.error(err);
        //     throw new Error("No Audio was shared");
        // });

        let opts: any = {
            video: true,
            audio: true,
        };

        if ((window as any).CaptureController) {
            opts.controller = new (window as any).CaptureController();
        }

        const stream = await navigator.mediaDevices.getDisplayMedia(opts);
        if (!current()) {
            stream.getTracks().forEach((track) => track.stop());
            return false;
        }

        const _videoTrack = stream.getVideoTracks()?.[0];

        const _audioTrack = stream.getAudioTracks()?.[0];

        const settings = _videoTrack?.getSettings() ?? {};

        const displaySurface = (settings as any).displaySurface;

        if (displaySurface == "browser" || displaySurface == "window") {
            try {
                opts.controller?.setFocusBehavior("no-focus-change");
            } catch {
                // Focus policy is optional; capture still owns these tracks.
            }
        }

        if (audioOnly && _audioTrack == null) {
            //
            stream.getTracks().forEach((track) => {
                track.stop();
            });

            if (displaySurface === "window") {
                throw new Error(
                    "No Audio was shared. Either select 'Entire screen' or a browser tab in order to share audio"
                );
            }

            const shareAudioPrompt =
                displaySurface === "browser"
                    ? "Share tab audio"
                    : displaySurface === "monitor"
                    ? "Share system audio"
                    : "Share audio";

            throw new Error(
                `No Audio was shared. Make sure to check '${shareAudioPrompt}' on the sharing screen`
            );
        }

        if (!audioOnly) {
            videoTrack = _videoTrack;
        }

        if (_audioTrack) {
            audioTrack = _audioTrack;
        }

        const shareStream = new MediaStream();

        if (audioTrack) {
            shareStream.addTrack(audioTrack);
        }

        if (videoTrack) {
            shareStream.addTrack(videoTrack);
        }

        const ended = async () => {
            if (!current() || channel.localStream !== shareStream) return;
            await this.disableLoopback();
            if (
                generation === this.generation &&
                this.shareRequest === request + 1
            )
                this.emit(Events.SHARING_STOPPED);
        };
        _videoTrack?.addEventListener("ended", ended);
        // The plan connects a sharer to everyone in reach.
        this.transport?.setFlags({ sharing: true });
        await channel.publish(shareStream, () => {
            _videoTrack?.removeEventListener("ended", ended);
            stream.getTracks().forEach((track) => track.stop());
        });
        return current() && channel.localStream === shareStream;
    }

    private async disableLoopback(): Promise<boolean> {
        //
        this.shareRequest++;
        this.transport?.setFlags({ sharing: false });
        return this._channels[1].unpublish();
    }

    private _micDeviceId: string | null = null;

    private async _createMicrophoneStream(opts: any = null) {
        //
        const deviceId = opts?.microphoneId ?? this._micDeviceId;

        const audioConstraints = {
            audio: {
                noiseSuppression: false,
                echoCancellation: true,
                autoGainControl: false,
                channelCount: 1,
                // plain value, not {exact}: a vanished device should fall
                // back to the default instead of throwing
                ...(deviceId ? { deviceId } : {}),
            },
        };

        const stream = await navigator.mediaDevices.getUserMedia(
            audioConstraints
        );

        stream.getTracks().forEach((track) => {
            track.enabled = true;
        });

        return stream;
    }

    async setMuted(b: boolean) {
        //
        const request = ++this.micRequest;
        const generation = this.generation;
        if (this.state !== VoiceChatState.Connected) return;

        const channel = this._channels[0];

        const enabled = !b;
        this.transport?.setFlags({ mic: enabled });
        // Mixing: the mic's own gain mutes it, the AI voices go on.
        if (this.mixIsLive()) {
            this.micMix.setMicEnabled(enabled);
            return;
        }
        //
        if (enabled && !channel.hasStream) {
            //

            const stream = await this._createMicrophoneStream();
            if (
                generation !== this.generation ||
                request !== this.micRequest ||
                this.state !== VoiceChatState.Connected
            ) {
                stream.getTracks().forEach((track) => track.stop());
                return;
            }
            await channel.publish(stream);
        } else {
            await channel.setEnabled(enabled);
        }
    }

    async setPlaybackDevice(deviceId: string) {
        // this.channels.mic.setPlaybackDevice(deviceId);
    }

    async setMicrophoneDevice(deviceId: string) {
        //
        // remember the choice even before connecting/publishing; it is
        // applied lazily by _createMicrophoneStream at first publish
        this._micDeviceId = deviceId;
        const request = ++this.micRequest;
        const generation = this.generation;

        if (this.state !== VoiceChatState.Connected) return;

        const channel = this._channels[0];

        if (!channel.hasStream) return;

        if (this.mixIsLive()) {
            const mix = this.micMix;
            const stream = await this._createMicrophoneStream({
                microphoneId: deviceId,
            });
            if (mix !== this.micMix || generation !== this.generation) {
                stream.getTracks().forEach((track) => track.stop());
                return;
            }
            mix.setMic(stream);
            return;
        }

        const previousStream = channel.localStream;
        const enabled = channel.enabled;

        const stream = await this._createMicrophoneStream({
            microphoneId: deviceId,
        });
        if (
            generation !== this.generation ||
            request !== this.micRequest ||
            this.state !== VoiceChatState.Connected ||
            channel.localStream !== previousStream
        ) {
            stream.getTracks().forEach((track) => track.stop());
            return;
        }
        const newTrack = stream.getAudioTracks()[0];

        stream.getTracks().forEach((track) => {
            if (track !== newTrack) track.stop();
        });
        if (!newTrack) return;

        newTrack.enabled = enabled !== false;

        // replaceTrack keeps the published MediaStream identity: no
        // renegotiation with any peer
        try {
            await channel.replaceTrack(newTrack);
        } catch (error) {
            newTrack.stop();
            throw error;
        }
    }

    isMuted() {
        if (this.mixIsLive()) return !this.micMix.micEnabled;
        return !this._channels[0].enabled;
    }

    /** True while the published mic is the mix. */
    private mixIsLive(): boolean {
        const track = this._channels[0].localStream?.getAudioTracks()[0];
        return !!this.micMix && !!track && track === this.micMix.track;
    }

    private disposeMicMix() {
        this.mixRequest++;
        this.micMix?.dispose();
        this.micMix = null;
    }

    /**
     * Audio the room hears through this visitor's mic besides their voice:
     * the AI avatars' voices, on the visitor whose browser runs them. Needs
     * a published mic; returns whether the audio is now in it. An empty list
     * puts the plain mic back. Muting still mutes only the visitor.
     */
    async setExtraMicAudio(streams: MediaStream[]): Promise<boolean> {
        const channel = this._channels[0];
        const request = ++this.mixRequest;
        const generation = this.generation;
        const current = () =>
            request === this.mixRequest &&
            generation === this.generation &&
            this.state === VoiceChatState.Connected;

        if (this.state !== VoiceChatState.Connected || !channel.hasStream) {
            // Nothing published (any more): drop a stale mix.
            if (this.micMix && !this.mixIsLive()) {
                this.micMix.dispose();
                this.micMix = null;
            }
            return false;
        }

        if (streams.length === 0) {
            if (!this.micMix) return true;
            if (!this.mixIsLive()) {
                this.disposeMicMix();
                return true;
            }
            const mix = this.micMix;
            const muted = this.isMuted();
            const stream = await this._createMicrophoneStream();
            const track = stream.getAudioTracks()[0];
            if (!current() || mix !== this.micMix || !track) {
                stream.getTracks().forEach((t) => t.stop());
                return false;
            }
            track.enabled = !muted;
            this.micMix = null;
            await channel.replaceTrack(track);
            mix.dispose();
            return true;
        }

        if (this.mixIsLive()) {
            this.micMix.setExtras(streams);
            return true;
        }

        // Start mixing (or again, after the mic was published anew). The
        // mic already published is reused, cloned (swapping the published
        // track stops it): opening the microphone a second time can make
        // the system switch a headset's mode or turn other sound down.
        const muted = this.isMuted();
        const published = channel.localStream?.getAudioTracks()[0];
        let mic: MediaStream;
        if (published?.readyState === "live") {
            const clone = published.clone();
            clone.enabled = true; // muting is the mix's gain
            mic = new MediaStream([clone]);
        } else {
            mic = await this._createMicrophoneStream();
        }
        if (!current() || !channel.hasStream) {
            mic.getTracks().forEach((t) => t.stop());
            return false;
        }
        this.micMix?.dispose();
        const mix = new MicMix(mic);
        mix.setMicEnabled(!muted);
        mix.setExtras(streams);
        this.micMix = mix;
        await channel.replaceTrack(mix.track);
        if (!this.mixIsLive()) {
            if (this.micMix === mix) this.micMix = null;
            mix.dispose();
            return false;
        }
        return true;
    }

    async setPlaying(b: boolean, audioOnly?: boolean) {
        //
        if (this.state !== VoiceChatState.Connected) return;

        if (b) {
            return this.enableLoopback(audioOnly);
        } else {
            return this.disableLoopback();
        }
    }

    isPlaying() {
        //
        return this._channels[1].hasStream;
    }

    async updateVoiceRange(
        spaceId: string,
        range: number,
        token: string
    ): Promise<Result<unknown>> {
        //
        return Success(null);
        // return VoiceChatApi.opts({ token }).setRange({
        //     spaceId,
        //     range,
        // });
    }
}
