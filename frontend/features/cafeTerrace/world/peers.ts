// Other visitors: their own VRMs, painted like everything else, moving
// between the room's samples with a name floating above.
import * as THREE from "three/webgpu";
import { ANIM, type Avatar, type AvatarPaint } from "./avatar";
import { createLobbyBody } from "./lobbyBody";

export type PeerSample = {
    id: string;
    x: number;
    y: number;
    z: number;
    h: number;
    a: number;
    name: string;
    pfp: string;
    vrm: string;
    /** True when the room reported a new pose since the previous sample. */
    fresh: boolean;
};

// Rendering this far behind the newest sample hides the room's 5 Hz patches.
const INTERPOLATION_DELAY = 260;
const MAX_EXTRAPOLATION = 300;
const MAX_PEERS = 32;
/** Full avatars only this close; beyond it a peer is just a name. */
const AVATAR_RANGE = 140;

type Peer = {
    label: HTMLDivElement;
    samples: Array<{ t: number; x: number; y: number; z: number; h: number }>;
    avatar: Avatar | null;
    vrm: string;
    name: string;
    anim: number;
    removed: boolean;
    /** 0 standing … 1 seated, eased toward what the room says. */
    sit?: number;
    last?: { x: number; y: number; z: number; h: number };
};

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export function createPeers(options: {
    scene: THREE.Scene;
    camera: THREE.Camera;
    labels: HTMLElement;
    paint: AvatarPaint;
    fallbackUrl: string;
    /**
     * Distance from (x, z) along (dx, dz) to the first wall, or `far`. A
     * name over someone behind a wall stays hidden, as their body is.
     */
    raycast?: (
        x: number,
        z: number,
        dx: number,
        dz: number,
        far: number
    ) => number;
}) {
    const { scene, camera, labels, paint, fallbackUrl } = options;
    /** Whether a wall stands between the camera and (x, z). */
    const behindWall = (x: number, z: number) => {
        if (!options.raycast) return false;
        const dx = x - camera.position.x;
        const dz = z - camera.position.z;
        const far = Math.hypot(dx, dz);
        if (far < 0.5) return false;
        return (
            options.raycast(
                camera.position.x,
                camera.position.z,
                dx / far,
                dz / far,
                far
            ) <
            far - 0.4
        );
    };
    const peers = new Map<string, Peer>();
    const projected = new THREE.Vector3();

    function loadBody(peer: Peer) {
        const url = peer.vrm;
        createLobbyBody(url, fallbackUrl, paint)
            .then((avatar) => {
                if (peer.removed || peer.vrm !== url) return avatar.dispose();
                peer.avatar?.dispose();
                peer.avatar = avatar;
                scene.add(avatar.root);
            })
            .catch(() => {});
    }

    function remove(peer: Peer) {
        peer.removed = true;
        peer.avatar?.dispose();
        peer.label.remove();
    }

    /** One roster sample from the page: everyone in the room except us. */
    function receive(players: PeerSample[], now = performance.now()) {
        if (!Array.isArray(players)) return;
        const seen = new Set<string>();
        for (const p of players.slice(0, MAX_PEERS)) {
            if (
                typeof p?.id !== "string" ||
                ![p.x, p.y, p.z, p.h].every(Number.isFinite)
            )
                continue;
            seen.add(p.id);
            let peer = peers.get(p.id);
            if (!peer) {
                const label = document.createElement("div");
                label.className = "peer-label";
                // Hidden until the first frame places it over its owner.
                label.hidden = true;
                label.append(
                    document.createElement("img"),
                    document.createElement("span")
                );
                labels.append(label);
                peer = {
                    label,
                    samples: [],
                    avatar: null,
                    vrm: "",
                    name: "",
                    anim: 0,
                    removed: false,
                };
                peers.set(p.id, peer);
            }
            const name = String(p.name || "Visitor").slice(0, 32);
            if (peer.name !== name)
                peer.label.querySelector("span").textContent = peer.name = name;
            const img = peer.label.querySelector("img");
            if (p.pfp && img.getAttribute("src") !== p.pfp) img.src = p.pfp;
            img.hidden = !p.pfp;
            const vrm =
                typeof p.vrm === "string" && p.vrm ? p.vrm : fallbackUrl;
            if (peer.vrm !== vrm) {
                peer.vrm = vrm;
                loadBody(peer);
            }
            peer.anim = (Number(p.a) || 0) % 8;
            if (p.fresh || !peer.samples.length) {
                peer.samples.push({ t: now, x: p.x, y: p.y, z: p.z, h: p.h });
                if (peer.samples.length > 8) peer.samples.shift();
            }
        }
        for (const [id, peer] of peers)
            if (!seen.has(id)) {
                remove(peer);
                peers.delete(id);
            }
    }

    const pose = { x: 0, y: 0, z: 0, h: 0 };
    function sample(peer: Peer, time: number) {
        const s = peer.samples;
        let a = s[0];
        let b = s[0];
        for (let i = 1; i < s.length; i++) {
            if (s[i].t <= time) a = s[i];
            b = s[i];
            if (s[i].t >= time) break;
        }
        if (b.t < time && s.length > 1) {
            // Past the newest sample: carry its velocity on for a moment.
            const previous = s[s.length - 2];
            const k =
                Math.min(time - b.t, MAX_EXTRAPOLATION) /
                Math.max(1, b.t - previous.t);
            pose.x = b.x + (b.x - previous.x) * k;
            pose.y = b.y + (b.y - previous.y) * k;
            pose.z = b.z + (b.z - previous.z) * k;
            pose.h = b.h + wrap(b.h - previous.h) * k;
        } else {
            const k =
                b.t > a.t
                    ? Math.max(0, Math.min(1, (time - a.t) / (b.t - a.t)))
                    : 1;
            pose.x = a.x + (b.x - a.x) * k;
            pose.y = a.y + (b.y - a.y) * k;
            pose.z = a.z + (b.z - a.z) * k;
            pose.h = a.h + wrap(b.h - a.h) * k;
        }
    }

    function update(dt: number, now = performance.now()) {
        const time = now - INTERPOLATION_DELAY;
        const width = labels.clientWidth;
        const height = labels.clientHeight;
        for (const peer of peers.values()) {
            if (!peer.samples.length) continue;
            const previous = peer.last;
            sample(peer, time);
            const speed = previous
                ? Math.hypot(pose.x - previous.x, pose.z - previous.z) /
                  Math.max(dt, 1e-3)
                : 0;
            peer.last = { ...pose };
            const distance = camera.position.distanceTo(
                projected.set(pose.x, pose.y, pose.z)
            );
            if (peer.avatar) {
                const root = peer.avatar.root;
                root.visible = distance < AVATAR_RANGE;
                root.position.set(pose.x, pose.y, pose.z);
                root.rotation.y = pose.h;
                // Distant bodies keep their pose but skip the skeleton work.
                if (root.visible)
                    peer.avatar.update(dt, {
                        anim: peer.anim ?? ANIM.idle,
                        speed,
                    });
                // Seated visitors ease down into the pose, and back up.
                const goal = peer.anim === ANIM.sit ? 1 : 0;
                peer.sit =
                    (peer.sit ?? 0) +
                    Math.sign(goal - (peer.sit ?? 0)) *
                        Math.min(Math.abs(goal - (peer.sit ?? 0)), dt / 0.45);
                if (peer.sit > 0) peer.avatar.setSit(peer.sit);
                else if (peer.avatar.seated) peer.avatar.setSit(0);
            }
            projected.set(pose.x, pose.y + 2.15, pose.z).project(camera);
            const visible =
                projected.z > -1 &&
                projected.z < 1 &&
                Math.abs(projected.x) < 1.1 &&
                Math.abs(projected.y) < 1.1 &&
                distance < 260 &&
                !behindWall(pose.x, pose.z);
            peer.label.hidden = !visible;
            if (visible)
                peer.label.style.transform = `translate(${
                    (projected.x * 0.5 + 0.5) * width
                }px,${
                    (-projected.y * 0.5 + 0.5) * height
                }px) translate(-50%,-100%) scale(${Math.max(
                    0.6,
                    Math.min(1, 14 / distance)
                )})`;
        }
    }

    return {
        receive,
        update,
        /** Where visitors are sitting right now (their chairs are taken). */
        seated() {
            const out: Array<{ x: number; z: number }> = [];
            for (const peer of peers.values())
                if (peer.anim === ANIM.sit && peer.last)
                    out.push({ x: peer.last.x, z: peer.last.z });
            return out;
        },
        get count() {
            return peers.size;
        },
        dispose() {
            peers.forEach(remove);
            peers.clear();
        },
    };
}
