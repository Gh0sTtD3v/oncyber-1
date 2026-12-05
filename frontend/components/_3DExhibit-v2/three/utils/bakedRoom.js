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
    mix,
    normalMap,
    pmremTexture,
    reflectVector,
    texture,
    textureBicubicLevel,
    uv,
    vec2,
    vec3,
} from 'three/tsl'

import { METER_AVATAR_SIZE } from './avatarHeight'

const SAFE_SLUG = /^[a-z0-9-]{1,64}$/

/** Where the generated rooms are served from. */
const SLOT_UNITS_PER_METRE = 100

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
    const room = await response.json()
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
        // Built in metres: avatars stand at a person's height.
        avatarSize: METER_AVATAR_SIZE,
        user_height: 2.3,
        scale: 1,
        // Slots are unit quads scaled to the work's size in metres.
        placeholderSize: [1, 1, 0.04],
        // A work's width is data.size / artworkScale: hangOnSlots sets size
        // in centimetres so works come out in metres.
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
 * @param { number[] } size slot width and height in metres
 */
function fitToSlot(data, [slotWidth, slotHeight]) {
    const [w, h] = data.dimensions || data.videoDimensions || [1, 1]
    const aspect = w > 0 && h > 0 ? h / w : 1
    const width = Math.min(slotWidth, slotHeight / aspect)
    const units = SLOT_UNITS_PER_METRE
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

    /** @param { any } def */
    const surface = (def = {}) => {
        const material = def.coat
            ? new MeshPhysicalNodeMaterial({ clearcoat: def.coat, clearcoatRoughness: def.coatRoughness ?? 0.15 })
            : new MeshStandardNodeMaterial()
        const entry = detail && layer(def.layer, 'color') ? library[def.layer] : null
        const metal = def.metallic ?? 0
        let albedo
        /** @type { any } */
        let roughness = tslFloat(def.roughness ?? 0.7)
        if (entry) {
            const detailUv = uv(0).div(vec2(entry.tile[0], entry.tile[1]))
            const sample = texture(layer(def.layer, 'color'), detailUv).rgb
            albedo = def.color
                ? // Keep the texture's variation, take the room's colour.
                  color(new Color(def.color)).mul(mix(vec3(1), sample.div(vec3(...entry.mean)), tslFloat(def.contrast ?? 1)))
                : sample.mul(def.brightness ?? 1)
            roughness = texture(layer(def.layer, 'rough') || layer(def.layer, 'color'), detailUv)
                .r.mul((def.roughness ?? entry.roughness) / Math.max(entry.roughness, 0.05))
                .clamp(0.03, 1)
            if (entry.normal && layer(def.layer, 'normal')) {
                material.normalNode = normalMap(texture(layer(def.layer, 'normal'), detailUv), vec2(def.normal ?? 1))
            }
        } else {
            // Phones: the layer's average colour stands in for its texture.
            const mean = library[def.layer]?.mean
            albedo = def.color ? color(new Color(def.color)) : mean ? vec3(mean[0], mean[1], mean[2]) : vec3(0.5)
        }
        const packed = textureBicubicLevel(texture(lightmap, uv(1)), tslFloat(0))
        const baked = packed.rgb.mul(packed.a).mul(range)
        if (probe) {
            material.envNode = pmremTexture(
                probe,
                getParallaxCorrectNormal(reflectVector, vec3(size.x, size.y, size.z), vec3(centre.x, centre.y, centre.z)).add(
                    vec3(centre.x - eye.x, centre.y - eye.y, centre.z - eye.z)
                )
            )
        }
        // Diffuse = colour x baked light, as emission so no light adds twice;
        // the standard model adds only the probe's reflection on top.
        material.colorNode = albedo.mul(metal)
        material.metalnessNode = tslFloat(metal)
        material.roughnessNode = roughness
        material.emissiveNode = graded(albedo.mul(baked).mul(1 - metal))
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
