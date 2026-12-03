import {
    GAMEPAD,
    applyCameraPose,
    arrival as matchArrival,
    cameraPose,
    createFollowCamera,
    createJumpInput,
    createWalker,
    dragLook,
    exposeLocomotionProbe,
    turnLook,
    updateCamera,
} from "@oncyber/kit-locomotion";
import { GAMES } from "./engine.js";
import { createPlaza } from "./plaza.js";

const HEIGHT = 1.65;
const SPAWN = { x: 0, z: 3 };
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const point = ({ x, y, z }) => ({ x, y, z });

// One unlit mesh gives the sea a cool zenith and a warm, hazy horizon, even
// on browsers without floating-point render targets or postprocessing.
function skyDome(T) {
    const geometry = new T.SphereGeometry(190, 24, 20);
    const position = geometry.attributes.position;
    const horizon = new T.Color(0xf6ecd2),
        blue = new T.Color(0x63b9e6),
        sea = new T.Color(0x98d7d6);
    const painted = new T.Color();
    const rgb = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
        const elevation = position.getY(i) / 190;
        painted
            .copy(horizon)
            .lerp(
                elevation > 0 ? blue : sea,
                clamp(Math.abs(elevation) * (elevation > 0 ? 2.7 : 4.0), 0, 1)
            );
        painted.toArray(rgb, i * 3);
    }
    geometry.setAttribute("color", new T.BufferAttribute(rgb, 3));
    const material = new T.MeshBasicMaterial({
        vertexColors: true,
        side: T.BackSide,
        fog: false,
        depthWrite: false,
        toneMapped: false,
    });
    const sky = new T.Mesh(geometry, material);
    sky.renderOrder = -100;
    sky.frustumCulled = false;
    return sky;
}

// Solid pieces only. The colored entrance pads and the path under the race
// lintel stay walkable. A capsule slides along each counter or bench edge.
const PLAZA_RAILS = [
    [-9.05, -6.95, -9.05, -6.95, 0.63],
    [-4.95, -6.95, -4.95, -6.95, 0.63],
    [-1.55, -10.47, -1.55, -10.47, 0.56],
    [1.55, -10.47, 1.55, -10.47, 0.56],
    [0, -10.01, 0, -10.01, 1.07],
    [5.66, -7.45, 8.34, -7.45, 0.8],
    [-11.17, -1.28, -9.83, -2.32, 0.49],
    [9.83, -2.32, 11.17, -1.28, 0.49],
    [-11.5, -2.6, -11.5, -2.6, 0.47],
    [11.5, -2.6, 11.5, -2.6, 0.47],
];
function constrainPlaza(s) {
    s.x = clamp(s.x, -12, 12);
    s.z = clamp(s.z, -10, 10);
    const edge = Math.hypot(s.x / 14, s.z / 12.4);
    if (edge > 1) {
        s.x /= edge;
        s.z /= edge;
    }
    for (const [ax, az, bx, bz, radius] of PLAZA_RAILS) {
        const dx = bx - ax,
            dz = bz - az,
            span = dx * dx + dz * dz;
        const t = span
            ? clamp(((s.x - ax) * dx + (s.z - az) * dz) / span, 0, 1)
            : 0;
        const x = ax + dx * t,
            z = az + dz * t;
        const distance = Math.hypot(s.x - x, s.z - z);
        if (distance < radius) {
            s.x = x + radius * (distance > 0 ? (s.x - x) / distance : 0);
            s.z = z + radius * (distance > 0 ? (s.z - z) / distance : 1);
        }
    }
}

export function createStaging(T, graphics) {
    const renderer = new T.WebGLRenderer({
        canvas: graphics.canvas,
        antialias: true,
        alpha: false,
        powerPreference: "high-performance",
    });
    renderer.outputColorSpace = T.SRGBColorSpace;
    const scene = new T.Scene();
    scene.background = new T.Color(0xc1ddd9);
    scene.fog = new T.Fog(0xd1e4d6, 39, 111);
    const camera = new T.PerspectiveCamera(46, 1, 0.08, 230);
    const sky = skyDome(T);
    const sunlight = new T.DirectionalLight(0xffedcd, 2.3);
    sunlight.position.set(-12, 20, 10);
    scene.add(sky, new T.HemisphereLight(0xfff7e9, 0x9dc8bb, 1.95), sunlight);

    let stage,
        stageName = "",
        view,
        width = 0,
        height = 0,
        ratio = 0,
        departing = false;
    let heldView = false,
        blendingArrival = false,
        snapCamera = true,
        localTime = 0,
        walkedDistance = 0;
    let follow = createFollowCamera();
    const walker = createWalker(
        { ...SPAWN, rotation: Math.PI },
        { scale: HEIGHT / 1.8, constrain: constrainPlaza }
    );
    const jump = createJumpInput();
    const aim = new T.Vector3(),
        desiredAim = new T.Vector3(),
        desiredEye = new T.Vector3();
    let desiredFov = 46;
    function resize() {
        const w = Math.max(
            1,
            Math.round(graphics.width || graphics.canvas.clientWidth || 1)
        );
        const h = Math.max(
            1,
            Math.round(graphics.height || graphics.canvas.clientHeight || 1)
        );
        const r = clamp(
            Math.min(graphics.pixelRatio || 1, Math.sqrt(2300000 / (w * h))),
            0.25,
            1.75
        );
        if (w === width && h === height && ratio === r) return;
        width = w;
        height = h;
        ratio = r;
        renderer.setPixelRatio(r);
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
    }

    function clearStage() {
        if (!stage) return;
        view.dispose?.();
        stage.removeFromParent();
        stage = null;
    }
    function openStage(name) {
        if (stageName === name) return false;
        clearStage();
        stage = new T.Group();
        scene.add(stage);
        stageName = name;
        view =
            name === "plaza"
                ? createPlaza(T, stage)
                : GAMES[name].view(T, stage);
        snapCamera = true;
        return true;
    }

    function setAim(dt, rate) {
        const k = snapCamera ? 1 : 1 - Math.exp(-rate * dt);
        camera.position.lerp(desiredEye, k);
        aim.lerp(desiredAim, k);
        camera.lookAt(aim);
        const fov = camera.fov + (desiredFov - camera.fov) * k;
        if (Math.abs(fov - camera.fov) > 1e-5) {
            camera.fov = fov;
            camera.updateProjectionMatrix();
        }
        snapCamera = false;
    }
    function plazaCamera(local, dt) {
        if (heldView) return;
        const x = local?.x ?? SPAWN.x,
            z = local?.z ?? SPAWN.z;
        // At spawn the compass sits in the foreground and the three pavilions
        // make a single skyline. Push closer to a gate as the visitor approaches.
        const portrait = clamp((1.25 - camera.aspect) / 0.77, 0, 1);
        const yaw = follow.yaw;
        const liftAngle = clamp(0.46 - (follow.pitch + 0.28), 0.18, 0.82);
        const distance = 22.4 + 1.5 * portrait;
        const lead = 3.9 - portrait * 1.55;
        desiredAim.set(
            x * (0.59 + 0.32 * portrait) - Math.sin(yaw) * lead,
            1.26,
            z * 0.5 - Math.cos(yaw) * lead
        );
        const flat = Math.cos(liftAngle) * distance;
        desiredEye.set(
            desiredAim.x + Math.sin(yaw) * flat,
            desiredAim.y + Math.sin(liftAngle) * distance,
            desiredAim.z + Math.cos(yaw) * flat
        );
        desiredFov = 46 + 13 * portrait;
        setAim(dt, blendingArrival ? 2.25 : 9);
        if (camera.position.distanceToSquared(desiredEye) < 0.004)
            blendingArrival = false;
    }
    function arenaCamera(snap, local, dt) {
        const game = GAMES[snap.game];
        const runner = local?.spectating
            ? snap.players.find((p) => !p.spectating)
            : local;
        const shot = game.camera(snap.round, runner);
        desiredAim.fromArray(shot.target);
        const narrow = clamp(1.04 / Math.max(0.35, camera.aspect), 1, 2.35);
        desiredFov = 48;
        desiredEye
            .fromArray(shot.offset)
            .multiplyScalar(narrow)
            .add(desiredAim);
        setAim(dt, snap.game === "ribbon" ? 14 : 9);
    }
    function update(snap, local, dt = 0) {
        resize();
        if (departing) return;
        localTime += Math.min(0.12, Math.max(0, dt));
        const name =
            snap.phase === "lobby" || !GAMES[snap.game] ? "plaza" : snap.game;
        openStage(name);
        if (name === "plaza") {
            view.update(localTime, dt);
            plazaCamera(local, dt);
        } else {
            view.update(snap.round, snap.players, dt);
            arenaCamera(snap, local, dt);
        }
    }
    function draw() {
        resize();
        sky.position.copy(camera.position);
        renderer.render(scene, camera);
    }

    function halt() {
        jump.clear();
        walker.place({});
    }
    function resetLobby(base = SPAWN) {
        halt();
        walker.place({
            x: base.x ?? SPAWN.x,
            z: base.z ?? SPAWN.z,
            y: 0,
            rotation: (base.facing ?? 0) - Math.PI,
        });
        follow = createFollowCamera({ scale: walker.scale });
        heldView = false;
        snapCamera = true;
    }
    function arrival(view, local = SPAWN) {
        const handoff = matchArrival(view, {
            at: local,
            facing: 0,
            avatarHeight: HEIGHT,
        });
        resetLobby(local);
        if (!view) return;
        follow = handoff.camera;
        walker.scale = handoff.scale;
        walker.place({ rotation: handoff.avatarRotation });
        applyCameraPose(
            camera,
            cameraPose(follow, { x: walker.state.x, z: walker.state.z }, width)
        );
        aim.set(handoff.target.x, handoff.target.y, handoff.target.z);
        heldView = true;
        snapCamera = false;
    }
    function released() {
        if (!heldView) return;
        heldView = false;
        blendingArrival = true;
        snapCamera = false;
        // Match the handed-over angle first, then settle into the fair's tour view.
        follow.targetPitch = -0.28;
        follow.fov = null;
    }
    function lobbyPlayer(base, context, dt, paused) {
        if (!base) return null;
        const { input = {}, pressed = {}, deltas = {} } = context;
        const canMove = !paused && !heldView && !departing;
        const strafe = canMove ? (input.right || 0) - (input.left || 0) : 0;
        const forward = canMove ? (input.down || 0) - (input.up || 0) : 0;
        if (canMove) {
            if (deltas.lookX || deltas.lookY)
                dragLook(
                    follow,
                    (deltas.lookX || 0) * 100,
                    (deltas.lookY || 0) * 100
                );
            if (input.lookX || input.lookY)
                turnLook(
                    follow,
                    -(input.lookX || 0) * GAMEPAD.lookYawRate * dt,
                    (input.lookY || 0) * GAMEPAD.lookPitchRate * dt
                );
            if (pressed.jump) jump.queue();
        }
        updateCamera(follow, dt, !!(strafe || forward));
        const { x, z } = walker.state;
        const state = walker.advance(dt, {
            strafe,
            forward,
            yaw: follow.yaw,
            running: canMove && input.run > 0,
            jump: canMove && jump.read(dt),
        });
        walkedDistance += Math.hypot(walker.state.x - x, walker.state.z - z);
        const velocity = walker.velocity(follow.yaw);
        const action = !state.floor
            ? "jump"
            : walker.speed() > 3.5
            ? "run"
            : walker.speed() > 0.08
            ? "walk"
            : "idle";
        return {
            ...base,
            x: state.x,
            y: state.y,
            z: state.z,
            vx: velocity.x,
            vy: state.vy,
            vz: velocity.z,
            facing: state.rotation + Math.PI,
            action,
            actionTime:
                action === "jump" ? Math.max(0, (state.vy + 6) / 18) : 0,
        };
    }
    function depart(local) {
        departing = true;
        if (stage) stage.visible = false;
        sky.visible = false;
        scene.background.setHex(0x000000);
        scene.fog = null;
        const feet = {
            x: local?.x ?? walker.state.x,
            y: local?.y ?? 0,
            z: local?.z ?? walker.state.z,
        };
        const yaw =
            (local?.facing ?? walker.state.rotation + Math.PI) - Math.PI;
        const heading = local?.facing ?? 0;
        // Show the visitor's face in the outgoing frame. The page recreates this
        // exact shot on the next side of the curtain from camera, feet and yaw.
        aim.set(feet.x, feet.y + HEIGHT * 0.57, feet.z);
        camera.position.set(
            feet.x + 4.5 * Math.sin(heading),
            feet.y + 2.04,
            feet.z + 4.5 * Math.cos(heading)
        );
        camera.lookAt(aim);
        camera.fov = 52;
        camera.updateProjectionMatrix();
        draw();
        return {
            camera: {
                position: point(camera.position),
                target: point(aim),
                fov: camera.fov,
            },
            avatar: { feet, yaw, height: HEIGHT },
        };
    }
    function inspect() {
        const info = renderer.info;
        return {
            stage: stageName,
            walked: walkedDistance > 0.5,
            drawCalls: info.render.calls,
            triangles: info.render.triangles,
            geometries: info.memory.geometries,
            textures: info.memory.textures,
            pixelRatio: ratio,
            width,
            height,
            cameraPosition: camera.position.toArray(),
            cameraTarget: aim.toArray(),
            fov: camera.fov,
        };
    }
    function dispose() {
        clearStage();
        sky.geometry.dispose();
        sky.material.dispose();
        renderer.dispose();
        scene.clear();
    }
    exposeLocomotionProbe(
        () => (stageName === "plaza" && !departing ? walker : null),
        () => resetLobby()
    );
    resize();
    return {
        scene,
        camera,
        renderer,
        update,
        draw,
        arrival,
        released,
        lobbyPlayer,
        halt,
        resetLobby,
        depart,
        dispose,
        inspect,
    };
}
