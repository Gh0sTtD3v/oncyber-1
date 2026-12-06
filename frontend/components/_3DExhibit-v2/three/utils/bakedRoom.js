// @ts-check

/**
 * Rooms with baked light (tasks/gallery-room): the room ships a lightmap
 * (RGBM PNG on the second UV set), a reflection probe (equirect RGBM PNG) and
 * a room.json that names each material's colour and tiling detail layer.
 * Diffuse light is read from the lightmap, so the room needs no lights and
 * costs the same however many works hang in it; the probe adds reflections,
 * projected onto the room's box so they sit where the lights really are.
 */

import {
    Box3,
    Color,
    DataTexture,
    EquirectangularReflectionMapping,
    FloatType,
    LinearFilter,
    LinearMipmapLinearFilter,
    LinearSRGBColorSpace,
    NoColorSpace,
    RGBAFormat,
    RepeatWrapping,
    SRGBColorSpace,
    TextureLoader,
    Vector3,
} from 'three'
import { MeshPhysicalNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu'
import {
    acesFilmicToneMapping,
    color,
    float as tslFloat, // "float" is a reserved word to the compiler: keep it renamed
    getParallaxCorrectNormal,
    luminance,
    mix,
    normalMap,
    normalView,
    normalWorld,
    normalWorldGeometry,
    pmremTexture,
    positionViewDirection,
    reflectVector,
    texture,
    textureBicubicLevel,
    uv,
    vec2,
    vec3,
    vec4,
} from 'three/tsl'

const SAFE_SLUG = /^[a-z0-9-]{1,64}$/

/** @param { number[] } rgb linear */
const brightness = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b

/**
 * How much of its surroundings a surface mirrors, for a base reflectance,
 * a roughness and the cosine to the eye (Karis's fit for prefiltered light).
 * @param { any } f0 @param { any } roughness @param { any } facing
 */
function environmentBrdf(f0, roughness, facing) {
    const r = roughness.mul(vec4(-1, -0.0275, -0.572, 0.022)).add(vec4(1, 0.0425, 1.04, -0.04))
    const a = r.x.mul(r.x).min(facing.mul(-9.28).exp2()).mul(r.x).add(r.y)
    const ab = vec2(-1.04, 1.04).mul(a).add(r.zw)
    return f0.mul(ab.x).add(ab.y)
}

/**
 * How much light a cloth's fibres send back, by the cosine to the eye.
 * @param { any } facing @param { number } roughness
 */
function sheenAmount(facing, roughness) {
    const r2 = roughness * roughness
    const inv = 1 / (roughness + 0.1)
    const a = -1.9362 + roughness * 1.0678 + r2 * 0.4573 - inv * 0.8469
    const b = -0.6014 + roughness * 0.5538 - r2 * 0.467 - inv * 0.1255
    return facing.mul(a).add(b).exp().clamp(0, 1)
}

const SLOT_UNITS_PER_METRE = 100

/**
 * Generated rooms are built in metres; Oncyber's spaces are not. A visitor
 * at the standard avatar size stands about 3.4 units to the top of the
 * head, and the follow camera (6 units back, above the head), the collision
 * capsule and the walking pace are all tuned for that figure. So the room
 * comes to the visitor: a metre is 1.9 units, which makes the standard
 * avatar a person of nearly 1.8 m next to the room's doors, works and
 * ceiling.
 */
export const UNITS_PER_METRE = 1.9

/**
 * A room description (room.json, in metres) in the engine's units.
 * @param { any } room
 * @param { number } [units]
 */
export function roomInUnits(room, units = UNITS_PER_METRE) {
    /** @param { number[] } [values] */
    const scaled = (values) => values?.map((value) => value * units)
    return {
        ...room,
        units,
        spawn: room.spawn && {
            ...room.spawn,
            x: (room.spawn.x ?? 0) * units,
            z: (room.spawn.z ?? 0) * units,
        },
        slots: room.slots?.map((/** @type { any } */ slot) => ({
            ...slot,
            position: scaled(slot.position),
            size: scaled(slot.size),
        })),
        probe: room.probe && {
            ...room.probe,
            low: scaled(room.probe.low),
            high: scaled(room.probe.high),
            eye: scaled(room.probe.eye),
        },
    }
}

/**
 * Brings the loaded model from metres into the engine's units. The sizes are
 * written into the meshes, so collision, floors and slots all read them.
 * @param { import('three').Object3D } scene
 * @param { number } units
 */
function scaleModel(scene, units) {
    if (!(units > 0) || units === 1) return
    const done = new Set()
    scene.traverse((object) => {
        if (object !== scene) object.position.multiplyScalar(units)
        const geometry = /** @type { any } */ (object).geometry
        if (geometry && !done.has(geometry)) {
            done.add(geometry)
            geometry.scale(units, units, units)
        }
    })
    scene.updateMatrixWorld(true)
}

/** Where the generated rooms are served from. */

export const BAKED_ROOMS_BASE = '/generated-rooms'

/**
 * The generated room a visit asks for with ?genroom=<slug>, or null.
 * @param { string } [search]
 */
export function bakedRoomSlug(search = typeof location !== 'undefined' ? location.search : '') {
    const value = new URLSearchParams(search).get('genroom')
    return value && SAFE_SLUG.test(value) ? value : null
}

/**
 * Fetches a generated room's description (room.json).
 * @param { string } slug
 * @param { typeof fetch } [fetcher]
 */
export async function loadBakedRoomInfo(slug, fetcher = fetch) {
    const base = `${BAKED_ROOMS_BASE}/${slug}`
    const response = await fetcher(`${base}/room.json`, { cache: 'no-cache' })
    if (!response.ok) throw new Error(`generated room ${slug}: ${response.status}`)
    const room = roomInUnits(await response.json())
    return { ...room, slug, base, library: `${BAKED_ROOMS_BASE}/library` }
}

/**
 * The destination a space opens with when it borrows a generated room: the
 * room's model, spawn and art size, nothing else of the space's own room.
 * @param { any } destination
 * @param { any } room the result of loadBakedRoomInfo
 */
export function withBakedRoom(destination, room) {
    // Models are cached by address: a rebuilt room carries a new version.
    const model = `${room.base}/room.glb${room.version ? `?v=${room.version}` : ''}`
    const spawn = room.spawn || {}
    return {
        ...destination,
        path: model,
        path_low: model,
        path_mid: model,
        path_high: model,
        paths: { high: model },
        skins: {},
        uPath: undefined,
        isFuture: false,
        type: undefined,
        version: 2,
        // The room is brought to the visitor's scale (UNITS_PER_METRE), so
        // avatars keep the size they have in every other space.
        avatarSize: undefined,
        user_height: 2.3,
        scale: 1,
        // Slots are unit quads scaled to the work's size.
        placeholderSize: [1, 1, 0.04],
        // A work's width is data.size / artworkScale: hangOnSlots sets size
        // in hundredths so works come out the slot's size.
        artworkScale: SLOT_UNITS_PER_METRE,
        initialPlayerPosition: { x: spawn.x ?? 0, y: 0, z: spawn.z ?? 0 },
        initialPlayerRotation: { x: 0, y: ((spawn.yaw ?? 0) * Math.PI) / 180, z: 0 },
        roomSpawnPosition: undefined,
        roomSpawnRotation: undefined,
        background: '#000000',
        background_type: 'color',
        enableSky: false,
        environnement_type: 'scene',
        enableReflector: false,
        enableWater: false,
        fog: { enabled: false },
        far: 200,
        bakedRoom: room,
    }
}

/**
 * Hangs a space's flat works (images, videos) on the generated room's slots,
 * in their saved order; works that are not flat, or beyond the last slot,
 * stay out. Returns a new artworks map; the saved one is not touched.
 * @param { Record<string, any> } artworks
 * @param { { position: number[], yaw: number, size: number[] }[] } slots
 */
export function hangOnSlots(artworks = {}, slots = []) {
    /** @type { Record<string, any> } */
    const out = {}
    let next = 0
    for (const [id, item] of Object.entries(artworks)) {
        const mime = String(item?.data?.mime_type || '')
        if (!item?.data || mime.startsWith('cyber/') || mime.startsWith('model/')) continue
        const slot = slots[next++]
        if (!slot) break
        const [x, y, z] = slot.position
        out[id] = {
            ...item,
            position: { x, y, z },
            rotation: { _x: 0, _y: slot.yaw, _z: 0, _order: 'XYZ' },
            scale: { x: 1, y: 1, z: 1 },
            data: fitToSlot(item.data, slot.size),
        }
    }
    return out
}

/**
 * The work's own proportions inside the slot's width and height. The engine
 * sizes a work as data.size / artworkScale wide, so size is in slot units.
 * @param { Record<string, any> } data
 * @param { number[] } size slot width and height
 */
function fitToSlot(data, [slotWidth, slotHeight]) {
    const [w, h] = data.dimensions || data.videoDimensions || [1, 1]
    const aspect = w > 0 && h > 0 ? h / w : 1
    const width = Math.min(slotWidth, slotHeight / aspect)
    const units = SLOT_UNITS_PER_METRE
    /** @type { any } */
    const fitted = {
        ...data,
        size: Math.round(width * units),
        scale: 1,
        metric: undefined,
    }
    // The loading placeholder reads dimensions / artworkScale directly.
    if (data.dimensions) {
        fitted.dimensions = [width * units, width * aspect * units]
    }
    if (data.videoDimensions) {
        fitted.videoDimensions = [width * units, width * aspect * units]
    }
    return fitted
}

/** @param { string } url */
async function loadRgbmPixels(url) {
    const response = await fetch(url)
    if (!response.ok) throw new Error(url)
    const bitmap = await createImageBitmap(await response.blob(), {
        premultiplyAlpha: 'none',
        colorSpaceConversion: 'none',
    })
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = /** @type { OffscreenCanvasRenderingContext2D } */ (canvas.getContext('2d'))
    context.drawImage(bitmap, 0, 0)
    bitmap.close()
    return context.getImageData(0, 0, canvas.width, canvas.height)
}

/**
 * RGBM bytes to linear float, rows flipped so v = 0 is the floor.
 * @param {{ data: Uint8ClampedArray, width: number, height: number }} image
 * @param { number } range
 */
export function decodeRgbm({ data, width, height }, range) {
    const out = new Float32Array(width * height * 4)
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4
            const o = ((height - 1 - y) * width + x) * 4
            const m = (data[i + 3] / 255) * range
            out[o] = (data[i] / 255) * m
            out[o + 1] = (data[i + 1] / 255) * m
            out[o + 2] = (data[i + 2] / 255) * m
            out[o + 3] = 1
        }
    }
    return out
}

/** @param { string } url @param { number } range */
async function loadProbe(url, range) {
    const image = await loadRgbmPixels(url)
    const map = new DataTexture(decodeRgbm(image, range), image.width, image.height, RGBAFormat, FloatType)
    map.colorSpace = LinearSRGBColorSpace
    map.mapping = EquirectangularReflectionMapping
    map.magFilter = map.minFilter = LinearFilter
    map.needsUpdate = true
    return map
}

/** @param { string } url */
async function loadLightmap(url) {
    // Kept as RGBM bytes on the GPU and decoded in the shader.
    const map = await new TextureLoader().loadAsync(url)
    map.flipY = false
    map.colorSpace = NoColorSpace
    map.generateMipmaps = false
    map.minFilter = map.magFilter = LinearFilter
    map.premultiplyAlpha = false
    return map
}

/**
 * Swaps the room's materials for baked ones. Resolves once every texture the
 * room needs has loaded.
 * @param { import('three').Object3D } scene the loaded glTF scene
 * @param { any } room the result of loadBakedRoomInfo
 * @param {{ detail?: boolean }} [options] detail: false skips the tiling layers (phones)
 */
export async function applyBakedRoom(scene, room, { detail = true } = {}) {
    scaleModel(scene, room.units ?? 1)
    const range = room.lightmap?.rgbm ?? 16
    const needed = new Set(
        Object.values(room.materials || {})
            .map((def) => def?.layer)
            .filter(Boolean)
    )
    const [library, lightmap, probe] = await Promise.all([
        needed.size
            ? fetch(`${room.library}/library.json`).then((r) => (r.ok ? r.json() : {}))
            : {},
        loadLightmap(`${room.base}/${room.lightmap?.file || 'light.rgbm.png'}`),
        loadProbe(`${room.base}/probe.rgbm.png`, range).catch(() => null),
    ])

    // Every detail layer the room uses, loaded before any material is built.
    const loader = new TextureLoader()
    /** @type { Map<string, import('three').Texture> } */
    const layers = new Map()
    await Promise.all(
        [...needed]
            .filter((id) => detail && library[id])
            .flatMap((id) =>
                /** @type { const } */ (['color', 'normal', 'rough']).map(async (kind) => {
                    const map = await loader.loadAsync(`${room.library}/${id}.${kind}.jpg`).catch(() => null)
                    if (!map) return
                    map.wrapS = map.wrapT = RepeatWrapping
                    map.colorSpace = kind === 'color' ? SRGBColorSpace : NoColorSpace
                    map.minFilter = LinearMipmapLinearFilter
                    map.anisotropy = 8
                    layers.set(`${id}.${kind}`, map)
                })
            )
    )
    /** @param { string } id @param { string } kind */
    const layer = (id, kind) => layers.get(`${id}.${kind}`)

    const box = new Box3(new Vector3(...room.probe.low), new Vector3(...room.probe.high))
    const size = box.getSize(new Vector3())
    const centre = box.getCenter(new Vector3())
    const eye = new Vector3(...room.probe.eye)
    const exposure = room.exposure ?? 1

    /**
     * The room was graded with filmic tone mapping and the engine has none,
     * so the curve is applied to the baked light itself. (An outputNode would
     * be simpler, but the engine's output stage drops it on bright surfaces.)
     */
    const graded = (light) => acesFilmicToneMapping(light, tslFloat(exposure))

    /**
     * One surface: its colour times the baked light, plus a little of the
     * probe. A painted wall reflects a few percent of what a standard
     * material does (`specular`, 0.5 = standard), and blurs it; that calm is
     * most of what makes a baked room read as real.
     * @param { any } def
     */
    const surface = (def = {}) => {
        const material = new MeshPhysicalNodeMaterial()
        if (def.coat) {
            material.clearcoat = def.coat
            material.clearcoatRoughness = def.coatRoughness ?? 0.15
        }
        const entry = detail && layer(def.layer, 'color') ? library[def.layer] : null
        const metal = def.metallic ?? 0
        const mean = library[def.layer]?.mean
        const base = def.color ? color(new Color(def.color)) : mean ? vec3(mean[0], mean[1], mean[2]) : vec3(0.5)
        /** @type { any } */
        let albedo = base
        /** @type { any } */
        let roughness = tslFloat(def.roughness ?? entry?.roughness ?? 0.7)
        if (entry) {
            const detailUv = uv(0).div(vec2(entry.tile[0], entry.tile[1]).mul(def.scale ?? 1))
            const sample = texture(layer(def.layer, 'color'), detailUv).rgb
            if (def.color) {
                // The layer only nudges brightness round the room's colour,
                // so the surface keeps the colour the light was baked with.
                const ratio = luminance(sample)
                    .div(Math.max(brightness(entry.mean), 1e-4))
                    .clamp(0.6, 1.4)
                albedo = base.mul(mix(tslFloat(1), ratio, (def.contrast ?? 0.5) * 0.45))
            } else {
                albedo = sample.mul(def.brightness ?? 1)
            }
            const rough = layer(def.layer, 'rough')
            if (rough) {
                const ratio = texture(rough, detailUv)
                    .r.div(Math.max(entry.roughness, 0.05))
                    .clamp(0, 3)
                roughness = roughness.mul(mix(tslFloat(1), ratio, def.roughContrast ?? (def.color ? 0.1 : 1))).clamp(0.03, 1)
            }
            const bump = def.normal ?? (def.color ? 0 : 1)
            if (bump > 0 && entry.normal && layer(def.layer, 'normal')) {
                material.normalNode = normalMap(texture(layer(def.layer, 'normal'), detailUv), vec2(bump))
            }
        }
        const packed = textureBicubicLevel(texture(lightmap, uv(1)), tslFloat(0))
        /** @type { any } */
        let baked = packed.rgb.mul(packed.a).mul(range)
        if (material.normalNode) {
            // A bumped surface catches a little more or less of the light
            // from above than the flat one the bake saw.
            baked = baked.mul(
                tslFloat(0.8)
                    .add(normalWorld.y.mul(0.2))
                    .div(tslFloat(0.8).add(normalWorldGeometry.y.mul(0.2)))
                    .clamp(0.7, 1.3)
            )
        }
        // Everything below is this file's own light sum, written to
        // emission: the material itself adds nothing (but a clear coat).
        const facing = normalView.dot(positionViewDirection).clamp(0, 1)
        const level = def.specular ?? 0.5
        const reflects = probe && (level > 0 || metal > 0)
        /** @type { any } */
        let diffuse = albedo.mul(baked).mul(1 - metal)
        /** @type { any } */
        let total = diffuse
        if (reflects) {
            // A painted wall mirrors under one percent head on, yet every
            // surface turns into a soft mirror at a glancing angle. That
            // veil of the room's own light keeps a one-colour room from
            // looking flat. Paint and cloth blur what they reflect; only
            // metal is sharp.
            const f0 = mix(vec3(0.04 * level * 2), albedo, metal)
            const amount = environmentBrdf(f0, roughness, facing)
            const blur = metal ? roughness : roughness.max(0.55)
            const reflection = pmremTexture(
                probe,
                getParallaxCorrectNormal(reflectVector, vec3(size.x, size.y, size.z), vec3(centre.x, centre.y, centre.z)).add(
                    vec3(centre.x - eye.x, centre.y - eye.y, centre.z - eye.z)
                ),
                blur
            ).rgb
            if (!metal) diffuse = diffuse.mul(amount.g.oneMinus())
            total = diffuse.add(amount.mul(reflection))
        }
        if (def.sheen) {
            // Cloth: fibres catch light at glancing angles and glow a
            // little in the surface's own hue.
            const tint = mix(vec3(1), base.div(luminance(base).max(1e-3)), 0.55).mul(base).mul(2.2).add(0.02)
            total = total.add(
                tint
                    .mul(sheenAmount(facing, def.sheenRoughness ?? 0.5))
                    .mul(baked)
                    .mul(def.sheen)
            )
        }
        material.colorNode = vec3(0)
        material.metalnessNode = tslFloat(0)
        material.roughnessNode = tslFloat(1)
        material.specularIntensityNode = tslFloat(0)
        material.envNode = def.coat && probe ? pmremTexture(probe, reflectVector) : vec3(0)
        material.emissiveNode = graded(total)
        material.name = def.name || ''
        return material
    }

    /** @param { any } def */
    const lightSurface = (def = {}) => {
        const material = new MeshStandardNodeMaterial()
        const [r, g, b] = def.emission || [1, 1, 1]
        material.colorNode = vec3(0)
        material.roughnessNode = tslFloat(1)
        material.emissiveNode = graded(vec3(r, g, b).mul(def.strength ?? 8))
        return material
    }

    /** @type { Map<string, import('three').Material> } */
    const made = new Map()
    scene.traverse((object) => {
        const mesh = /** @type { import('three').Mesh } */ (object)
        if (!mesh.isMesh || Array.isArray(mesh.material)) return
        const key = mesh.material?.name
        const def = room.materials?.[key]
        if (!def) return
        let material = made.get(key)
        if (!material) {
            material = def.emission ? lightSurface(def) : surface(def)
            // Keep the file's sidedness: ceiling panels face up, seen from below.
            material.side = mesh.material.side
            made.set(key, material)
        }
        mesh.material = material
    })

    return { probe, lightmap }
}
