/**
 * The page the motion tool opens: the lobby's own avatar, moved by the
 * shared movement rules from a scripted key sequence, drawn a frame at a
 * time. See ../motion.ts.
 */
import * as THREE from "three/webgpu";
import { createAvatar } from "../../../frontend/features/lobby/webgpu/avatarAdapter";
import {
    tuneLobbyGait,
    CLASSIC_GAIT_FEEL,
} from "../../../frontend/features/lobby/locomotion";
import { state, step, input } from "../../../multiplayer/protocol/movement";

const params = new URLSearchParams(location.search);
const w = window as any;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
(async () => {
    if (params.get("motion") === "classic") tuneLobbyGait(CLASSIC_GAIT_FEEL);
    const feel: any = {};
    for (const k of ["turnSteps", "holdGait", "startRate"])
        if (params.get(k) !== null) feel[k] = Number(params.get(k));
    tuneLobbyGait(feel);
    const renderer = new THREE.WebGPURenderer({
        antialias: true,
        forceWebGL: true,
        preserveDrawingBuffer: true,
    } as any);
    renderer.setSize(innerWidth, innerHeight);
    document.body.appendChild(renderer.domElement);
    await renderer.init();
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf2ecee);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8888aa, 2.4));
    const sun = new THREE.DirectionalLight(0xffffff, 2);
    sun.position.set(2, 4, 3);
    scene.add(sun);
    // A floor with metre marks, so travel and foot slide can be read.
    const grid = new THREE.GridHelper(80, 80, 0x888888, 0xcccccc);
    scene.add(grid);
    const avatar = await createAvatar(
        params.get("avatar") || "/avatars/procedural/figure"
    );
    scene.add(avatar.root);
    const camera = new THREE.PerspectiveCamera(
        params.get("view") === "lobby" ? 58 : 20,
        innerWidth / innerHeight,
        0.1,
        200
    );
    const view = params.get("view") || "side";
    const traced = (params.get("trace") || "").split(",").filter(Boolean);
    const body = state({ x: 0, y: 0, z: 0, rotation: 0 });
    let t = 0;
    let prevRot = 0;
    // script: "w:1,s:0.3,w:0.3,..." ; uppercase = with Shift ; "-" = nothing
    const script = (params.get("keys") || "w:2").split(",").map((p) => {
        const [k, d] = p.split(":");
        return { k, d: Number(d) };
    });
    const keyAt = (time: number) => {
        let a = 0;
        for (const s of script) {
            if (time < a + s.d) return s.k;
            a += s.d;
        }
        return "-";
    };
    w.__advance = (frames: number) => {
        for (let f = 0; f < frames; f++) {
            const dt = 1 / 60;
            const k = keyAt(t);
            // A key with ~ is half pressed (an analog stick): a walk.
            const press = k.includes("~") ? 0.5 : 1;
            const forward = (/w/i.test(k) ? -1 : /s/i.test(k) ? 1 : 0) * press;
            const strafe = (/d/i.test(k) ? 1 : /a/i.test(k) ? -1 : 0) * press;
            const running = /[A-Z]/.test(k);
            prevRot = body.rotation;
            step(
                body,
                input({
                    strafe,
                    forward,
                    yaw: 0,
                    running,
                    jump: false,
                    animation: -1,
                })
            );
            const speed = Math.hypot(body.vx, body.vz);
            const moving = !!(forward || strafe);
            avatar.root.position.set(body.x, body.y, body.z);
            avatar.root.rotation.y = body.rotation;
            avatar.update(dt, undefined, {
                speed,
                stopping: !moving,
                restConfirmed: !moving,
                stopDistance: moving ? undefined : speed / 28,
                grounded: body.y <= 0,
                height: body.y,
                verticalVelocity: body.vy,
                jumpCount: 0,
                turnRate: wrap(body.rotation - prevRot) / dt,
                headingError:
                    speed > 0.1
                        ? wrap(Math.atan2(-body.vx, -body.vz) - prevRot)
                        : 0,
                turnIntent: moving
                    ? wrap(Math.atan2(-strafe, -forward) - body.rotation)
                    : 0,
                procedural: true,
                quality: "full",
            });
            t += dt;
        }
        const target = new THREE.Vector3(body.x, 0.9, body.z);
        if (view === "lobby") {
            // Where the lobby's own camera sits: behind, over the shoulder.
            camera.position.set(
                body.x + 0.55,
                1.35 + Math.sin(0.2) * 3.3,
                body.z + Math.cos(0.2) * 3.3
            );
            camera.rotation.set(-0.2, 0, 0, "YXZ");
            renderer.render(scene, camera);
        } else if (view === "side")
            camera.position.set(body.x + 9, 1.1, body.z);
        else if (view === "feet") {
            // The side again, close on the feet and level with them.
            target.y = 0.3;
            camera.position.set(body.x + 3.2, 0.3, body.z);
        } else if (view === "back")
            camera.position.set(body.x, 1.6, body.z + 9);
        else if (view === "front")
            camera.position.set(body.x - 5, 1.6, body.z - 7.5);
        else camera.position.set(body.x + 6, 2.2, body.z + 6);
        if (view !== "lobby") {
            camera.lookAt(target);
            renderer.render(scene, camera);
        }
        // Where the traced bones are, in centimetres from the point on the
        // floor under the avatar: to its left, up, and ahead of it.
        const where: Record<string, number[]> = {};
        if (traced.length) {
            avatar.root.updateWorldMatrix(true, true);
            avatar.root.traverse((o: any) => {
                if (!o.isBone) return;
                const name = traced.find((n) =>
                    o.name.toLowerCase().endsWith(n.toLowerCase())
                );
                if (!name || where[name]) return;
                const p = avatar.root.worldToLocal(
                    o.getWorldPosition(new THREE.Vector3())
                );
                where[name] = [p.x, p.y, p.z].map((v) => Math.round(v * 100));
            });
        }
        return {
            where,
            t,
            x: body.x,
            z: body.z,
            v: Math.hypot(body.vx, body.vz),
            rot: body.rotation,
            key: keyAt(t),
        };
    };
    w.__advance(0);
    // What the lobby made of each gait for this avatar: how long a cycle
    // is and the pace its planted feet say it is made for.
    w.__gaits = Object.fromEntries(
        ["WALK", "RUN", "SPRINT"].map((name) => [
            name,
            {
                cycle: avatar.motionClips?.[name]?.duration,
                speed: avatar.motionClips?.[name]?.speed,
            },
        ])
    );
    w.__ready = true;
})().catch((e) => {
    w.__error = String((e && e.stack) || e);
});
