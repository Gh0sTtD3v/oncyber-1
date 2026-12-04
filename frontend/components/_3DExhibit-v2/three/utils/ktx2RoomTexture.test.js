import {
    CompressedTexture,
    RepeatWrapping,
    SRGBColorSpace,
    Texture,
} from "three";
import { isEncodedKtx2, transcodeRoomTexture } from "./ktx2RoomTexture";

const donor = () => {
    const texture = new Texture({
        width: 2048,
        height: 2048,
        ktx2: true,
        encodedBlob: { arrayBuffer: async () => new ArrayBuffer(8) },
    });
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.colorSpace = SRGBColorSpace;
    texture.repeat.set(4, 2);
    texture.userData = { roomTextureUpgradeLowSize: [1024, 1024] };
    return texture;
};

test("a KTX2 donor texture becomes a compressed texture with the binding's sampler", async () => {
    const texture = donor();
    expect(isEncodedKtx2(texture)).toBe(true);
    expect(isEncodedKtx2(new Texture({ width: 1, height: 1 }))).toBe(false);
    const parse = jest.fn((buffer, onLoad) => {
        const out = new CompressedTexture([{}, {}, {}], 2048, 2048);
        onLoad(out);
    });
    const result = await transcodeRoomTexture(texture, {
        ktx2Loader: { parse },
    });
    expect(parse).toHaveBeenCalledTimes(1);
    expect(result.isCompressedTexture).toBe(true);
    expect(result.wrapS).toBe(RepeatWrapping);
    expect(result.colorSpace).toBe(SRGBColorSpace);
    expect(result.repeat.toArray()).toEqual([4, 2]);
    expect(result.flipY).toBe(false);
    expect(result.userData.roomTextureUpgradeLowSize).toEqual([1024, 1024]);
});

test("a cancelled upgrade releases the transcoded texture", async () => {
    const controller = new AbortController();
    const out = new CompressedTexture([{}], 1, 1);
    const dispose = jest.spyOn(out, "dispose");
    const pending = transcodeRoomTexture(donor(), {
        signal: controller.signal,
        ktx2Loader: {
            parse: (buffer, onLoad) => {
                controller.abort();
                onLoad(out);
            },
        },
    });
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(dispose).toHaveBeenCalled();
});
