// tokens-ok-file: paint for a 3D scene, not interface colours.
// The people in and around the van: procedural figures from the avatar
// kit, each with a face that talks (visemes), blinks and looks where its
// attention is, and hands that type, gesture and hold a mug through the
// kit's IK.
import * as THREE from "three/webgpu";
import { createAvatar } from "@oncyber/avatar-kit";
import { color, mix, smoothstep, vec3, vec4 } from "three/tsl";
import {
    FIGURE_URLS,
    STAGEHAND_STYLE,
    loadFigure,
    variedLook,
    wearClothes,
    wearHair,
} from "../../../frontend/features/procedural-avatar/figure";
import { inkGroup } from "@oncyber/kit-look/webgpu";
import { mat } from "./material.ts";
import { PAINT } from "./paint.ts";

const HEIGHT = 1.75;
const VISEMES = ["aa", "ih", "ou", "ee", "oh"] as const;

type Avatar = ReturnType<typeof createAvatar>;

export interface PersonSpec {
    name: string;
    seed: number;
    hair: string | null;
    outfit: string | null;
    /** The shirt's colour (the outfit's light cloth is tinted to it). */
    shirt?: number;
    at: THREE.Vector3;
    heading: number;
    /** A lobby emote to hold (SITTING), or null to stand. */
    pose: string | null;
    /** Seat height for a sitting body: its hips go here. */
    seat?: number;
    hat?: "headphones" | "beanie" | "cap" | null;
    /** What the hands do when not gesturing. */
    hands?: "typing" | "mug" | "table" | null;
    mug?: THREE.Object3D;
    /** Where the typing hands go and the eyes rest. */
    keys?: THREE.Vector3;
    screen?: THREE.Vector3;
    /** Leaning forward from the clip's pose, radians (a stool has no back). */
    lean?: number;
    /** How much this one talks, 0 to 1. */
    chatty: number;
    group: string;
}

export interface Person {
    spec: PersonSpec;
    avatar: Avatar;
    /** Where its eyes are, for others to look at. */
    head: THREE.Object3D;
    talking: number;
    ready: boolean;
    update(t: number, dt: number, world: PeopleWorld): void;
    /** Takes the figure out of the scene and frees it. */
    dispose(): void;
}

export interface PeopleWorld {
    people: Person[];
    camera: THREE.Camera;
    speaker: Map<string, Person | null>;
}

/** Talk as a stream of syllables: which mouth shape, how open, when. */
function speech(rand: () => number) {
    let next = 0;
    let shape = 0;
    let open = 0;
    let target = 0;
    const weights = new Float32Array(VISEMES.length);
    return {
        weights,
        step(t: number, dt: number, talking: boolean) {
            if (t >= next) {
                if (talking) {
                    // A syllable every 90 to 220 ms, now and then a pause.
                    const pause = rand() < 0.12;
                    next =
                        t +
                        (pause ? 0.25 + rand() * 0.3 : 0.09 + rand() * 0.13);
                    shape = Math.floor(rand() * VISEMES.length);
                    target = pause ? 0 : 0.45 + rand() * 0.55;
                } else {
                    next = t + 0.2;
                    target = 0;
                }
            }
            open += (target - open) * Math.min(1, dt * 22);
            for (let i = 0; i < weights.length; i++) {
                const want = i === shape ? open : 0;
                weights[i] += (want - weights[i]) * Math.min(1, dt * 18);
            }
            return open;
        },
    };
}

function mulberry(seed: number) {
    return () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function headwear(kind: PersonSpec["hat"], seed: number) {
    const g = new THREE.Group();
    if (kind === "headphones") {
        const band = new THREE.Mesh(
            new THREE.TorusGeometry(0.105, 0.014, 8, 24, Math.PI),
            mat(PAINT.black)
        );
        band.position.y = 0.02;
        g.add(band);
        for (const s of [-1, 1]) {
            const cup = new THREE.Mesh(
                new THREE.CylinderGeometry(0.05, 0.05, 0.045, 18),
                mat(PAINT.red)
            );
            cup.rotation.z = Math.PI / 2;
            cup.position.set(s * 0.1, 0.0, 0);
            g.add(cup);
        }
        g.position.set(0, 0.07, -0.005);
    } else if (kind === "beanie") {
        const hat = new THREE.Mesh(
            new THREE.SphereGeometry(
                0.1,
                20,
                12,
                0,
                Math.PI * 2,
                0,
                Math.PI / 2
            ),
            mat(seed % 2 ? PAINT.yellow : PAINT.teal, {
                pattern: "ribs",
                patternColor: seed % 2 ? 0xe0a81a : 0x22948a,
                scale: 60,
                space: "local",
            })
        );
        hat.scale.set(1.05, 1.15, 1.1);
        g.add(hat);
        const cuff = new THREE.Mesh(
            new THREE.CylinderGeometry(0.106, 0.106, 0.04, 20),
            mat(seed % 2 ? 0xe0a81a : 0x22948a)
        );
        cuff.position.y = 0.012;
        g.add(cuff);
        const bobble = new THREE.Mesh(
            new THREE.SphereGeometry(0.03, 10, 8),
            mat(PAINT.cream)
        );
        bobble.position.y = 0.125;
        g.add(bobble);
        g.position.set(0, 0.13, -0.02);
    } else if (kind === "cap") {
        const crown = new THREE.Mesh(
            new THREE.SphereGeometry(
                0.1,
                20,
                12,
                0,
                Math.PI * 2,
                0,
                Math.PI / 2
            ),
            mat(PAINT.red)
        );
        crown.scale.set(1.05, 0.9, 1.1);
        g.add(crown);
        const brim = new THREE.Mesh(
            new THREE.CylinderGeometry(
                0.09,
                0.09,
                0.012,
                20,
                1,
                false,
                -Math.PI / 2,
                Math.PI
            ),
            mat(PAINT.red)
        );
        brim.position.set(0, 0.0, 0.07);
        brim.scale.set(1, 1, 0.9);
        g.add(brim);
        g.position.set(0, 0.085, -0.01);
    }
    g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
    inkGroup(g);
    return g;
}

export function createPerson(
    scene: THREE.Scene,
    spec: PersonSpec,
    clips: any
): Person {
    const rand = mulberry(spec.seed * 977);
    const avatar = createAvatar({ height: HEIGHT, standIn: false });
    avatar.root.position.copy(spec.at);
    avatar.root.rotation.y = spec.heading;
    scene.add(avatar.root);
    avatar.addClips(clips);
    const head = new THREE.Object3D();
    scene.add(head);
    const look = new THREE.Object3D();
    scene.add(look);
    const lookGoal = new THREE.Vector3();
    const mouth = speech(rand);
    let expressions: any = null;
    let basicFace: any = null;
    let headBone: THREE.Object3D | null = null;
    let hips: THREE.Object3D | null = null;
    let settled = 0;
    let nextBlink = 1 + rand() * 3;
    let blinkAt = -1;
    let nextGlance = 0;
    let glanceOff = new THREE.Vector3();
    let nextGesture = 2 + rand() * 3;
    let gestureUntil = 0;
    let gestureSide: "left" | "right" = "right";
    let nextKey = 0;
    let keySide: "left" | "right" = "left";
    let sip = 6 + rand() * 6;
    const handGoal = { left: new THREE.Vector3(), right: new THREE.Vector3() };
    // Where each hand is now: it glides to its key over a few frames
    // instead of landing there in one.
    const handNow = { left: new THREE.Vector3(), right: new THREE.Vector3() };
    const liftNow = { left: 0, right: 0 };
    const v = new THREE.Vector3();
    const forward = new THREE.Vector3();
    const rightV = new THREE.Vector3();

    if (spec.lean)
        avatar.adjust = (bone) => {
            const turn = new THREE.Quaternion().setFromAxisAngle(
                // Forward is a turn about -x on these normalized bones.
                new THREE.Vector3(1, 0, 0),
                -spec.lean! / 2
            );
            for (const name of ["spine", "chest"]) {
                const b = bone(name);
                if (b) b.quaternion.premultiply(turn);
            }
        };
    const style = variedLook(STAGEHAND_STYLE, spec.seed);
    const person: Person = {
        spec,
        avatar,
        head,
        talking: 0,
        ready: false,
        dispose() {
            head.removeFromParent();
            look.removeFromParent();
            avatar.root.removeFromParent();
            avatar.dispose();
        },
        update(t, dt, world) {
            avatar.motion = spec.pose
                ? { emote: spec.pose }
                : { speed: 0, grounded: true, stopping: true };
            avatar.drive(dt);
            if (!avatar.vrm) return;
            headBone ??= (avatar.vrm as any).humanoid.getNormalizedBoneNode(
                "head"
            );
            hips ??= (avatar.vrm as any).humanoid.getNormalizedBoneNode("hips");
            headBone!.getWorldPosition(head.position);
            head.position.y += 0.07;
            // A sitting body settles onto its seat: the clip says where the
            // hips are; the root moves so they sit on the cushion.
            if (spec.seat != null) {
                settled += dt;
                hips!.getWorldPosition(v);
                const dy = spec.seat + 0.1 - v.y;
                const dx = spec.at.x - v.x,
                    dz = spec.at.z - v.z;
                avatar.root.position.x += dx * Math.min(1, dt * 6);
                avatar.root.position.z += dz * Math.min(1, dt * 6);
                avatar.root.position.y += dy * Math.min(1, dt * 6);
            }
            person.ready = true;

            // ---- talk
            const speaker = world.speaker.get(spec.group);
            const talking = speaker === person;
            const open = mouth.step(t, dt, talking);
            person.talking = open;
            if (expressions) {
                VISEMES.forEach((name, i) =>
                    expressions.setValue(name, mouth.weights[i])
                );
            } else if (basicFace) basicFace.talk.value = open;

            // ---- blink
            if (t > nextBlink) {
                blinkAt = t;
                nextBlink = t + 1.8 + rand() * 4 + (rand() < 0.15 ? -1.6 : 0);
            }
            const since = t - blinkAt;
            const blink =
                since < 0
                    ? 0
                    : since < 0.06
                    ? since / 0.06
                    : since < 0.1
                    ? 1
                    : since < 0.22
                    ? 1 - (since - 0.1) / 0.12
                    : 0;
            if (expressions) expressions.setValue("blink", blink);
            else if (basicFace) basicFace.blink.value = blink;

            // ---- where the eyes go
            forward.set(
                Math.sin(avatar.root.rotation.y),
                0,
                Math.cos(avatar.root.rotation.y)
            );
            rightV.set(forward.z, 0, -forward.x);
            const cam = world.camera.position;
            const camNear = cam.distanceTo(head.position) < 3.2;
            if (t > nextGlance) {
                nextGlance = t + 0.4 + rand() * 1.6;
                glanceOff.set(
                    (rand() - 0.5) * 0.25,
                    (rand() - 0.5) * 0.12,
                    (rand() - 0.5) * 0.25
                );
            }
            if (
                spec.hands === "typing" &&
                !talking &&
                (!speaker || rand() < 0.998)
            ) {
                lookGoal
                    .copy(spec.screen!)
                    .add(v.copy(glanceOff).multiplyScalar(0.4));
                if (speaker && speaker !== person && t % 7 < 1.4)
                    lookGoal.copy(speaker.head.position);
            } else if (camNear && t % 9 < 2.2) {
                lookGoal.copy(cam);
            } else if (speaker && speaker !== person) {
                lookGoal.copy(speaker.head.position).add(glanceOff);
            } else {
                // The speaker looks round at the others, or ahead.
                const others = world.people.filter(
                    (p) =>
                        p.spec.group === spec.group && p !== person && p.ready
                );
                const pick =
                    others[
                        Math.floor(t / 2.3 + spec.seed) %
                            Math.max(1, others.length)
                    ];
                if (pick) lookGoal.copy(pick.head.position);
                else lookGoal.copy(head.position).addScaledVector(forward, 2);
                lookGoal.add(glanceOff);
            }
            // Eyes jump; the head follows the target object smoothly.
            look.position.lerp(lookGoal, Math.min(1, dt * 9));
            avatar.lookAt(look, { weight: 0.85 });

            // ---- hands
            if (spec.hands === "typing") {
                if (t > nextKey && !talking) {
                    nextKey = t + 0.08 + rand() * 0.14;
                    keySide = rand() < 0.5 ? "left" : "right";
                    const k = spec.keys!;
                    const across = keySide === "left" ? -0.09 : 0.09;
                    // The keyboard runs along z in front of the typist,
                    // who faces -x.
                    v.copy(k).addScaledVector(
                        rightV,
                        across + (rand() - 0.5) * 0.1
                    );
                    v.x += (rand() - 0.5) * 0.05;
                    v.y += 0.04;
                    handGoal[keySide].copy(v);
                }
                for (const s of ["left", "right"] as const) {
                    if (handGoal[s].lengthSq() === 0) continue;
                    const now = handNow[s];
                    if (now.lengthSq() === 0) now.copy(handGoal[s]);
                    else now.lerp(handGoal[s], Math.min(1, dt * 18));
                    liftNow[s] +=
                        ((s === keySide && t < nextKey - 0.04 ? 0.025 : 0) -
                            liftNow[s]) *
                        Math.min(1, dt * 25);
                    const g = v.copy(now);
                    avatar.reach(s, g.clone().setY(g.y + liftNow[s] - 0.02), {
                        palm: "down",
                        ease: 0.07,
                    });
                }
                if (talking) {
                    // Turned to talk: one hand comes off the keys.
                    avatar.reach("right", null);
                }
            }
            if (spec.hands === "mug" && spec.mug) {
                sip -= dt;
                if (sip < 0) {
                    // Up to the mouth for a moment, then back down.
                    v.copy(head.position)
                        .addScaledVector(forward, 0.13)
                        .add(new THREE.Vector3(0, -0.12, 0));
                    avatar.reach("right", v.clone(), {
                        ease: 0.4,
                        weight: 0.95,
                    });
                    if (sip < -1.6) {
                        sip = 5 + rand() * 7;
                        avatar.reach("right", null);
                    }
                }
            }
            if (spec.hands === "table") {
                // Forearms resting on the table edge, a little apart.
                for (const s of ["left", "right"] as const) {
                    const side = s === "left" ? 1 : -1;
                    v.copy(avatar.root.position)
                        .addScaledVector(forward, 0.38)
                        .addScaledVector(rightV, side * 0.18);
                    v.y = spec.keys!.y + 0.03;
                    if (!(talking && s === gestureSide && t < gestureUntil))
                        avatar.reach(s, v.clone(), {
                            palm: "down",
                            weight: 0.9,
                            ease: 0.6,
                        });
                }
            }
            // A speaker's gesture: a hand comes up and opens toward whoever
            // they are talking to.
            if (talking && t > nextGesture && spec.hands !== "typing") {
                gestureSide =
                    spec.hands === "mug"
                        ? "left"
                        : rand() < 0.6
                        ? "right"
                        : "left";
                gestureUntil = t + 0.8 + rand() * 1.2;
                nextGesture = gestureUntil + 0.6 + rand() * 2.5;
            }
            if (talking && t < gestureUntil && spec.hands !== "typing") {
                const side = gestureSide === "left" ? 1 : -1;
                const wave = Math.sin((t - gestureUntil) * 6) * 0.04;
                v.copy(head.position)
                    .addScaledVector(forward, 0.38)
                    .addScaledVector(rightV, side * 0.22)
                    .add(new THREE.Vector3(0, -0.38 + wave, 0));
                avatar.reach(gestureSide, v.clone(), {
                    palm: "up",
                    weight: 0.8,
                    ease: 0.3,
                });
            } else if (
                t >= gestureUntil &&
                gestureUntil > 0 &&
                spec.hands !== "table"
            ) {
                if (!(spec.hands === "mug" && gestureSide === "right"))
                    avatar.reach(gestureSide, null);
                gestureUntil = 0;
            }
        },
    };

    loadFigure(FIGURE_URLS.male, style, { form: "full" })
        .then(async ({ vrm, figure }) => {
            await Promise.all([
                wearHair(figure, spec.hair, (style as any).brows.colour),
                wearClothes(figure, spec.outfit),
            ]).catch((error) => console.warn("clothes", error));
            vrm.scene.traverse((o: any) => {
                o.frustumCulled = false;
                if (o.isMesh) {
                    o.castShadow = true;
                    o.receiveShadow = true;
                }
            });
            if (spec.shirt != null) tintCloth(vrm.scene, spec.shirt);
            // The body and its face are one thing to the ink; clothes and
            // hair stay their own, so lines run where they meet the skin.
            const { body, face, ink } = figure.meshes;
            inkGroup(body, face, ink);
            avatar.attach(vrm as any);
            expressions = (vrm as any).expressionManager ?? null;
            basicFace = figure.face;
            if (spec.hat) {
                const bone = (vrm as any).humanoid.getNormalizedBoneNode(
                    "head"
                );
                const raw = (vrm as any).humanoid.getRawBoneNode("head");
                (raw ?? bone).add(headwear(spec.hat, spec.seed));
            }
            if (spec.hands === "mug" && spec.mug)
                avatar.hold("right", spec.mug, {
                    grip: "handle",
                    radius: 0.012,
                });
        })
        .catch((error) => console.error("figure", error));
    return person;
}

/** Who speaks in each group, turn by turn. */
export function conversations(people: Person[], rand = mulberry(3)) {
    const speaker = new Map<string, Person | null>();
    const until = new Map<string, number>();
    return {
        speaker,
        update(t: number) {
            const groups = new Set(people.map((p) => p.spec.group));
            for (const g of groups) {
                if ((until.get(g) ?? 0) > t) continue;
                const members = people.filter(
                    (p) => p.spec.group === g && p.ready
                );
                const current = speaker.get(g);
                if (current && rand() < 0.35) {
                    // A gap between turns.
                    speaker.set(g, null);
                    until.set(g, t + 0.4 + rand() * 0.8);
                    continue;
                }
                const total = members.reduce(
                    (s, p) => s + (p === current ? 0 : p.spec.chatty),
                    0
                );
                let r = rand() * total;
                let pick: Person | null = null;
                for (const p of members) {
                    if (p === current) continue;
                    r -= p.spec.chatty;
                    if (r <= 0) {
                        pick = p;
                        break;
                    }
                }
                speaker.set(g, pick);
                until.set(g, t + 1.6 + rand() * 3.2);
            }
        },
    };
}

/** Tint an outfit's light cloth (the shirt), leaving dark cloth as it is. */
function tintCloth(root: THREE.Object3D, hex: number) {
    root.traverse((o: any) => {
        const m = o.material;
        if (!o.isMesh || !m || m.name !== "figure-cloth" || m.userData.tinted)
            return;
        m.userData.tinted = true;
        const c = m.colorNode;
        const lum = c.rgb.dot(vec3(0.2126, 0.7152, 0.0722));
        const tinted = c.rgb.mul(color(hex)).mul(1.08);
        m.colorNode = vec4(mix(c.rgb, tinted, smoothstep(0.3, 0.6, lum)), c.a);
        m.needsUpdate = true;
    });
}
