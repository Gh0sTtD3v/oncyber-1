import {
    BackSide,
    Mesh,
    NodeMaterial,
    SphereGeometry,
    type Camera,
    type Material,
    type Object3D,
} from "three/webgpu";
import {
    abs,
    acos,
    asin,
    atan,
    clamp,
    color,
    dot,
    exp,
    float as tslFloat,
    floor,
    fract,
    max,
    mix,
    mx_fractal_noise_float,
    mx_noise_float,
    mx_worley_noise_float,
    normalize,
    positionLocal,
    sin,
    smoothstep,
    step,
    uniform,
    vec3,
} from "three/tsl";
import { skyClipPosition } from "@components/_3DExhibit-v2/three/factory/background/materials/skyPosition";
import { RenderDemand } from "@components/_3DExhibit-v2/three/utils/renderDemand";

/**
 * Kongtopia's night sky, drawn by a shader instead of its 2048 px image:
 * black overhead, a purple haze toward the horizon, clustered stars, a pink
 * nebula with a small blue cluster beside it, and a neon skyline with a warm
 * glow along the horizon. Colours and heights were measured on the image;
 * the buildings themselves are made up, column by column, from hashes.
 * It is sharp at any zoom and its stars twinkle.
 */

const DEGREES = 180 / Math.PI;

/** A direction for a point of the sky image (u across, elevation up). */
export function skyImageDirection(u: number, elevationDegrees: number) {
    const azimuth = u * 2 * Math.PI;
    const elevation = elevationDegrees / DEGREES;
    // the engine's sky sphere: x = -cos, z = -sin (its scale.z is -1)
    return [
        -Math.cos(azimuth) * Math.cos(elevation),
        Math.sin(elevation),
        -Math.sin(azimuth) * Math.cos(elevation),
    ] as const;
}

/** Where the image has its nebula and the blue cluster next to it. */
const NEBULA = skyImageDirection(0.275, 47);
const CLUSTER = skyImageDirection(0.406, 55);

const squared = (n: any) => n.mul(n);

const hash = (n: any, seed: number) =>
    fract(sin(n.mul(127.1).add(seed * 311.7)).mul(43758.5453));

/** Angle between the view direction and a fixed one (radians). */
const angleTo = (direction: any, target: readonly [number, number, number]) =>
    acos(clamp(dot(direction, vec3(...target)), -1, 1));

/**
 * One row of buildings: `columns` lots around the horizon, each with its own
 * height, width, tint and lit windows. Returns the light it adds (rgb) and
 * how much of the sky behind it is covered (a).
 */
function buildings(
    u: any,
    elevation: any,
    {
        columns,
        height,
        seed,
        brightness,
    }: { columns: number; height: number; seed: number; brightness: number }
) {
    const lot = u.mul(columns);
    const id = floor(lot);
    const across = fract(lot);
    const tall = hash(id, seed);
    // a few lots stay low so the row has gaps
    const top = tslFloat(height)
        .mul(tall.mul(tall).mul(0.8).add(0.2))
        .mul(mix(0.35, 1, step(0.22, hash(id, seed + 1))));
    const width = hash(id, seed + 2)
        .mul(0.5)
        .add(0.28);
    const inside = smoothstep(
        width.mul(0.5),
        width.mul(0.5).sub(0.04),
        abs(across.sub(0.5))
    )
        .mul(smoothstep(top, top.sub(0.25), elevation))
        .mul(step(0, elevation));

    const pick = hash(id, seed + 3);
    const tint = mix(
        mix(color(0x35c8e6), color(0x466ef0), smoothstep(0.15, 0.35, pick)),
        mix(color(0xdc46c8), color(0xff9650), smoothstep(0.75, 0.95, pick)),
        smoothstep(0.45, 0.6, pick)
    );
    const rise = clamp(elevation.div(top), 0, 1);
    // warm at street level, the building's own colour above
    const body = mix(color(0xff8a70), tint, smoothstep(0, 0.35, rise)).mul(
        mix(0.55, 0.2, rise)
    );
    const windowsAcross = floor(across.mul(11));
    const floors = floor(elevation.mul(6.5));
    const lit = step(
        0.58,
        hash(id.mul(17).add(windowsAcross).add(floors.mul(31)), seed + 4)
    );
    const window = lit.mul(
        mix(tint, color(0xffd9a0), hash(floors.add(id), seed + 5))
    );
    return {
        light: body.add(window.mul(0.75)).mul(inside).mul(brightness),
        cover: inside,
    };
}

export function createNeonSkyMaterial(): NodeMaterial & {
    skyTime: { value: number };
} {
    const time = uniform(0);
    const direction = normalize(positionLocal);
    const elevation = asin(clamp(direction.y, -1, 1)).mul(DEGREES);
    // the image's u: 0 to 1 around the horizon
    const u = fract(
        atan(direction.z.negate(), direction.x.negate())
            .div(2 * Math.PI)
            .add(1)
    );

    // black overhead and underfoot, purple between
    const body = smoothstep(72, 22, elevation).mul(
        smoothstep(-62, -6, elevation)
    );
    const purple = color(0x260a3c).mul(body);
    const haze = color(0x0d0518).mul(smoothstep(16, 1, abs(elevation)));
    const glow = color(0x784763).mul(exp(squared(elevation.div(1.4)).negate()));

    // stars: points scattered in space, gathered into loose clusters
    const starPoint = direction.mul(38);
    const near = mx_worley_noise_float(starPoint);
    const cluster = smoothstep(-0.25, 0.4, mx_noise_float(direction.mul(2.6)));
    const band = smoothstep(4, 16, elevation).mul(
        smoothstep(78, 52, elevation)
    );
    const cell = floor(starPoint);
    const starId = cell.x.add(cell.y.mul(57)).add(cell.z.mul(113));
    const twinkle = sin(time.mul(hash(starId, 1).mul(2).add(0.6)).add(starId))
        .mul(0.3)
        .add(0.7);
    const starTint = mix(color(0xffd0f0), color(0xd8e4ff), hash(starId, 2));
    const stars = starTint
        .mul(smoothstep(0.11, 0.02, near))
        .mul(hash(starId, 3).mul(0.7).add(0.3))
        .mul(cluster)
        .mul(band)
        .mul(twinkle)
        .mul(2.6);

    // the nebula: a soft cloud with a bright core, and its blue neighbour
    const toNebula = angleTo(direction, NEBULA);
    const cloud = mx_fractal_noise_float(direction.mul(7), 4, 2, 0.55)
        .mul(0.5)
        .add(0.5);
    const nebula = mix(color(0x6a1a8a), color(0xff7ad0), cloud)
        .mul(smoothstep(0.27, 0.02, toNebula))
        .mul(cloud.mul(cloud).mul(1.5))
        .add(
            color(0xffe0f4)
                .mul(exp(squared(toNebula.div(0.045)).negate()))
                .mul(0.9)
        );
    const toCluster = angleTo(direction, CLUSTER);
    const blue = color(0x6a80ff)
        .mul(smoothstep(0.09, 0.0, toCluster))
        .mul(cloud.add(0.4))
        .mul(0.6);

    // the skyline: a far row, a near row, and four tall towers
    const far = buildings(u, elevation, {
        columns: 260,
        height: 6,
        seed: 11,
        brightness: 0.5,
    });
    const row = buildings(u, elevation, {
        columns: 132,
        height: 10,
        seed: 23,
        brightness: 0.85,
    });
    const towerLot = u.mul(4).add(0.44);
    const towerAcross = abs(fract(towerLot).sub(0.5));
    const towerTop = hash(floor(towerLot), 7).mul(2.5).add(14.5);
    const tower = smoothstep(0.024, 0.021, towerAcross)
        .mul(smoothstep(towerTop, towerTop.sub(0.3), elevation))
        .mul(step(0, elevation));
    const towerRise = clamp(elevation.div(towerTop), 0, 1);
    const towerLit = step(
        0.5,
        hash(
            floor(elevation.mul(7)).add(floor(towerAcross.mul(330)).mul(13)),
            9
        )
    );
    const towerLight = mix(
        color(0xff7ab8),
        color(0x46d2f0),
        smoothstep(0.02, 0.3, towerRise)
    )
        .mul(towerLit.mul(0.5).add(0.5))
        .mul(mix(0.9, 0.45, towerRise))
        .mul(tower);

    const covered = max(max(far.cover, row.cover), tower);
    const sky = purple
        .add(haze)
        .add(stars.mul(covered.oneMinus()))
        .add(nebula)
        .add(blue)
        .mul(covered.mul(0.85).oneMinus());
    const material = new NodeMaterial() as NodeMaterial & {
        skyTime: { value: number };
    };
    material.name = "NeonSkyMaterial";
    material.side = BackSide;
    material.fog = false;
    // as the painted sky: drawn with the transparent objects, behind them all
    material.transparent = true;
    material.depthWrite = false;
    material.vertexNode = skyClipPosition();
    material.colorNode = sky
        .add(far.light.mul(row.cover.oneMinus()))
        .add(row.light)
        .add(towerLight)
        .add(glow);
    material.skyTime = time;
    return material;
}

/**
 * Draws the neon sky in place of the world's sky image. `background` is what
 * BackgroundFactory.get returned: only the sharp sky sphere is replaced, and
 * the image still lights the world and colours its fog. The dome becomes the
 * sphere's child, so it follows it into mirrors and into disposal. Returns
 * whether the sky is now drawn in code.
 */
export function drawNeonSky(background: Object3D | null): boolean {
    const sphere = background as Mesh | null;
    const image = sphere?.material as Material | undefined;
    if (!sphere || image?.name !== "BackgroundSharpMaterial") return false;
    const material = createNeonSkyMaterial();
    const dome = new Mesh(new SphereGeometry(1, 48, 32), material);
    dome.name = "neonSky";
    dome.geometry.deleteAttribute("normal");
    dome.geometry.deleteAttribute("uv");
    dome.frustumCulled = false;
    dome.matrixAutoUpdate = false;
    dome.matrixWorldAutoUpdate = false;
    dome.renderOrder = sphere.renderOrder;
    const started = performance.now();
    dome.onBeforeRender = (_renderer, _scene, camera: Camera) => {
        dome.matrixWorld.copyPosition(camera.matrixWorld);
        material.skyTime.value = (performance.now() - started) / 1000;
    };
    sphere.add(dome);
    // the sphere stays (mirrors, disposal and pipeline passes see it); only
    // its own draw stops
    image.visible = false;
    RenderDemand.invalidate();
    return true;
}
