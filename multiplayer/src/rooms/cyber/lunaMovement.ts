import { Client, ClientState, Protocol, SchemaSerializer } from "colyseus";
import { performance } from "perf_hooks";
import { hasFilter } from "@colyseus/schema";
import type { CyberState } from "./schema/CyberState";
import type { Player } from "./schema/CyberPlayerState";
import type { MatchTables } from "./match/tables";

// Matches the page's nearest-avatar budget. No new packets, handshake,
// roster or client version. The socket queue is local backpressure, not RTT.
const NEAR = 32;
const HIGH = 64 * 1024,
    LOW = 8 * 1024,
    BLOCKED = 256 * 1024;
type Pose = { actor: Player; bytes: number[] };
type Point = { id: string; x: number; y: number; z: number };
type Partners = (session: string) => ReturnType<MatchTables["tableOf"]>;

class View {
    pending = new Map<string, Pose>();
    near = new Set<string>();
    nextScan = 0;
    nearAt = -Infinity;
    farAt = -Infinity;
    slow = false;
    blocked = false;
    private drainedAt = Infinity;

    measure(client: Client, now: number) {
        const buffered = (client.ref as { bufferedAmount?: number })?.bufferedAmount;
        const bytes = Number.isFinite(buffered) ? buffered : 0;
        this.blocked = bytes >= BLOCKED;
        if (bytes >= HIGH) this.slow = true;
        if (bytes > LOW) this.drainedAt = Infinity;
        else if (this.slow) {
            this.drainedAt = Math.min(this.drainedAt, now);
            if (now - this.drainedAt >= 1000) this.slow = false;
        }
    }

    scan(points: Point[], self: Player, session: string, now: number) {
        this.nextScan = now + 100;
        const x = self.positionX,
            y = self.positionY,
            z = self.positionZ;
        const order: { id: string; distance: number }[] = [];
        for (const p of points) {
            if (p.id === session) continue;
            const d = Math.sqrt((p.x - x) ** 2 + (p.y - y) ** 2 + (p.z - z) ** 2);
            order.push({ id: p.id, distance: d - (this.near.has(p.id) ? 0.5 : 0) });
        }
        order.sort((a, b) => a.distance - b.distance);
        this.near.clear();
        for (let i = 0; i < Math.min(NEAR, order.length); i++) this.near.add(order[i].id);
    }
}

/** Only for the public Luna room. Each selected pose is a complete absolute
 * Colyseus delta emitted by the installed Schema encoder, never a handcrafted
 * byte range. Client state, reference IDs and the join handshake stay standard. */
export class LunaMovement extends SchemaSerializer<CyberState> {
    private world: CyberState;
    private views = new WeakMap<Client, View>();
    private waiting = false;
    private filtered = false;

    constructor(private tableOf: Partners, private now = () => performance.now()) {
        super();
    }

    reset(world: CyberState) {
        super.reset(world);
        this.world = world;
        this.filtered = hasFilter(world.constructor as typeof CyberState);
        this.views = new WeakMap();
        this.waiting = false;
    }

    getFullState(client?: Client) {
        // A fresh snapshot supersedes any pending deltas, even if a transport
        // reuses its Client object across a reconnect.
        if (client) this.views.delete(client);
        return super.getFullState(client);
    }

    applyPatches(clients: Client[]) {
        // Never bypass native field visibility if a future schema adds filters.
        if (this.filtered) return super.applyPatches(clients);
        const now = this.now(),
            world = this.world;
        const crowded = world.players.size > NEAR + 1;
        let split = crowded || this.waiting;
        for (const client of clients) {
            if (client.state !== ClientState.JOINED) continue;
            let view = this.views.get(client);
            if (!view) this.views.set(client, (view = new View()));
            view.measure(client, now);
            if (view.slow) split = true;
        }
        // Preserve the native fast path for healthy small rooms.
        if (!split) return super.applyPatches(clients);

        const strides = new Map<string, Pose>();
        const synced = new Set<string>();
        world.players.forEach((actor, id) => {
            const kind = actor.takeStride();
            if (kind === "stride") strides.set(id, { actor, bytes: [] });
            if (kind === "sync") synced.add(id);
        });
        if (!strides.size && !this.waiting) return super.applyPatches(clients);
        // Roster, labels, moderator flags, actions and every other schema
        // change go first. Only root->map->player touches remain for strides.
        const common = world.encode();
        for (const pose of strides.values()) {
            pose.actor.markStride();
            pose.bytes = world.encode();
        }

        this.waiting = false;
        let sent = false;
        let points: Point[] | undefined;
        for (const client of clients) {
            if (client.state !== ClientState.JOINED) continue;
            const view = this.views.get(client)!;
            const session = client.sessionId;
            for (const id of synced) view.pending.delete(id);
            for (const [id, pose] of strides) view.pending.set(id, pose);
            const bytes = [Protocol.ROOM_STATE_PATCH, ...common];
            if (view.pending.size) {
                const nearDue = !view.blocked && (!view.slow || now - view.nearAt >= 100);
                const farDue = nearDue && now - view.farAt >= (view.slow ? 500 : 200);
                if (nearDue && crowded && !farDue && now >= view.nextScan) {
                    // Read proxied coordinates once per scan tick, not once per pair.
                    if (!points) {
                        points = [];
                        world.players.forEach((p, id) => {
                            if (p.animation >= 0) points!.push({ id, x: p.positionX, y: p.positionY, z: p.positionZ });
                        });
                    }
                    const self = world.players.get(session);
                    if (self) view.scan(points, self, session, now);
                }
                const partners = nearDue && crowded && !farDue ? this.tableOf(session)?.members : undefined;
                let nearSent = false,
                    farSent = false;
                for (const [id, pose] of view.pending) {
                    // Session ids can disappear or be reused before a flush.
                    if (world.players.get(id) !== pose.actor) {
                        view.pending.delete(id);
                        continue;
                    }
                    if (!nearDue) continue;
                    if (!farDue && crowded && id !== session && !view.near.has(id) && !partners?.some((member) => member.session === id)) continue;
                    bytes.push(...pose.bytes);
                    view.pending.delete(id);
                    nearSent = true;
                    if (farDue) farSent = true;
                }
                if (nearSent) view.nearAt = now;
                if (farSent) view.farAt = now;
                if (view.pending.size) this.waiting = true;
            }
            if (bytes.length > 1) {
                client.raw(bytes);
                sent = true;
            }
        }
        return sent;
    }
}
