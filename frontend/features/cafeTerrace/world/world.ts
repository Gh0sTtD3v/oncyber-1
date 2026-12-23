// Café Terrace at Night: the Place du Forum in Arles, one September evening
// in 1888. This module owns the renderer, the scene and the frame loop; the
// page around it owns identity, the shared room and the lobby journey.
import * as THREE from "three/webgpu";
import {
    createCollider,
    createTerrain,
    WALK_RADIUS,
    type Geo,
} from "./terrain";
import { positionWorld, uniform, vec4 } from "three/tsl";
import { createPaint, EASEL_DEPTH_RANGE, loadBrushes } from "./paint";
import { createTown } from "./town";
import {
    createGround,
    createPetals,
    createRiver,
    createSky,
    createWoods,
} from "./land";
import {
    createTerrace,
    EASEL,
    heroRooms,
    HERO_LIGHTS,
    PAINTED_HOUSES,
    PAINTED_TREE,
    LOWERED,
    PAINTING_ASPECT,
} from "./terrace";
import { createPipeline } from "./post";
import { createControls } from "./controls";
import { ANIM, type Avatar } from "./avatar";
import { createLobbyBody } from "./lobbyBody";
import type { ArrivalView } from "./controls";
import {
    readLobbyTravelView,
    type LobbyTravelView,
} from "@features/lobby/lobbyJourneyProtocol";
import { createPeers, type PeerSample } from "./peers";
import { createNpcs } from "./npcs";
import {
    cafeLamps,
    ceilingAt,
    CEILING as CAFE_CEILING,
    createCafes,
    doorOf,
    floorAt,
    planCafes,
} from "./cafes";
import { createSeatPrompt } from "./seatPrompt";
import type { Townsperson } from "./npcs";
import { createBrushwork } from "./brushwork";

export type WorldOptions = {
    canvas: HTMLCanvasElement;
    labels: HTMLElement;
    dataUrl: string;
    avatarUrl: string;
    fallbackAvatarUrl: string;
    forceWebGL?: boolean;
    onProgress?(progress: number): void;
    onPose?(pose: {
        x: number;
        y: number;
        z: number;
        h: number;
        a: number;
    }): void;
    onEasel?(active: boolean): void;
    /** What pressing E would do now ("sit" on a free chair, "stand" up), or null. */
    onPrompt?(prompt: "sit" | "stand" | null): void;
    /** Townsfolk close enough to talk with, nearest first, when that changes. */
    onTownsfolk?(near: Townsperson[]): void;
    /** T (or a click on "Talk to …"): the visitor turns to this person. */
    onTalk?(person: Townsperson): void;
};

export type World = {
    /** Resolves once the first complete frame is on screen. */
    ready: Promise<void>;
    setPeers(players: PeerSample[]): void;
    setAvatar(url: string): void;
    /** Return to Van Gogh's viewpoint, or (false) hand the camera back. */
    showEasel(active?: boolean): void;
    setPaused(paused: boolean): void;
    /** Same as pressing E: sit on the chair on offer, or stand up. */
    interact(): boolean;
    /** A townsperson turns to the visitor (true) or back to their own business. */
    attend(id: string, on: boolean): void;
    /** A townsperson says a line lasting this many seconds. */
    speak(id: string, seconds: number): void;
    /**
     * Arriving from the lobby: once the visitor's body is in, stand it in
     * the square, crouched, under the lobby's last shot (or behind it, with
     * no shot), and resolve when that picture is on screen.
     */
    arrive(view: ArrivalView | null): Promise<void>;
    /** The lobby revealed the world: stand up, then hand over the camera. */
    standUp(): void;
    /** Leaving for the lobby: the shot on screen now, relative to the feet. */
    departureView(): LobbyTravelView | null;
    stats(): Record<string, number | string>;
    dispose(): void;
};

/** How close a townsperson has to be to offer "Talk to …", in metres. */
const TALK_REACH = 2.4;
/** Townsfolk this close are in the chat's list of people to write to. */
const TALK_LIST = 9;

const QUALITY = (() => {
    if (typeof navigator === "undefined")
        return {
            ratio: 1,
            woods: 1,
            petals: 700,
            bloom: true,
            npcs: 30,
            seated: 60,
        };
    const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
    return mobile
        ? {
              ratio: 1.25,
              woods: 0.45,
              petals: 300,
              bloom: false,
              npcs: 12,
              seated: 14,
          }
        : {
              ratio: 2,
              woods: 1,
              petals: 700,
              bloom: true,
              npcs: 30,
              seated: 60,
          };
})();

export function createWorld(options: WorldOptions): World {
    let disposed = false;
    let paused = false;
    const disposables: Array<{ dispose(): void }> = [];
    const progress = (value: number) =>
        !disposed && options.onProgress?.(value);

    const renderer = new THREE.WebGPURenderer({
        canvas: options.canvas,
        antialias: false,
        alpha: false,
        forceWebGL: options.forceWebGL,
        powerPreference: "high-performance",
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(EASEL.fov, 1, 0.12, 5000);
    const clock = new THREE.Clock();
    let debug: any = null;
    let setPeers: World["setPeers"] = () => {};
    // Asked for before the world is built: kept, and loaded once it is.
    let wantedAvatar = options.avatarUrl;
    let setAvatar: World["setAvatar"] = (url) => {
        if (url) wantedAvatar = url;
    };
    let showEasel: World["showEasel"] = () => {};
    let arrive: World["arrive"] = async () => {};
    let standUp: World["standUp"] = () => {};
    let departureView: World["departureView"] = () => null;
    let interact: () => boolean = () => false;
    let attend: World["attend"] = () => {};
    let speak: World["speak"] = () => {};
    let frames = 0;
    let frameMs = 0;
    let counts: Record<string, number | string> = {};

    const ready = (async () => {
        const [geo, brushes] = await Promise.all([
            fetch(options.dataUrl).then((response) => {
                if (!response.ok)
                    throw new Error(`Map data: HTTP ${response.status}`);
                return response.json() as Promise<Geo>;
            }),
            // The painting's brushwork sits next to the map data.
            loadBrushes(options.dataUrl.replace(/[^/]+$/, "paint")),
            renderer.init(),
        ]);
        if (disposed) return;
        progress(0.2);

        // What the painting shows that the map no longer has (see terrace.ts).
        geo.buildings.push(...PAINTED_HOUSES);
        geo.trees.push(PAINTED_TREE);
        for (const [x, z, height] of LOWERED) {
            const house = geo.buildings.find((building) => {
                let hit = false;
                const ring = building.p;
                for (
                    let i = 0, j = ring.length - 2;
                    i < ring.length;
                    j = i, i += 2
                )
                    if (
                        ring[i + 1] > z !== ring[j + 1] > z &&
                        x <
                            ((ring[j] - ring[i]) * (z - ring[i + 1])) /
                                (ring[j + 1] - ring[i + 1]) +
                                ring[i]
                    )
                        hit = !hit;
                return hit;
            });
            if (house) {
                house.h = height;
                house.l = Math.min(house.l, 2);
            }
        }

        const terrain = createTerrain(geo);
        // Cafés round the square that can be walked into: doorways in real fronts.
        const reserved = (x: number, z: number) =>
            Math.hypot(x - 17, z - 13) < 16 ||
            (x > 2 && x < 9 && z > 19 && z < 35);
        const cafePlan = [
            ...planCafes(geo, terrain, reserved),
            // The painting's own doors: the café's, and the corner shop's.
            ...heroRooms(geo, terrain),
        ];
        /** Doorways, grouped by house front. */
        type Opening = {
            u0: number;
            u1: number;
            floor: number;
            height: number;
        };
        const doorsByFront = <T>(of: (opening: Opening) => T) => {
            const map = new Map<string, T[]>();
            const put = (key: string, value: T) =>
                map.set(key, [...(map.get(key) ?? []), value]);
            for (const cafe of cafePlan) {
                put(
                    `${cafe.building}:${cafe.edge}`,
                    of({
                        u0: cafe.u0,
                        u1: cafe.u1,
                        floor: cafe.floor - 0.04,
                        height: doorOf(cafe).height,
                    })
                );
                // A wall the room runs through: open from floor to ceiling.
                for (const wall of cafe.through ?? [])
                    put(
                        `${wall.building}:${wall.edge}`,
                        of({
                            u0: wall.u0,
                            u1: wall.u1,
                            floor: cafe.floor - 0.04,
                            height: CAFE_CEILING,
                        })
                    );
            }
            return map;
        };
        const collider = createCollider(
            geo,
            doorsByFront(
                (opening) => [opening.u0, opening.u1] as [number, number]
            )
        );
        // Van Gogh's viewpoint: his canvas is projected back from here.
        const easel = new THREE.PerspectiveCamera(
            EASEL.fov,
            PAINTING_ASPECT,
            0.3,
            600
        );
        easel.position.copy(EASEL.position);
        easel.lookAt(EASEL.target);
        easel.updateMatrixWorld(true);
        easel.updateProjectionMatrix();
        const paint = createPaint(
            terrain,
            [...geo.lamps, ...cafeLamps(cafePlan)],
            HERO_LIGHTS,
            geo.buildings.map((building) => building.p),
            brushes,
            {
                position: EASEL.position.clone(),
                matrix: new THREE.Matrix4().multiplyMatrices(
                    easel.projectionMatrix,
                    easel.matrixWorldInverse
                ),
            },
            !!(renderer.backend as any).isWebGPUBackend
        );
        let cafeSeed = 31;
        const cafes = createCafes(cafePlan, paint, collider, () => {
            cafeSeed = (Math.imul(cafeSeed, 1664525) + 1013904223) >>> 0;
            return cafeSeed / 4294967296;
        });
        const town = createTown(
            geo,
            paint,
            collider,
            doorsByFront((opening) => opening)
        );
        const ground = createGround(terrain, paint);
        const river = createRiver(geo, terrain, paint);
        const woods = createWoods(geo, terrain, paint, QUALITY.woods);
        const terrace = createTerrace(geo, terrain, paint, collider, cafes);
        progress(0.45);

        const sky = createSky(paint);

        scene.add(
            sky.group,
            ground.group,
            river.mesh,
            town.group,
            woods.group,
            terrace.group,
            cafes.group
        );
        disposables.push(
            paint,
            town,
            ground,
            river,
            woods,
            terrace,
            sky,
            cafes
        );

        // What the easel sees first along each ray, so the canvas lands only
        // on surfaces Van Gogh could see. One render, before anything moves.
        {
            const distance = new THREE.MeshBasicNodeMaterial();
            distance.colorNode = vec4(
                positionWorld
                    .sub(uniform(EASEL.position))
                    .length()
                    .div(EASEL_DEPTH_RANGE),
                0.0,
                0.0,
                1.0
            );
            distance.side = THREE.DoubleSide;
            distance.fog = false;
            const hidden = [
                sky.group,
                ...terrace.unseen,
                ...cafes.unseen,
            ].filter((object) => object.visible);
            hidden.forEach((object) => (object.visible = false));
            town.update(easel, true);
            // The easel must see the full crowns, not the distant lumps.
            woods.update(easel);
            // Everything draws as plain distance. Leaves bring their own
            // depth material (userData.easelDepth) that keeps their cut-outs,
            // so the map has the sky seen between them.
            const swapped: Array<[THREE.Mesh, THREE.Material]> = [];
            scene.traverse((object) => {
                const mesh = object as THREE.Mesh;
                if (!mesh.isMesh || !mesh.visible) return;
                const own = mesh.material as THREE.Material;
                swapped.push([mesh, own]);
                mesh.material = own?.userData?.easelDepth ?? distance;
            });
            renderer.setClearColor(0xffffff, 1);
            renderer.setRenderTarget(paint.easelDepth);
            renderer.clear();
            renderer.render(scene, easel);
            renderer.setRenderTarget(null);
            swapped.forEach(([mesh, own]) => (mesh.material = own));
            hidden.forEach((object) => (object.visible = true));
            distance.dispose();
            if (disposed) return;
        }

        // The painting as real brushstrokes on the surfaces it shows, in
        // place of the canvas projected onto them (brushwork.ts).
        const brushwork = await createBrushwork({
            renderer,
            scene,
            easel,
            canvasImage: brushes.canvas.image,
            range: EASEL_DEPTH_RANGE,
            hide: [
                sky.group,
                ...terrace.unseen,
                ...cafes.unseen,
                ...["Tables", "Chairs"]
                    .map((name) => terrace.group.getObjectByName(name))
                    .filter(Boolean),
            ],
        });
        if (disposed) return;
        scene.add(brushwork.group);
        disposables.push(brushwork);
        paint.projection.value = 0;
        console.info(`brushwork: ${brushwork.count} strokes`);

        const petals = createPetals(paint, QUALITY.petals);
        scene.add(petals.mesh);
        disposables.push(petals);

        const pipeline = createPipeline(renderer, scene, camera, {
            bloom: QUALITY.bloom,
        });
        disposables.push(pipeline);

        // Every chair in town can be sat on, unless someone is already there,
        // and so can both ends of every bench.
        town.placeBenches((x, z) => terrain.height(x, z));
        // The town's tree trunks are solid: for walking, and for the camera.
        for (const tree of woods.trunks) {
            const r = tree.radius;
            const corners = [
                [tree.x - r, tree.z - r],
                [tree.x + r, tree.z - r],
                [tree.x + r, tree.z + r],
                [tree.x - r, tree.z + r],
            ];
            corners.forEach(([ax, az], i) => {
                const [bx, bz] = corners[(i + 1) % 4];
                collider.add(ax, az, bx, bz);
            });
        }
        const seats = [
            ...terrace.chairs.map((chair) => ({
                x: chair.x,
                y: chair.y,
                z: chair.z,
                // The back of a chair faces away from its table; a sitter faces the table.
                heading: chair.turn + Math.PI,
                kind: "table" as const,
            })),
            ...town.benches.flatMap((bench) =>
                [-0.42, 0.42].map((side) => ({
                    x: bench.x + Math.cos(bench.turn) * side,
                    y: bench.y,
                    z: bench.z - Math.sin(bench.turn) * side,
                    heading: bench.turn,
                    kind: "bench" as const,
                }))
            ),
        ];
        const spot = (x: number, z: number) =>
            `${Math.round(x * 10)},${Math.round(z * 10)}`;
        const townsfolkSeats = new Set(
            [
                ...terrace.people.seated,
                ...cafes.seated.slice(0, QUALITY.seated),
            ].map((seat) => spot(seat.x, seat.z))
        );
        let peerSeats: Array<{ x: number; z: number }> = [];
        const controls = createControls({
            canvas: options.canvas,
            camera,
            terrain,
            collider,
            easel: EASEL,
            walkRadius: WALK_RADIUS,
            seats,
            floor: (x, z) => floorAt(cafePlan, x, z),
            ceiling: (x, z) => ceilingAt(cafePlan, x, z),
            taken: (seat) =>
                townsfolkSeats.has(spot(seat.x, seat.z)) ||
                peerSeats.some(
                    (peer) =>
                        Math.hypot(peer.x - seat.x, peer.z - seat.z) < 0.35
                ),
            onEasel: (active) => options.onEasel?.(active),
            onPrompt: (prompt) => options.onPrompt?.(prompt),
        });
        disposables.push(controls);
        showEasel = (active) => controls.showEasel(active);
        // "E Sit down" floats over the chair itself; clicking it works too.
        const seatPrompt = createSeatPrompt(scene);
        disposables.push(seatPrompt);
        let talkOffer: Townsperson | null = null;
        let nearIds = "";
        /** The townsperson turned to the visitor, and where they stand. */
        let attending: Townsperson | null = null;
        // A click, not the end of a drag, on the sign does what E does.
        let pressedAt: { x: number; y: number } | null = null;
        const onPress = (event: PointerEvent) =>
            (pressedAt = { x: event.clientX, y: event.clientY });
        const onClick = (event: MouseEvent) => {
            const still =
                pressedAt &&
                Math.hypot(
                    event.clientX - pressedAt.x,
                    event.clientY - pressedAt.y
                ) < 6;
            if (!still) return;
            // At the easel, a click steps into the painting (as a drag does).
            if (controls.easelActive) controls.showEasel(false);
            else if (seatPrompt.hit(event, camera, options.canvas)) {
                if (talkOffer) options.onTalk?.(talkOffer);
                else controls.interact();
            }
        };
        // T talks with the nearest townsperson in reach.
        const onKey = (event: KeyboardEvent) => {
            if (event.code !== "KeyT" || event.repeat || !talkOffer) return;
            const target = event.target as HTMLElement | null;
            if (target?.closest?.("input, textarea, [contenteditable]")) return;
            event.preventDefault();
            options.onTalk?.(talkOffer);
        };
        window.addEventListener("keydown", onKey);
        disposables.push({
            dispose: () => window.removeEventListener("keydown", onKey),
        });
        options.canvas.addEventListener("pointerdown", onPress);
        options.canvas.addEventListener("click", onClick);
        disposables.push({
            dispose: () => {
                options.canvas.removeEventListener("pointerdown", onPress);
                options.canvas.removeEventListener("click", onClick);
            },
        });
        interact = () => controls.interact();
        attend = (id, on) => {
            if (attending && (attending.id !== id || !on))
                npcs.attend(attending.id, null);
            attending = on
                ? npcs
                      .near(controls.player.x, controls.player.z, 40)
                      .find((person) => person.id === id) || null
                : null;
        };
        speak = (id, seconds) => npcs.speak(id, seconds);

        const peers = createPeers({
            scene,
            camera,
            labels: options.labels,
            paint,
            fallbackUrl: options.fallbackAvatarUrl,
            raycast: (x, z, dx, dz, far) => collider.raycast(x, z, dx, dz, far),
        });
        disposables.push(peers);
        setPeers = (players) => peers.receive(players);

        const npcs = createNpcs({
            scene,
            camera,
            paint,
            geo,
            terrain,
            collider,
            baseUrl: options.dataUrl.replace(/[^/]+$/, "npcs"),
            count: QUALITY.npcs,
            fallbackUrl: options.fallbackAvatarUrl,
            seated: [
                ...terrace.people.seated,
                ...cafes.seated.slice(0, QUALITY.seated),
            ],
            standing: [...terrace.people.standing, ...cafes.standing],
        });
        disposables.push(npcs);

        let avatar: Avatar | null = null;
        let avatarUrl = "";
        /** Settles once the body last asked for is in (or failed). */
        let avatarLoading: Promise<void> = Promise.resolve();
        setAvatar = (url) => {
            if (!url || url === avatarUrl) return;
            avatarUrl = url;
            avatarLoading = createLobbyBody(
                url,
                options.fallbackAvatarUrl,
                paint
            )
                .then((next) => {
                    if (disposed || avatarUrl !== url) return next.dispose();
                    const crouched = avatar?.travelPose === "crouched";
                    avatar?.dispose();
                    avatar = next;
                    // A new body starts standing; it sits on the next frame if need be.
                    if (crouched) next.crouch();
                    scene.add(next.root);
                })
                .catch((error) =>
                    console.warn("[cafe-terrace] avatar:", error?.message)
                );
        };
        arrive = async (view) => {
            // The body the page asked for last, however many swaps that takes.
            for (let tries = 0; tries < 4; tries++) {
                const loading = avatarLoading;
                await loading;
                if (loading === avatarLoading) break;
            }
            if (disposed) return;
            const heading = controls.arrive(view);
            if (avatar) {
                avatar.root.rotation.y = heading;
                if (view) avatar.crouch();
            }
            // One drawn frame of the new picture before the lobby lets go.
            const drawn = frames;
            const started = performance.now();
            while (
                !disposed &&
                frames < drawn + 2 &&
                performance.now() - started < 1500
            )
                await new Promise((resolve) => requestAnimationFrame(resolve));
        };
        standUp = () => {
            const seconds = avatar?.standUp() ?? 0;
            controls.release(seconds * 0.5);
        };
        departureView = () => {
            const player = controls.player;
            const feet = new THREE.Vector3(player.x, bodyY, player.z);
            const offset = camera.position.clone().sub(feet);
            const target = camera
                .getWorldDirection(new THREE.Vector3())
                .multiplyScalar(Math.max(1, offset.length()))
                .add(offset);
            return readLobbyTravelView({
                cameraOffset: offset,
                cameraTargetOffset: target,
                avatarRotation: player.heading,
                avatarLift: 0,
                avatarTravelPose: "idle",
                avatarHeight: avatar?.height ?? 1.8,
                cameraMode: "third-person",
                fov: camera.fov,
            });
        };
        setAvatar(wantedAvatar || options.fallbackAvatarUrl);

        const resize = () => {
            const width = options.canvas.clientWidth || window.innerWidth;
            const height = options.canvas.clientHeight || window.innerHeight;
            renderer.setPixelRatio(
                Math.min(window.devicePixelRatio || 1, QUALITY.ratio)
            );
            renderer.setSize(width, height, false);
            controls.resize(width / height);
        };
        resize();
        window.addEventListener("resize", resize);
        disposables.push({
            dispose: () => window.removeEventListener("resize", resize),
        });

        // Compile every pipeline before the first frame so arrival never hitches.
        controls.update(0);
        await renderer.compileAsync(scene, camera).catch(() => {});
        if (disposed) return;
        progress(0.85);

        let lastPose = 0;
        let bodyY = 0;
        const lookAt = new THREE.Vector3();
        let lastSent = "";
        let first: (() => void) | null = null;
        const firstFrame = new Promise<void>((resolve) => (first = resolve));
        renderer.setAnimationLoop(() => {
            if (disposed || paused) return;
            const dt = Math.min(clock.getDelta(), 0.1);
            const started = performance.now();
            paint.time.value += dt;
            controls.update(dt);
            sky.group.position.copy(camera.position);
            const player = controls.player;
            if (avatar) {
                avatar.root.visible =
                    !controls.easelActive || controls.easelBlend < 0.999;
                avatar.root.rotation.y = player.heading;
                // Sitting down and getting up are blended, never snapped.
                if (player.sitBlend > 0) {
                    avatar.setSit(player.sitBlend, player.seat?.kind);
                    // Hips over the seat: 0.47 m up, plus the thickness of a person.
                    const seated = player.seat
                        ? player.seat.y + 0.56 - avatar.sitHeight
                        : player.y;
                    bodyY = player.y + (seated - player.y) * player.sitBlend;
                } else {
                    if (avatar.seated) avatar.setSit(0);
                    bodyY = player.y;
                    const motion = controls.motion;
                    avatar.update(dt, {
                        anim: player.anim,
                        speed: player.speed,
                        // The lobby's own controller, fed as the lobby feeds it.
                        motion: {
                            speed: player.speed,
                            stopping: !motion.asking,
                            restConfirmed: true,
                            stopDistance: motion.asking
                                ? undefined
                                : player.speed / 28,
                            grounded: controls.air <= 0,
                            height: controls.air,
                            verticalVelocity: motion.verticalVelocity,
                            jumpCount: motion.jumpCount,
                            turnRate: motion.turnRate,
                            headingError: motion.headingError,
                            turnIntent: motion.headingError,
                        },
                    });
                }
                avatar.root.position.set(player.x, bodyY, player.z);
            } else bodyY = player.y;
            if (frames % 10 === 0) peerSeats = peers.seated();
            peers.update(dt);
            npcs.update(dt);
            terrace.update(dt, camera);
            town.update(camera);
            woods.update(camera);
            // Whoever the visitor talks with follows them with their eyes,
            // until they walk off.
            if (attending) {
                if (
                    Math.hypot(attending.x - player.x, attending.z - player.z) >
                    6
                ) {
                    npcs.attend(attending.id, null);
                    attending = null;
                } else
                    npcs.attend(
                        attending.id,
                        lookAt.set(player.x, bodyY + 1.55, player.z)
                    );
            }
            // Someone to talk with, when no chair is on offer.
            if (frames % 6 === 0) {
                const near = npcs.near(player.x, player.z, TALK_LIST);
                const ids = near.map((person) => person.id).join();
                if (ids !== nearIds) {
                    nearIds = ids;
                    options.onTownsfolk?.(near);
                }
                const closest = near[0];
                talkOffer =
                    closest &&
                    !controls.prompt &&
                    !controls.easelActive &&
                    Math.hypot(closest.x - player.x, closest.z - player.z) <
                        TALK_REACH
                        ? closest
                        : null;
            }
            seatPrompt.update(
                controls.prompt ||
                    (talkOffer && {
                        kind: "talk",
                        seat: talkOffer,
                        label: `Talk to ${talkOffer.persona.name}`,
                    }),
                camera
            );
            paint.atEasel.value = controls.easelBlend;
            pipeline.render(controls.stillness, controls.easelBlend);
            // QA only: draw the scene extra times to measure its GPU cost. (The
            // pipeline's scene pass runs once per frame however often it is
            // asked, so the extra draws go straight to the renderer.)
            for (let i = 1; i < (debug?.repeat || 1); i++)
                renderer.render(scene, camera);
            frames++;
            frameMs += (performance.now() - started - frameMs) * 0.05;
            if (first) {
                first();
                first = null;
            }
            const now = performance.now();
            if (now - lastPose >= 100) {
                lastPose = now;
                const pose = {
                    x: +player.x.toFixed(2),
                    y: +bodyY.toFixed(2),
                    z: +player.z.toFixed(2),
                    h: +player.heading.toFixed(3),
                    a: player.anim,
                };
                const key = JSON.stringify(pose);
                if (key !== lastSent) {
                    lastSent = key;
                    options.onPose?.(pose);
                }
            }
        });
        await firstFrame;
        counts = {
            buildings: geo.buildings.length,
            townTriangles: town.triangles,
            trees: woods.count,
            treeTriangles: Math.round(woods.triangles),
            lamps: geo.lamps.length,
            ...town.counts,
            backend: (renderer.backend as any).isWebGPUBackend
                ? "webgpu"
                : "webgl2",
        };
        debug = {
            scene,
            camera,
            controls,
            renderer,
            terrain,
            pipeline,
            geo,
            ANIM,
            npcs,
            peers,
            cafePlan,
            collider,
        };
        (window as any).__cafeTerrace = debug;
        progress(1);
    })();

    return {
        ready,
        setPeers: (players) => setPeers(players),
        setAvatar: (url) => setAvatar(url),
        showEasel: (active) => showEasel(active),
        interact: () => interact(),
        attend: (id, on) => attend(id, on),
        speak: (id, seconds) => speak(id, seconds),
        arrive: (view) => ready.then(() => arrive(view)),
        standUp: () => standUp(),
        departureView: () => departureView(),
        setPaused(value) {
            paused = value;
            if (!value) clock.getDelta();
        },
        stats() {
            const info: any = renderer.info;
            return {
                ...counts,
                frames,
                cpuMs: +frameMs.toFixed(2),
                drawCalls: info.render?.drawCalls ?? 0,
                triangles: info.render?.triangles ?? 0,
            };
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            renderer.setAnimationLoop(null);
            disposables.forEach((item) => item.dispose());
            if ((window as any).__cafeTerrace === debug)
                delete (window as any).__cafeTerrace;
            renderer.dispose();
        },
    };
}
