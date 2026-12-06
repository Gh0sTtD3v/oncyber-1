jest.mock('three/webgpu', () => ({}))
jest.mock('three/tsl', () => ({}))

import { bakedRoomSlug, decodeRgbm, hangOnSlots, withBakedRoom, roomInUnits, UNITS_PER_METRE } from './bakedRoom'

describe('bakedRoomSlug', () => {
    it('reads a plain slug', () => {
        expect(bakedRoomSlug('?genroom=sage-hall')).toBe('sage-hall')
    })
    it('refuses paths and other characters', () => {
        expect(bakedRoomSlug('?genroom=../secrets')).toBeNull()
        expect(bakedRoomSlug('?genroom=https://example.com/x')).toBeNull()
        expect(bakedRoomSlug('')).toBeNull()
    })
})

describe('withBakedRoom', () => {
    const room = { base: '/generated-rooms/sage-hall', spawn: { x: 1, z: 6.6, yaw: 90 } }
    const result = withBakedRoom(
        { slug: 'classic', path: 'old.glb', skins: { a: {} }, paths: { low_compressed: 'old.ktx.glb' }, far: 5000 },
        room
    )
    it('loads only the generated model', () => {
        expect(result.path).toBe('/generated-rooms/sage-hall/room.glb')
        expect(result.paths).toEqual({ high: '/generated-rooms/sage-hall/room.glb' })
        expect(result.skins).toEqual({})
    })
    it('asks for a rebuilt model by its version', () => {
        expect(withBakedRoom({}, { ...room, version: 7 }).path).toBe('/generated-rooms/sage-hall/room.glb?v=7')
    })
    it('spawns where the room says', () => {
        expect(result.initialPlayerPosition).toEqual({ x: 1, y: 0, z: 6.6 })
        expect(result.initialPlayerRotation.y).toBeCloseTo(Math.PI / 2)
    })
    it('keeps the room for the loader', () => {
        expect(result.bakedRoom).toBe(room)
        expect(result.version).toBe(2)
    })
    it('leaves visitors at their usual size', () => {
        expect(withBakedRoom({ avatarSize: 0.3 }, room).avatarSize).toBeUndefined()
    })
})

describe('roomInUnits', () => {
    const metres = {
        name: 'Rose wing',
        spawn: { x: 1, z: 2.5, yaw: 90 },
        slots: [{ position: [-4.5, 1.5, -10], yaw: 0, size: [1.3, 1.5] }],
        probe: { low: [-8, 0, -10], high: [8, 3.4, 10], eye: [0, 1.6, 5] },
        exposure: 0.62,
    }
    const room = roomInUnits(metres)
    it('makes a metre 1.9 units', () => {
        const k = UNITS_PER_METRE
        expect(k).toBe(1.9)
        expect(room.units).toBe(k)
        expect(room.spawn).toEqual({ x: k, z: 2.5 * k, yaw: 90 })
        expect(room.slots[0].position).toEqual([-4.5 * k, 1.5 * k, -10 * k])
        expect(room.slots[0].size).toEqual([1.3 * k, 1.5 * k])
        expect(room.slots[0].yaw).toBe(0)
        expect(room.probe.high).toEqual([8 * k, 3.4 * k, 10 * k])
        expect(room.probe.eye).toEqual([0, 1.6 * k, 5 * k])
    })
    it('keeps everything that is not a length', () => {
        expect(room.exposure).toBe(0.62)
        expect(room.name).toBe('Rose wing')
        expect(metres.spawn.z).toBe(2.5)
    })
    it('copes with a room that names no spawn or probe', () => {
        expect(roomInUnits({ slots: [] })).toEqual({ slots: [], units: UNITS_PER_METRE, spawn: undefined, probe: undefined })
    })
})

describe('decodeRgbm', () => {
    it('decodes RGBM and flips rows', () => {
        // 1 x 2: top row half white at full range, bottom row black
        const data = new Uint8ClampedArray([255, 255, 255, 128, 0, 0, 0, 255])
        const out = decodeRgbm({ data, width: 1, height: 2 }, 16)
        expect(out[0]).toBe(0)
        expect(out[4]).toBeCloseTo((128 / 255) * 16)
        expect(out[7]).toBe(1)
    })
})

describe('hangOnSlots', () => {
    const slots = [
        { position: [1, 1.6, -5], yaw: 0, size: [1.3, 1.3] },
        { position: [-5, 1.6, 0], yaw: Math.PI / 2, size: [1.3, 1.3] },
    ]
    const artworks = {
        a: { data: { mime_type: 'image/png', scale: 3, dimensions: [2000, 1000] }, position: { x: 40, y: 2, z: 9 } },
        t: { data: { mime_type: 'cyber/text', text: 'hi' }, position: { x: 0, y: 0, z: 0 } },
        b: { data: { mime_type: 'video/mp4', videoDimensions: [500, 1000], metric: 'inch' }, position: { x: 0, y: 0, z: 0 } },
        c: { data: { mime_type: 'image/jpeg' }, position: { x: 0, y: 0, z: 0 } },
    }
    const hung = hangOnSlots(artworks, slots)
    it('hangs flat works in order on the slots', () => {
        expect(Object.keys(hung)).toEqual(['a', 'b'])
        expect(hung.a.position).toEqual({ x: 1, y: 1.6, z: -5 })
        expect(hung.b.rotation._y).toBeCloseTo(Math.PI / 2)
    })
    it('fits each work inside its slot in metres', () => {
        // Wide: the slot's width. Tall: the slot's height.
        expect(hung.a.data.size).toBe(130)
        expect(hung.a.data.dimensions).toEqual([130, 65])
        expect(hung.b.data.size).toBe(65)
        expect(hung.b.data.metric).toBeUndefined()
        expect(hung.a.data.scale).toBe(1)
        expect(withBakedRoom({}, { base: '/x' }).artworkScale).toBe(100)
    })
    it('leaves the saved works alone', () => {
        expect(artworks.a.position.x).toBe(40)
    })
})
