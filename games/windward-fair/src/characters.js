import { createAvatarKit, loadVRM, drawProbe } from "@oncyber/avatar-kit";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import basisScript from "three/addons/libs/basis/basis_transcoder.js?url";
import basisWasm from "three/addons/libs/basis/basis_transcoder.wasm?url";
import { createAvatar } from "./avatar.js";
import { createMotion } from "./characters-motion.js";
import { createGestures } from "./characters-gesture.js";

export const CHARACTER_HEIGHT = 1.65;
const GUEST_COLORS = [
    0xee735b, 0x3ca99d, 0xeeb941, 0xad97d3, 0x5694c8, 0xe9809e,
];

function identityIndex(id) {
    let hash = 0;
    for (const char of id)
        hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
    return hash % GUEST_COLORS.length;
}

export function createCharacters({
    THREE: T,
    scene,
    context,
    renderer,
    camera: initialCamera,
}) {
    let camera = initialCamera,
        ktx = null,
        departing = false,
        disposed = false;
    let selfFallbackDrawn = false,
        fallbackInFrame = false;
    const selfRoot = new T.Group(),
        peersRoot = new T.Group(),
        accents = new T.Group();
    const localProbe = drawProbe();
    const middle = new T.Vector3();
    const mascots = new Map();
    const remoteRigs = new Map();
    const active = new Set(),
        byId = new Map();
    const kit = createAvatarKit({
        services: context.services,
        height: CHARACTER_HEIGHT,
        standIn: false,
        signal: context.signal,
        motion: async () => createMotion(),
        load: (bytes) => {
            if (!ktx) {
                const manager = new T.LoadingManager();
                manager.setURLModifier((url) =>
                    url.endsWith("basis_transcoder.js")
                        ? basisScript
                        : url.endsWith("basis_transcoder.wasm")
                        ? basisWasm
                        : url
                );
                ktx = new KTX2Loader(manager)
                    .setTranscoderPath("/")
                    .setWorkerLimit(1);
                ktx.detectSupport(renderer);
            }
            return loadVRM(bytes, { ktx2: ktx });
        },
    });
    const gestures = createGestures(T, accents);
    selfRoot.add(kit.self.root);
    peersRoot.add(kit.group);
    scene.add(selfRoot, peersRoot, accents);

    const blobShape = new T.CircleGeometry(1, 20).rotateX(-Math.PI / 2);
    const blobInk = new T.MeshBasicMaterial({
        color: 0x203d49,
        opacity: 0.19,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
    });
    const shadows = new T.InstancedMesh(blobShape, blobInk, 36);
    shadows.name = "Character contact shadows";
    shadows.frustumCulled = false;
    shadows.count = 0;
    const stamp = new T.Object3D();
    scene.add(shadows);

    function removeMascot(id) {
        const actor = mascots.get(id);
        if (actor) {
            actor.root.removeFromParent();
            actor.dispose();
            mascots.delete(id);
        }
    }
    function mascot(id, player, parent, mine) {
        let actor = mascots.get(id);
        if (!actor) {
            const index = player?.index ?? identityIndex(id);
            actor = createAvatar(
                T,
                player?.color ?? GUEST_COLORS[index % 6],
                index
            );
            if (mine) localProbe.watch(actor.root);
            mascots.set(id, actor);
        }
        if (actor.root.parent !== parent) parent.add(actor.root);
        active.add(id);
        return actor;
    }
    function place(root, p) {
        root.position.set(p.x, p.y, p.z);
        root.rotation.y = p.facing;
    }
    function shadow(root, phase) {
        if (
            !root.visible ||
            departing ||
            shadows.count >= shadows.instanceMatrix.count
        )
            return;
        root.getWorldPosition(stamp.position);
        const airborne = Math.max(0, stamp.position.y);
        // The plaza compass and the station medallions are raised inlays.
        // Place the stamp above their enamel so a grounded visitor keeps a contact patch.
        stamp.position.y = phase === "lobby" ? 0.086 : 0.018;
        const size = 0.38 / (1 + airborne * 0.33);
        stamp.scale.set(size * 1.12, 1, size * 0.88);
        stamp.updateMatrix();
        shadows.setMatrixAt(shadows.count++, stamp.matrix);
    }
    function pose(player) {
        return kit.pose(player, player.facing);
    }
    function update(players, selfId, dt, time, phase, view = camera) {
        if (disposed) return;
        camera = view;
        active.clear();
        byId.clear();
        for (const p of players) byId.set(p.id, p);
        const me = byId.get(selfId);
        shadows.count = 0;
        gestures.restore();
        selfFallbackDrawn = localProbe.take();
        if (me) {
            selfRoot.visible = departing || !me.spectating || phase === "lobby";
            if (!departing) place(selfRoot, me);
            kit.self.motion = departing
                ? {}
                : {
                      speed: Math.hypot(me.vx, me.vz),
                      air: me.y > 0.05,
                      wave: me.action === "celebrate",
                  };
        } else {
            selfRoot.visible = false;
        }
        kit.update(dt, camera);
        if (me) {
            if (kit.self.kind === "vrm") {
                if (!departing && !kit.arrival.crouch)
                    gestures.update(kit.self, me, time);
            } else {
                const actor = mascot(selfId, me, selfRoot, true);
                actor.root.scale.set(1, 1 - 0.28 * kit.arrival.crouch, 1);
                actor.update(departing ? {} : me, dt, time);
                if (camera) {
                    camera.updateMatrixWorld();
                    selfRoot.getWorldPosition(middle);
                    middle.y += CHARACTER_HEIGHT * 0.45;
                    middle.project(camera);
                    fallbackInFrame =
                        selfRoot.visible &&
                        Math.abs(middle.x) <= 1 &&
                        Math.abs(middle.y) <= 1 &&
                        Math.abs(middle.z) < 1;
                }
            }
            if (selfRoot.visible) shadow(selfRoot, phase);
        }
        for (const [id, peer] of kit.others) {
            const entry = byId.get(id);
            const { avatar } = peer;
            const root = avatar.root;
            remoteRigs.set(id, avatar);
            root.visible =
                id !== selfId &&
                !departing &&
                (phase === "lobby" || Boolean(entry && !entry.spectating));
            if (!root.visible) continue;
            // Room samples place social visitors. Active contestants follow the same
            // authoritative frame as the bells, catch rings and finish line.
            if (entry) place(root, entry);
            if (avatar.kind === "vrm") {
                if (entry) gestures.update(avatar, entry, time);
            } else {
                const kitStandIn = root.getObjectByName("stand-in");
                if (kitStandIn) kitStandIn.visible = false;
                const actor = mascot(id, entry, root, false);
                actor.root.position.set(0, 0, 0);
                actor.root.rotation.y = 0;
                const gait = avatar.motion;
                actor.update(
                    entry ?? {
                        vx: 0,
                        vz: gait.speed || 0,
                        y: root.position.y,
                        action: gait.air
                            ? "jump"
                            : gait.wave
                            ? "celebrate"
                            : "walk",
                    },
                    dt,
                    time
                );
            }
            shadow(root, phase);
        }
        for (const [id, rig] of remoteRigs) {
            if (kit.others.has(id)) continue;
            gestures.release(rig);
            remoteRigs.delete(id);
        }
        // A party snapshot can arrive before the native presence message. Keep the actor on screen.
        for (const p of players) {
            if (
                p.id === selfId ||
                kit.others.has(p.id) ||
                p.spectating ||
                departing
            )
                continue;
            const actor = mascot(p.id, p, peersRoot, false);
            place(actor.root, p);
            actor.update(p, dt, time);
            shadow(actor.root, phase);
        }
        for (const id of mascots.keys()) if (!active.has(id)) removeMascot(id);
        shadows.instanceMatrix.needsUpdate = true;
    }
    function setDepartureVisible(on = true) {
        departing = on;
        peersRoot.visible = accents.visible = shadows.visible = !on;
        if (on) {
            selfRoot.visible = true;
            selfRoot.position.y = 0;
            kit.arrival.stage(null);
            kit.self.motion = {};
        }
    }
    return {
        selfRoot,
        peersRoot,
        async prepare() {
            if (!context.services.identity.avatar) return false;
            // If a remote model is slow, enter with the sailor and swap when it is ready.
            let deadline;
            try {
                return await Promise.race([
                    kit.loadSelf(),
                    new Promise((resolve) => {
                        deadline = setTimeout(() => resolve(false), 4500);
                    }),
                ]);
            } finally {
                clearTimeout(deadline);
            }
        },
        wear(ref) {
            return kit.wear(ref);
        },
        peers(records) {
            kit.setPeers(records);
        },
        enter(continuity) {
            setDepartureVisible(false);
            kit.arrival.stage(continuity?.arrival?.view ?? null);
        },
        revealed() {
            kit.arrival.enter();
        },
        depart() {
            setDepartureVisible(true);
        },
        setDepartureVisible,
        update,
        pose,
        inspect() {
            const facts = kit.inspect();
            if (facts.avatarSelf === "none" && selfRoot.visible) {
                facts.avatarSelf = "stand-in";
                facts.avatarSelfInFrame = selfFallbackDrawn && fallbackInFrame;
            }
            return {
                ...facts,
                standing: kit.arrival.crouch === 0,
                crouched: kit.arrival.crouch > 0,
            };
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            gestures.dispose();
            for (const id of mascots.keys()) removeMascot(id);
            remoteRigs.clear();
            kit.dispose();
            ktx?.dispose();
            scene.remove(selfRoot, peersRoot, accents, shadows);
            shadows.dispose();
            blobShape.dispose();
            blobInk.dispose();
        },
    };
}
