jest.mock('three/webgpu', () => ({}))
jest.mock('three/tsl', () => ({}))

import { bakedRoomSlug, decodeRgbm, withBakedRoom, roomInUnits, UNITS_PER_METRE } from './bakedRoom'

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
        probe: { low: [-8, 0, -10], high: [8, 3.4, 10], eye: [0, 1.6, 5] },
        exposure: 0.62,
    }
    const room = roomInUnits(metres)
    it('makes a metre 1.9 units', () => {
        const k = UNITS_PER_METRE
        expect(k).toBe(1.9)
        expect(room.units).toBe(k)
        expect(room.spawn).toEqual({ x: k, z: 2.5 * k, yaw: 90 })
        expect(room.probe.high).toEqual([8 * k, 3.4 * k, 10 * k])
        expect(room.probe.eye).toEqual([0, 1.6 * k, 5 * k])
    })
    it('keeps everything that is not a length', () => {
        expect(room.exposure).toBe(0.62)
        expect(room.name).toBe('Rose wing')
        expect(metres.spawn.z).toBe(2.5)
    })
    it('copes with a room that names no spawn or probe', () => {
        expect(roomInUnits({})).toEqual({ units: UNITS_PER_METRE, spawn: undefined, probe: undefined })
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
