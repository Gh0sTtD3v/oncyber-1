import { capSceneTextures, gpuBytes, materialTextures } from "./capSceneTextures";

const texture = (width, height, extra = {}) => ({
    isTexture: true,
    needsUpdate: false,
    image: { width, height, close: jest.fn() },
    ...extra,
});
const sceneOf = (...materials) => ({
    traverse: (visit) => materials.forEach((material) => visit({ material })),
});
const resize = jest.fn(async (image, width, height) => ({ width, height }));

beforeEach(() => resize.mockClear());

test("a 4K texture shared by two materials is resized once, aspect kept", async () => {
    const big = texture(4096, 2048);
    const old = big.image;
    const result = await capSceneTextures(
        sceneOf({ map: big }, { emissiveMap: big }),
        1024,
        resize
    );
    expect(resize).toHaveBeenCalledTimes(1);
    expect(resize).toHaveBeenCalledWith(old, 1024, 512);
    expect(big.image).toEqual({ width: 1024, height: 512 });
    expect(big.needsUpdate).toBe(true);
    expect(old.close).toHaveBeenCalled();
    expect(result).toEqual({
        textures: 1,
        resized: 1,
        bytesBefore: gpuBytes(4096 * 2048),
        bytesAfter: gpuBytes(1024 * 512),
    });
});

test("small and compressed textures are left alone", async () => {
    const small = texture(512, 512);
    const ktx = texture(4096, 4096, { isCompressedTexture: true });
    const result = await capSceneTextures(
        sceneOf({ map: small, normalMap: ktx }),
        1024,
        resize
    );
    expect(resize).not.toHaveBeenCalled();
    expect(small.needsUpdate).toBe(false);
    expect(result.resized).toBe(0);
});

test("textures held in uniforms and in prototype getters are found", () => {
    const fromUniform = texture(2048, 2048);
    const fromGetter = texture(2048, 2048);
    class Toon {
        uniforms = { shadeMultiplyTexture: { value: fromUniform } };
        get map() {
            return fromGetter;
        }
    }
    expect(materialTextures(new Toon())).toEqual(
        expect.arrayContaining([fromUniform, fromGetter])
    );
});

test("a failed resize keeps the original image", async () => {
    const big = texture(2048, 2048);
    const old = big.image;
    jest.spyOn(console, "warn").mockImplementation(() => {});
    const result = await capSceneTextures(sceneOf({ map: big }), 1024, async () => {
        throw new Error("nope");
    });
    expect(big.image).toBe(old);
    expect(result.bytesAfter).toBe(gpuBytes(2048 * 2048));
});
