jest.mock("../loader/GLTFLoader", () => ({
    GLTFLoader: class {},
}));
jest.mock("./renderDemand", () => ({ RenderDemand: { invalidate() {} } }));

import { streamSteps, streamedRoomTargetDimension } from "./streamedRoom";
import { streamedRoomUrl } from "./roomModelSource";

describe("streamedRoomUrl", () => {
    it("maps a room name to its prepared folder", () => {
        expect(streamedRoomUrl("?texstream=void")).toBe(
            "/ktx-stream/void/room.gltf"
        );
    });
    it("uses the space's own room for 1", () => {
        expect(streamedRoomUrl("?texstream=1", "void_v2")).toBe(
            "/ktx-stream/void_v2/room.gltf"
        );
        expect(streamedRoomUrl("?texstream=1", null)).toBe(null);
    });
    it("takes a same-site glTF path", () => {
        expect(streamedRoomUrl("?texstream=/rooms/a/room.gltf")).toBe(
            "/rooms/a/room.gltf"
        );
    });
    it("ignores everything else", () => {
        expect(streamedRoomUrl("")).toBe(null);
        expect(streamedRoomUrl("?texstream=https://evil.test/x.gltf")).toBe(null);
        expect(streamedRoomUrl("?texstream=//evil.test/x.gltf")).toBe(null);
        expect(streamedRoomUrl("?texstream=/a/../b.gltf")).toBe(null);
    });
});

describe("streamedRoomTargetDimension", () => {
    it("grows by GPU and device", () => {
        expect(streamedRoomTargetDimension({ gpuTier: "high", search: "" })).toBe(4096);
        expect(streamedRoomTargetDimension({ gpuTier: "mid", search: "" })).toBe(2048);
        expect(streamedRoomTargetDimension({ gpuTier: "high", isMobile: true, search: "" })).toBe(1024);
        expect(streamedRoomTargetDimension({ gpuTier: "high", maxTextureSize: 2048, search: "" })).toBe(2048);
    });
    it("can be capped from the address", () => {
        expect(streamedRoomTargetDimension({ gpuTier: "high", search: "?texstreammax=1024" })).toBe(1024);
    });
});

describe("streamSteps", () => {
    it("grows every texture one size at a time, smallest first", () => {
        const steps = streamSteps(
            [
                { url: "a", width: 4096, height: 4096, level: 4 }, // at 256
                { url: "b", width: 1024, height: 512, level: 2 }, // at 256x128
            ],
            2048
        );
        expect(steps.map((s) => `${s.url}${s.dimension}`)).toEqual([
            "a512",
            "b512",
            "a1024",
            "b1024",
            "a2048",
        ]);
        expect(steps.find((s) => s.url === "a" && s.dimension === 2048).level).toBe(1);
    });
    it("does nothing for a texture already there", () => {
        expect(streamSteps([{ url: "a", width: 512, height: 512, level: 0 }], 4096)).toEqual([]);
    });
});
