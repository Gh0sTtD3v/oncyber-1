import {
    ArrayCamera,
    Group,
    Mesh,
    PerspectiveCamera,
    PlaneGeometry,
    Vector3,
    Vector4,
} from "three";

import {
    HeadsetReflection,
    headsetEyes,
    headsetSize,
    mirrorEye,
} from "./stereo.js";

/** A floor mirror at height `y`: the plane's local +Z (its normal) points up. */
function floorMirror(y = 0) {
    const mirror = new Mesh(new PlaneGeometry(10, 10));
    mirror.rotation.x = -Math.PI / 2;
    mirror.position.y = y;
    mirror.updateMatrixWorld();
    return mirror;
}

/** A headset eye: off-centre projection, looking ahead and down. */
function eyeAt(position, { scale = 1, x = 0 } = {}) {
    const rig = new Group();
    rig.scale.setScalar(scale);
    const eye = new PerspectiveCamera();
    // an outer-wide frustum, as a left eye's
    eye.projectionMatrix.makePerspective(-0.12, 0.08, 0.1, -0.1, 0.1, 100);
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
    eye.position.copy(position).divideScalar(scale);
    eye.position.x += x;
    eye.rotation.set(-0.6, 0.3, 0, "YXZ");
    rig.add(eye);
    rig.updateMatrixWorld(true);
    return eye;
}

/** Normalised device coordinates of a world point through a camera. */
function ndc(camera, point) {
    const p = new Vector4(point.x, point.y, point.z, 1)
        .applyMatrix4(camera.matrixWorldInverse)
        .applyMatrix4(camera.projectionMatrix);
    return new Vector3(p.x / p.w, p.y / p.w, p.z / p.w);
}

describe("headsetEyes", () => {
    it("is null for one camera", () => {
        expect(headsetEyes(new PerspectiveCamera())).toBeNull();
        expect(headsetEyes(undefined)).toBeNull();
    });

    it("gives a headset's two eyes", () => {
        const eyes = [new PerspectiveCamera(), new PerspectiveCamera()];
        expect(headsetEyes(new ArrayCamera(eyes))).toBe(eyes);
    });

    it("leaves other array cameras to three", () => {
        expect(headsetEyes(new ArrayCamera([]))).toBeNull();
        expect(headsetEyes(new ArrayCamera([new PerspectiveCamera()]))).toBeNull();

        const multiview = new ArrayCamera([
            new PerspectiveCamera(),
            new PerspectiveCamera(),
        ]);
        multiview.isMultiViewCamera = true;
        expect(headsetEyes(multiview)).toBeNull();
    });
});

describe("mirrorEye", () => {
    it("puts the virtual eye as far below a floor mirror as the eye is above", () => {
        const virtual = new PerspectiveCamera();
        const inFront = mirrorEye(
            eyeAt(new Vector3(1, 1.6, 2)),
            virtual,
            floorMirror(0.1),
        );

        expect(inFront).toBe(true);
        const at = new Vector3().setFromMatrixPosition(virtual.matrixWorld);
        expect(at.x).toBeCloseTo(1);
        expect(at.y).toBeCloseTo(-1.4);
        expect(at.z).toBeCloseTo(2);
    });

    it("says when the eye is under the mirror", () => {
        const virtual = new PerspectiveCamera();
        expect(
            mirrorEye(eyeAt(new Vector3(0, -1, 0)), virtual, floorMirror()),
        ).toBe(false);
    });

    // A point on the mirror is its own reflection: the virtual eye must see
    // it where the eye sees it, mirrored in x (the reflection is a mirror
    // image), or the eye reads the wrong part of its reflection.
    it.each([1, 3])(
        "sees the mirror where the eye does, mirrored, at scale %s",
        (scale) => {
            const eye = eyeAt(new Vector3(0.4, 1.6 * scale, 0), { scale });
            const virtual = new PerspectiveCamera();
            mirrorEye(eye, virtual, floorMirror());

            for (const point of [
                new Vector3(0.4, 0, -2),
                new Vector3(-1, 0, -3),
                new Vector3(2, 0, -1.5),
            ]) {
                const seen = ndc(eye, point);
                const reflected = ndc(virtual, point);
                expect(reflected.x).toBeCloseTo(-seen.x, 5);
                expect(reflected.y).toBeCloseTo(seen.y, 5);
                // and on its near plane: nothing below the floor shows
                expect(reflected.z).toBeCloseTo(-1, 4);
            }

            // above the floor: drawn; below it: clipped
            expect(ndc(virtual, new Vector3(0.4, 1, -3)).z).toBeGreaterThan(-1);
            expect(ndc(virtual, new Vector3(0.4, -0.5, -2)).z).toBeLessThan(-1);
        },
    );
});

describe("headsetSize", () => {
    it("holds as many pixels as a screen's reflection, split between the eyes", () => {
        for (const [width, height] of [
            [1024, 1024],
            [512, 512],
            [1024, 512],
        ]) {
            const size = headsetSize(width, height);
            expect(size.width % 2).toBe(0);
            expect((size.width * size.height) / (width * height)).toBeCloseTo(1, 2);
            // each eye in the screen target's proportions
            expect(size.width / 2 / size.height).toBeCloseTo(width / height, 2);
        }
    });

    it("never makes an empty texture", () => {
        expect(headsetSize(0, 0)).toEqual({ width: 2, height: 1 });
    });
});

describe("HeadsetReflection", () => {
    function fakeRenderer() {
        const outer = { name: "frame" };
        return {
            autoClear: false,
            target: outer,
            mrt: "mrt",
            renders: [],
            clears: 0,
            getRenderTarget() {
                return this.target;
            },
            setRenderTarget(target) {
                this.target = target;
            },
            getMRT() {
                return this.mrt;
            },
            setMRT(mrt) {
                this.mrt = mrt;
            },
            render(scene, camera) {
                this.renders.push({
                    target: this.target,
                    autoClear: this.autoClear,
                    viewports: camera.cameras.map((eye) => eye.viewport.clone()),
                });
            },
            clear() {
                this.clears++;
            },
        };
    }

    function headset(height = 1.6) {
        return [
            eyeAt(new Vector3(-0.03, height, 0)),
            eyeAt(new Vector3(0.03, height, 0)),
        ];
    }

    it("draws eye i in the i-th half of its texture, then restores the renderer", () => {
        const reflection = new HeadsetReflection({ width: 1024, height: 1024 });
        const reflector = {
            target: floorMirror(),
            textureNode: { value: null },
            hasOutput: false,
            forceUpdate: false,
        };
        const renderer = fakeRenderer();
        const before = renderer.target;

        reflection.update(reflector, { renderer, scene: {} }, headset());

        const target = reflection.getTarget();
        expect(reflector.textureNode.value).toBe(target.texture);
        expect(reflector.hasOutput).toBe(true);
        expect(renderer.renders).toHaveLength(1);
        const [draw] = renderer.renders;
        expect(draw.target).toBe(target);
        expect(draw.autoClear).toBe(true);
        expect([target.width, target.height]).toEqual([1448, 724]);
        expect(draw.viewports.map((v) => v.toArray())).toEqual([
            [0, 0, 724, 724],
            [724, 0, 724, 724],
        ]);
        expect(renderer.target).toBe(before);
        expect(renderer.mrt).toBe("mrt");
        expect(renderer.autoClear).toBe(false);

        // each eye's matrix for the shader is its virtual eye's
        reflection.eyes.forEach((virtual, i) => {
            const expected = virtual.projectionMatrix
                .clone()
                .multiply(virtual.matrixWorldInverse);
            expect(reflection.viewProjections[i].elements).toEqual(
                expected.elements,
            );
        });
    });

    it("clears instead of drawing with both eyes under the mirror", () => {
        const reflection = new HeadsetReflection({ width: 64, height: 32 });
        const reflector = {
            target: floorMirror(),
            textureNode: { value: null },
            hasOutput: true,
            forceUpdate: false,
        };
        const renderer = fakeRenderer();

        reflection.update(reflector, { renderer, scene: {} }, headset(-1));

        expect(renderer.renders).toHaveLength(0);
        expect(renderer.clears).toBe(1);
        expect(reflector.hasOutput).toBe(false);
    });

    it("makes its textures only when first needed", () => {
        const reflection = new HeadsetReflection({ width: 64, height: 32 });
        expect(reflection.target).toBeNull();
        expect(reflection.blurTarget).toBeNull();

        const blur = reflection.getBlurTarget();
        const target = reflection.getTarget();
        expect([blur.width, blur.height]).toEqual([target.width, target.height]);
        expect(reflection.getTarget()).toBe(reflection.getTarget());

        reflection.dispose();
        expect(reflection.target).toBeNull();
        expect(reflection.blurTarget).toBeNull();
    });
});
