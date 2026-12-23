import type { Client, Room } from "colyseus";
import { encodeView, MAX_AREAS, MAX_STAGE_SPEAKERS, planVoice, readArea, VOICE_RULES, voiceMemory, VoiceArea, VoicePerson, VoiceRules } from "../../../voice/plan";

/** How often the room re-plans voice. */
export const VOICE_PLAN_MS = 250;
/** A pair may still signal this long after its link closed (teardown, glare). */
const LINK_GRACE_MS = 5000;

interface Voice {
    /** Follows `voice-plan` (a browser from before the plan connects to everyone). */
    plan: boolean;
    ready: boolean;
    muted: boolean;
    phone: boolean;
    sharing: boolean;
    uploadKbps?: number;
    /** A logical area this visitor joined. */
    area: string | null;
}

type VoiceRoom = Room<any> & { clients: Client[] };

const pair = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * Runs the voice plan (src/voice/plan.ts) for one arena room: keeps what
 * each browser said about itself, the room's areas, sends every visitor who
 * to connect to and who hears them, and decides which pairs may signal.
 */
export class VoiceDirector {
    private voices = new Map<string, Voice>();
    private shapes = new Map<string, VoiceArea>();
    private logical = new Map<string, VoiceArea>();
    private stages = new Map<string, string[]>();
    private memory = voiceMemory();
    private sent = new Map<string, string>();
    private links = new Set<string>();
    private closed = new Map<string, number>();
    private last = 0;
    private rules: VoiceRules;

    constructor(private room: VoiceRoom, unitsPerMeter: number, private now: () => number = Date.now) {
        this.rules = { ...VOICE_RULES, unitsPerMeter };
    }

    private voice(sessionId: string) {
        let voice = this.voices.get(sessionId);
        if (!voice) {
            voice = { plan: false, ready: false, muted: false, phone: false, sharing: false, area: null };
            this.voices.set(sessionId, voice);
        }
        return voice;
    }

    /** `rtc-ready`: the browser's voice listens (or, `enabled: false`, stopped). */
    ready(client: Client, data: any) {
        const voice = this.voice(client.sessionId);
        voice.ready = data?.enabled !== false;
        if (data?.plan === 1) voice.plan = true;
        this.flags(client, data);
        this.sent.delete(client.sessionId);
    }

    /** `voice-flags`: microphone, phone, sharing, measured upload. */
    flags(client: Client, data: any) {
        if (!data || typeof data !== "object") return;
        const voice = this.voice(client.sessionId);
        if (typeof data.mic === "boolean") voice.muted = !data.mic;
        if (typeof data.phone === "boolean") voice.phone = data.phone;
        if (typeof data.sharing === "boolean") voice.sharing = data.sharing;
        if (typeof data.upload === "number" && Number.isFinite(data.upload) && data.upload > 0) voice.uploadKbps = Math.min(100000, data.upload);
    }

    /** `voice-areas`: the shapes a game or world marks. The same for everyone, so the last list wins. */
    setAreas(data: any) {
        if (!Array.isArray(data)) return;
        const next = new Map<string, VoiceArea>();
        for (const value of data.slice(0, MAX_AREAS)) {
            const area = readArea(value);
            // A shape may not be private: one visitor could silence a whole room.
            if (area?.shape && area.mode !== "private" && !next.has(area.id)) next.set(area.id, area);
        }
        this.shapes = next;
    }

    /** `voice-area`: join a logical group (a crew, a table) or leave with null. */
    join(client: Client, data: any) {
        const voice = this.voice(client.sessionId);
        if (data == null || data.id == null) {
            voice.area = null;
            return;
        }
        const area = readArea({ id: data.id, mode: data.mode === "private" ? "private" : "group" });
        if (!area) return;
        if (!this.logical.has(area.id) && this.logical.size >= MAX_AREAS) return;
        if (!this.logical.has(area.id)) this.logical.set(area.id, area);
        voice.area = area.id;
    }

    /** `voice-stage`, moderators only: who speaks on a stage area. */
    stage(data: any) {
        if (typeof data?.id !== "string" || !Array.isArray(data.speakers)) return;
        const speakers = data.speakers.filter((id: unknown) => typeof id === "string").slice(0, MAX_STAGE_SPEAKERS);
        if (speakers.length) this.stages.set(data.id, speakers);
        else this.stages.delete(data.id);
    }

    leave(sessionId: string) {
        this.voices.delete(sessionId);
        this.sent.delete(sessionId);
        for (const key of this.links) if (key.split("|").includes(sessionId)) this.links.delete(key);
        for (const [key] of this.closed) if (key.split("|").includes(sessionId)) this.closed.delete(key);
        // A logical area nobody is in is forgotten.
        const used = new Set([...this.voices.values()].map((v) => v.area));
        for (const id of [...this.logical.keys()]) if (!used.has(id)) this.logical.delete(id);
    }

    /** May `from` send WebRTC signals to `to`? Browsers from before the plan may always. */
    allows(from: string, to: string) {
        const a = this.voices.get(from),
            b = this.voices.get(to);
        if (!a?.plan || !b?.plan) return true;
        const key = pair(from, to);
        if (this.links.has(key)) return true;
        const until = this.closed.get(key);
        return until !== undefined && until > this.now();
    }

    private areas(): VoiceArea[] {
        const members = new Map<string, string[]>();
        for (const [id, voice] of this.voices) if (voice.area) members.set(voice.area, [...(members.get(voice.area) || []), id]);
        const list: VoiceArea[] = [];
        for (const area of this.logical.values()) list.push({ ...area, members: members.get(area.id) || [] });
        for (const area of this.shapes.values()) list.push(area.mode === "stage" ? { ...area, speakers: this.stages.get(area.id) || [] } : area);
        return list.slice(0, MAX_AREAS);
    }

    /** Plans and sends what changed. Called on the room's clock. */
    tick() {
        const now = this.now();
        const dt = this.last ? Math.min(2, (now - this.last) / 1000) : 0;
        this.last = now;
        const people: VoicePerson[] = [];
        for (const [id, voice] of this.voices) {
            if (!voice.ready) continue;
            const player = this.room.state?.players?.get?.(id);
            if (!player) continue;
            const x = Number(player.positionX),
                z = Number(player.positionZ);
            if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
            people.push({ id, x, z, ready: true, muted: voice.muted, phone: voice.phone, sharing: voice.sharing, uploadKbps: voice.uploadKbps });
        }
        const views = planVoice(people, this.areas(), this.memory, now, dt, this.rules);

        const links = new Set<string>();
        for (const [id, view] of views) for (const peer of view.peers) links.add(pair(id, peer.id));
        for (const key of this.links) if (!links.has(key)) this.closed.set(key, now + LINK_GRACE_MS);
        for (const key of links) this.closed.delete(key);
        for (const [key, until] of this.closed) if (until <= now) this.closed.delete(key);
        this.links = links;

        for (const client of this.room.clients) {
            const voice = this.voices.get(client.sessionId);
            if (!voice?.plan) continue;
            const view = views.get(client.sessionId);
            const wire = view ? encodeView(view, this.rules.unitsPerMeter) : { r: 0, f: 0, u: this.rules.unitsPerMeter, a: null, p: [] };
            const text = JSON.stringify(wire);
            if (this.sent.get(client.sessionId) === text) continue;
            this.sent.set(client.sessionId, text);
            client.send("voice-plan", wire);
        }
    }
}
