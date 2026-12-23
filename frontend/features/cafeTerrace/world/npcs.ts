// The townsfolk: period figures (scripts/cafe-terrace/build-npcs.mjs) loaded
// as VRMs through the same pipeline as visitors, so they wear the same paint.
// Each one strolls a short beat along a street or across the square, pausing
// at either end. Where they are is a function of the wall clock alone, so
// every visitor sees the same people in the same places without any
// networking.
import * as THREE from "three/webgpu";
import { ANIM, createAvatar, type Avatar, type AvatarPaint } from "./avatar";
import type { Collider, Geo, Terrain } from "./terrain";
import { personaFor, TOWNSFOLK_PREFIX, type Persona } from "../townsfolk";

/** Someone one can walk up to and talk with. */
export type Townsperson = {
    id: string;
    persona: Persona;
    x: number;
    y: number;
    z: number;
    seated: boolean;
};

type Beat = {
    ax: number;
    az: number;
    bx: number;
    bz: number;
    length: number;
    speed: number;
    pause: number;
    offset: number;
    who: number;
};

/** Nobody strolls through the painting's own corner: it has its painted people. */
const KEEP_CLEAR = { x: 12.5, z: 12, radius: 22 };
const SHOW_WITHIN = 150;
const ANIMATE_WITHIN = 75;

function seeded(seed: number) {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
    };
}

/** Where a stroller on this beat is at `seconds`, and whether walking. */
export function strollAt(beat: Beat, seconds: number) {
    const leg = beat.length / beat.speed;
    const cycle = 2 * (leg + beat.pause);
    let t = (seconds + beat.offset) % cycle;
    if (t < 0) t += cycle;
    // Out, pause, back, pause.
    let along: number;
    let walking = true;
    let outward = true;
    if (t < leg) along = t / leg;
    else if (t < leg + beat.pause) {
        along = 1;
        walking = false;
    } else if (t < 2 * leg + beat.pause) {
        along = 1 - (t - leg - beat.pause) / leg;
        outward = false;
    } else {
        along = 0;
        walking = false;
        outward = false;
    }
    const dx = beat.bx - beat.ax;
    const dz = beat.bz - beat.az;
    return {
        x: beat.ax + dx * along,
        z: beat.az + dz * along,
        // Facing the way they walk; at a pause they have already turned round.
        heading: Math.atan2(
            outward === walking ? dx : -dx,
            outward === walking ? dz : -dz
        ),
        walking,
    };
}

export function planBeats(
    geo: Geo,
    terrain: Terrain,
    collider: Collider,
    count: number,
    cast: number
) {
    const random = seeded(1888);
    const beats: Beat[] = [];
    const clearOf = (x: number, z: number) =>
        Math.hypot(x - KEEP_CLEAR.x, z - KEEP_CLEAR.z) > KEEP_CLEAR.radius &&
        Math.hypot(x, z) < terrain.townRadius - 25 &&
        terrain.riverDistance(x, z) > terrain.riverHalfWidth + 12;
    const add = (ax: number, az: number, bx: number, bz: number) => {
        const length = Math.hypot(bx - ax, bz - az);
        beats.push({
            ax,
            az,
            bx,
            bz,
            length,
            speed: 1.05 + random() * 0.4,
            pause: 2.5 + random() * 5,
            offset: random() * 600,
            who: Math.floor(random() * cast),
        });
    };
    // Under the lamps: a beat along the street in front of each chosen lamp,
    // nearest the square first.
    const lamps = geo.lamps
        .map(([x, z, , nx, nz]) => {
            // Walk down the middle of a narrow street, and clear of the
            // café tables under the awnings in a wide one.
            const out = Math.min(2.7, collider.raycast(x, z, nx, nz, 8) * 0.5);
            return { x: x + nx * out, z: z + nz * out, ax: -nz, az: nx };
        })
        .sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
    for (const lamp of lamps) {
        if (beats.length >= count) break;
        if (!clearOf(lamp.x, lamp.z)) continue;
        if (
            beats.some(
                (beat) =>
                    Math.hypot(
                        (beat.ax + beat.bx) / 2 - lamp.x,
                        (beat.az + beat.bz) / 2 - lamp.z
                    ) < 17
            )
        )
            continue;
        // How far the street runs clear each way.
        const ahead = Math.min(
            13,
            collider.raycast(lamp.x, lamp.z, lamp.ax, lamp.az, 14) - 0.9
        );
        const behind = Math.min(
            13,
            collider.raycast(lamp.x, lamp.z, -lamp.ax, -lamp.az, 14) - 0.9
        );
        if (ahead + behind < 8) continue;
        const ax = lamp.x - lamp.ax * Math.max(0, behind);
        const az = lamp.z - lamp.az * Math.max(0, behind);
        const bx = lamp.x + lamp.ax * Math.max(0, ahead);
        const bz = lamp.z + lamp.az * Math.max(0, ahead);
        if (!clearOf(ax, az) || !clearOf(bx, bz)) continue;
        add(ax, az, bx, bz);
        // Now and then a couple: a second stroller half a pace to the side.
        if (random() < 0.3 && beats.length < count) {
            const last = beats[beats.length - 1];
            beats.push({
                ...last,
                ax: ax + lamp.az * 0.7,
                az: az - lamp.ax * 0.7,
                bx: bx + lamp.az * 0.7,
                bz: bz - lamp.ax * 0.7,
                who: Math.floor(random() * cast),
            });
        }
    }
    return beats;
}

export function createNpcs(options: {
    scene: THREE.Scene;
    camera: THREE.Camera;
    paint: AvatarPaint;
    geo: Geo;
    terrain: Terrain;
    collider: Collider;
    /** Folder holding index.json and the .vrm files. */
    baseUrl: string;
    count: number;
    fallbackUrl: string;
    /** People sitting at café tables, and people standing at their posts. */
    seated?: Array<{ x: number; y: number; z: number; heading: number }>;
    /** `who` picks a townsperson by name; otherwise the waiter. */
    standing?: Array<{
        x: number;
        y: number;
        z: number;
        heading: number;
        who?: string;
    }>;
}) {
    const { scene, camera, paint, terrain } = options;
    let disposed = false;
    type Npc = {
        beat: Beat;
        avatar: Avatar;
        heading: number;
        last: { x: number; z: number } | null;
    };
    const npcs: Npc[] = [];

    fetch(`${options.baseUrl}/index.json`)
        .then((response) => (response.ok ? response.json() : []))
        .then((cast: Array<{ name: string; height: number }>) => {
            if (disposed || !cast.length) return;
            const beats = planBeats(
                options.geo,
                terrain,
                options.collider,
                options.count,
                cast.length
            );
            beats.forEach((beat, i) => {
                const person = cast[beat.who];
                // Stagger the loads so arrival is not one long parse.
                setTimeout(() => {
                    if (disposed) return;
                    createAvatar(
                        `${options.baseUrl}/${person.name}.vrm`,
                        options.fallbackUrl,
                        paint,
                        person.height + 0.14
                    )
                        .then((avatar) => {
                            if (disposed) return avatar.dispose();
                            avatar.root.name = `Npc:${person.name}`;
                            scene.add(avatar.root);
                            npcs.push({ beat, avatar, heading: 0, last: null });
                        })
                        .catch(() => {});
                }, 400 + i * 120);
            });
        })
        .catch(() => {});

    // The café crowd. Seated figures hold one pose; the barmen idle.
    type Still = {
        avatar: Avatar;
        x: number;
        z: number;
        idle: boolean;
        /** Where they stand facing when nobody talks to them. */
        heading: number;
        who: Townsperson;
    };
    const still: Still[] = [];
    const CHAIR_SEAT = 0.47;
    fetch(`${options.baseUrl}/index.json`)
        .then((response) => (response.ok ? response.json() : []))
        .then((cast: Array<{ name: string; height: number }>) => {
            if (disposed || !cast.length) return;
            const random = seeded(4242);
            const waiter =
                cast.find((person) => person.name === "waiter") || cast[0];
            const guests = cast.filter((person) => person !== waiter);
            const place = (spot, person, sit: boolean, delay: number) =>
                setTimeout(() => {
                    if (disposed) return;
                    createAvatar(
                        `${options.baseUrl}/${person.name}.vrm`,
                        options.fallbackUrl,
                        paint,
                        person.height + 0.14
                    )
                        .then((avatar) => {
                            if (disposed) return avatar.dispose();
                            avatar.root.name = `Npc:${person.name}`;
                            avatar.root.rotation.y = spot.heading;
                            let y = spot.y;
                            if (sit) y += CHAIR_SEAT + 0.09 - avatar.sit();
                            // Sit a little back from the table's edge.
                            const back = sit ? 0.06 : 0;
                            avatar.root.position.set(
                                spot.x - Math.sin(spot.heading) * back,
                                y,
                                spot.z - Math.cos(spot.heading) * back
                            );
                            scene.add(avatar.root);
                            still.push({
                                avatar,
                                x: spot.x,
                                z: spot.z,
                                idle: !sit,
                                heading: spot.heading,
                                who: {
                                    id: `${TOWNSFOLK_PREFIX}${person.name}-${still.length}`,
                                    persona: personaFor(person.name),
                                    x: avatar.root.position.x,
                                    y:
                                        avatar.root.position.y +
                                        (sit ? 1.2 : 1.55),
                                    z: avatar.root.position.z,
                                    seated: sit,
                                },
                            });
                        })
                        .catch(() => {});
                }, delay);
            (options.seated || []).forEach((spot, i) =>
                place(
                    spot,
                    guests[Math.floor(random() * guests.length)],
                    true,
                    900 + i * 90
                )
            );
            (options.standing || []).forEach((spot, i) =>
                place(
                    spot,
                    cast.find((person) => person.name === spot.who) || waiter,
                    false,
                    300 + i * 150
                )
            );
        })
        .catch(() => {});

    const speaking = new Map<string, object>();
    let frame = 0;
    function update(dt: number) {
        for (const person of still) {
            const distance = Math.hypot(
                camera.position.x - person.x,
                camera.position.z - person.z
            );
            person.avatar.root.visible = distance < 70;
            const talk = person.avatar.conversation;
            // Standing people turn to whoever talks with them, and back.
            if (person.idle) {
                const goal = talk?.look
                    ? Math.atan2(talk.look.x - person.x, talk.look.z - person.z)
                    : person.heading;
                const root = person.avatar.root;
                const turn = Math.atan2(
                    Math.sin(goal - root.rotation.y),
                    Math.cos(goal - root.rotation.y)
                );
                root.rotation.y += turn * Math.min(1, dt * 4);
            }
            if ((person.idle && distance < 30) || person.avatar.conversing)
                person.avatar.update(dt, { anim: ANIM.idle, speed: 0 });
        }
        frame++;
        const seconds = Date.now() / 1000;
        for (let i = 0; i < npcs.length; i++) {
            const npc = npcs[i];
            const at = strollAt(npc.beat, seconds);
            const distance = Math.hypot(
                camera.position.x - at.x,
                camera.position.z - at.z
            );
            const root = npc.avatar.root;
            root.visible = distance < SHOW_WITHIN;
            if (!root.visible) continue;
            // Turn round smoothly at the ends of the beat.
            const turn = Math.atan2(
                Math.sin(at.heading - npc.heading),
                Math.cos(at.heading - npc.heading)
            );
            npc.heading += turn * Math.min(1, dt * 5);
            root.position.set(at.x, terrain.height(at.x, at.z), at.z);
            root.rotation.y = npc.heading;
            // Far figures move their limbs every third frame.
            const near = distance < ANIMATE_WITHIN;
            if (near || (frame + i) % 3 === 0)
                npc.avatar.update(near ? dt : dt * 3, {
                    anim: at.walking ? ANIM.walk : ANIM.idle,
                    speed: at.walking ? npc.beat.speed : 0,
                });
        }
    }

    const byId = (id: string) => still.find((person) => person.who.id === id);

    return {
        update,
        /** Townsfolk within `reach` of (x, z), nearest first. */
        near(x: number, z: number, reach: number): Townsperson[] {
            return still
                .map((person) => ({
                    person,
                    distance: Math.hypot(person.x - x, person.z - z),
                }))
                .filter(({ distance }) => distance <= reach)
                .sort((a, b) => a.distance - b.distance)
                .map(({ person }) => person.who);
        },
        /** Turn to (or away from, with null) someone they talk with. */
        attend(id: string, look: THREE.Vector3 | null) {
            const talk = byId(id)?.avatar.conversation;
            if (talk) talk.look = look;
        },
        /** Say a line for this many seconds. */
        speak(id: string, seconds: number) {
            const talk = byId(id)?.avatar.conversation;
            if (!talk) return;
            talk.speaking = true;
            const token = {};
            speaking.set(id, token);
            setTimeout(() => {
                if (speaking.get(id) !== token) return;
                talk.speaking = false;
                speaking.delete(id);
            }, seconds * 1000);
        },
        get count() {
            return npcs.length;
        },
        dispose() {
            disposed = true;
            npcs.forEach((npc) => npc.avatar.dispose());
            npcs.length = 0;
            still.forEach((person) => person.avatar.dispose());
            still.length = 0;
        },
    };
}
