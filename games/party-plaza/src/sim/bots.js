// Local stand-ins for other visitors (`?bots=N`): each is a whole client
// (./client.js) with a simple mind, joined to the visitor's own client
// through an in-memory relay that behaves like the room: poses ten times a
// second, packets after a short delay, the same packet limits. Nothing here
// is used in a real visit; it is how 200 players are tried on one machine.

import { createClient, STATE, stageAt } from "./client.js";
import { BOOTHS, ARENA_RADIUS, PLAZA, arenaToWorld } from "../layout.js";
import { createRandom } from "../rng.js";

const POSE_EVERY = 0.1;
const DELAY = 0.12;

export function createBots({
    count,
    games,
    groundAt,
    colliders,
    bounds,
    seed = "bots",
}) {
    const rng = createRandom(seed);
    const bots = [];
    for (let i = 0; i < count; i++) {
        const r = rng.range(6, PLAZA.radius - 6);
        const a = rng.range(0, Math.PI * 2);
        const spawn = {
            x: PLAZA.x + Math.sin(a) * r,
            z: PLAZA.z + Math.cos(a) * r,
            h: rng.range(0, 6.28),
        };
        const id = `bot-${String(i).padStart(3, "0")}-${rng.int(100, 999)}`;
        const client = createClient({
            id,
            games,
            groundAt,
            colliders,
            bounds,
            spawn,
        });
        bots.push({
            id,
            name:
                NAMES[i % NAMES.length] +
                (i >= NAMES.length
                    ? ` ${Math.floor(i / NAMES.length) + 1}`
                    : ""),
            client,
            mind: {
                goal: null,
                wait: rng.range(0, 6),
                jumpAt: 0,
                rng: rng.fork(id),
            },
            pose: client.pose(),
        });
    }
    const queue = [];
    let poseClock = 0;
    let clock = 0;

    function think(bot, dt) {
        const { client, mind } = bot;
        const body = client.body;
        const r = mind.rng;
        const b = client.playingBooth();
        const input = {
            moveX: 0,
            moveZ: 0,
            run: false,
            jump: false,
            jumpPressed: false,
            action: false,
            actionPressed: false,
        };
        if (b >= 0) {
            const d = client.directors[b];
            const game = games[b];
            if (d.phase === "play") {
                // Play: wander on the stage, hop often, mash the action.
                if (!mind.goal || r.chance(dt * 0.8)) {
                    const p = arenaToWorld(
                        b,
                        r.range(-3.5, 3.5),
                        r.range(-3.5, 3.5)
                    );
                    mind.goal = p;
                }
                if (game.controls.action && r.chance(dt * 7))
                    input.actionPressed = input.action = true;
                if (r.chance(dt * 1.6)) input.jumpPressed = input.jump = true;
            }
        } else {
            mind.wait -= dt;
            if (!mind.goal && mind.wait <= 0) {
                // Head for a booth that is open or gathering, sometimes just stroll.
                const open = BOOTHS.filter((bb) =>
                    ["idle", "gather"].includes(
                        client.directors[bb.index].phase
                    )
                );
                if (open.length && r.chance(0.7)) {
                    const bb = r.pick(open);
                    mind.goal = arenaToWorld(
                        bb.index,
                        r.range(-2.5, 2.5),
                        r.range(-2.5, 2.5)
                    );
                } else {
                    const ang = r.range(0, Math.PI * 2);
                    const rad = r.range(4, PLAZA.radius - 8);
                    mind.goal = {
                        x: PLAZA.x + Math.sin(ang) * rad,
                        z: PLAZA.z + Math.cos(ang) * rad,
                    };
                }
            }
            // After a round, sometimes leave the stage for another booth.
            const on = stageAt(body.x, body.z);
            if (
                on >= 0 &&
                client.directors[on].phase === "results" &&
                r.chance(dt * 0.25)
            ) {
                mind.goal = null;
                mind.wait = 0;
            }
        }
        if (mind.goal) {
            const dx = mind.goal.x - body.x;
            const dz = mind.goal.z - body.z;
            const d = Math.hypot(dx, dz);
            if (d < 0.6) {
                mind.goal = null;
                mind.wait = r.range(2, 10);
            } else {
                input.moveX = dx / d;
                input.moveZ = dz / d;
                input.run = d > 12;
            }
        }
        return input;
    }

    return {
        bots,
        /**
         * Once a frame. `self` is the visitor's client (it hears the bots and
         * they hear it); `selfPacket` is what it sent this frame, if anything.
         * Returns the peers to show, as the page would send them.
         */
        update(dt, self, selfPacket) {
            clock += dt;
            poseClock += dt;
            const posesDue = poseClock >= POSE_EVERY;
            if (posesDue) poseClock = 0;
            if (selfPacket)
                queue.push({
                    at: clock + DELAY,
                    from: self.id,
                    data: selfPacket,
                });
            for (const bot of bots) {
                bot.pose = bot.client.update(dt, think(bot, dt));
                const packet = bot.client.packet();
                if (packet)
                    queue.push({
                        at: clock + DELAY,
                        from: bot.id,
                        data: packet,
                    });
            }
            // Deliver packets that are due.
            for (let i = queue.length - 1; i >= 0; i--) {
                const m = queue[i];
                if (m.at > clock) continue;
                queue.splice(i, 1);
                if (m.from !== self.id) self.hear(m.from, m.data);
                for (const bot of bots)
                    if (bot.id !== m.from) bot.client.hear(m.from, m.data);
            }
            if (posesDue) {
                const selfPose = self.pose();
                for (const bot of bots) {
                    bot.client.seePeer(self.id, selfPose);
                    for (const other of bots)
                        if (other !== bot)
                            bot.client.seePeer(other.id, other.pose);
                }
            }
            return bots.map((b) => ({ id: b.id, name: b.name, ...b.pose }));
        },
    };
}

const NAMES = [
    "Pip",
    "Mochi",
    "Tango",
    "Juniper",
    "Bix",
    "Lumi",
    "Waffle",
    "Kiko",
    "Nova",
    "Pebble",
    "Sprout",
    "Zuzu",
    "Marlo",
    "Fig",
    "Dot",
    "Rumi",
    "Taffy",
    "Ollie",
    "Bean",
    "Suki",
];

export { STATE };
