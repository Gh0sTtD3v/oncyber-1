jest.mock('three/webgpu', () => ({}))
jest.mock('three/tsl', () => ({}))

import { bakedRoomSlug, decodeRgbm, withBakedRoom } from './bakedRoom'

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
    it('spawns where the room says', () => {
        expect(result.initialPlayerPosition).toEqual({ x: 1, y: 0, z: 6.6 })
        expect(result.initialPlayerRotation.y).toBeCloseTo(Math.PI / 2)
    })
    it('keeps the room for the loader', () => {
        expect(result.bakedRoom).toBe(room)
        expect(result.version).toBe(2)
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
