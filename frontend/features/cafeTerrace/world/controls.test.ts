import * as THREE from "three/webgpu";
import { arrivalShot, arrivalSpot } from "./controls";

const view = {
    // The lobby's shot: camera in front of the avatar (+x), a bit above.
    cameraOffset: { x: 3, y: 1.6, z: 0 },
    cameraTargetOffset: { x: 0, y: 1, z: 0 },
    avatarHeight: 1.8,
    fov: 50,
};

it("turns the lobby's shot so its camera sits at the world's bearing", () => {
    const feet = new THREE.Vector3(10, 2, -4);
    const shot = arrivalShot(view, Math.PI, feet);
    // Bearing PI from the feet: straight down -z, same distance and height.
    expect(shot.position.x).toBeCloseTo(10);
    expect(shot.position.y).toBeCloseTo(3.6);
    expect(shot.position.z).toBeCloseTo(-7);
    expect(shot.fov).toBe(50);
    // The camera looks back at the body (+z).
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(
        shot.quaternion
    );
    expect(forward.z).toBeGreaterThan(0.9);
});

it("sizes the shot to this world's avatar", () => {
    const shot = arrivalShot(
        { ...view, avatarHeight: 0.9 },
        Math.PI,
        new THREE.Vector3()
    );
    expect(shot.position.z).toBeCloseTo(-6);
});

it("refuses a view with no usable camera", () => {
    expect(
        arrivalShot(
            { ...view, cameraOffset: view.cameraTargetOffset },
            0,
            new THREE.Vector3()
        )
    ).toBeNull();
});

it("lands in the square behind the easel", () => {
    expect(arrivalSpot({ x: 1, z: 2 })).toEqual({
        x: 1 - 3.8,
        z: 2 - 0.7,
        yaw: Math.PI,
    });
});
