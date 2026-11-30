// The body a visitor without an avatar walks the hall in.
// tokens-ok-file: 3D paint.
import * as THREE from "three";

/**
 * The body a visitor without an avatar plays in: a pale cloaked figure with
 * a hood, made here. It faces +z, as the avatar kit's avatars do, and
 * `crouch(amount)` folds it for the arrival pose.
 */
export function createBearer(height) {
    const root = new THREE.Group();
    root.name = "bearer";
    const cloth = new THREE.MeshLambertMaterial({ color: 0xf4f4f4 });
    const skin = new THREE.MeshLambertMaterial({ color: 0xf0c9a8 });
    const trim = new THREE.MeshLambertMaterial({ color: 0xe4007c });
    const body = new THREE.Group();
    const cloak = new THREE.Mesh(
        new THREE.CylinderGeometry(0.17, 0.36, height * 0.74, 12),
        cloth
    );
    cloak.position.y = height * 0.37;
    const sash = new THREE.Mesh(
        new THREE.TorusGeometry(0.24, 0.035, 6, 16),
        trim
    );
    sash.rotation.x = Math.PI / 2;
    sash.position.y = height * 0.5;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), skin);
    head.position.y = height * 0.86;
    const hood = new THREE.Mesh(
        new THREE.SphereGeometry(
            0.19,
            14,
            10,
            0,
            Math.PI * 2,
            0,
            Math.PI * 0.62
        ),
        cloth
    );
    hood.position.set(0, height * 0.88, -0.03);
    hood.rotation.x = -0.35;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.12, 8), cloth);
    tip.position.set(0, height * 0.965, -0.06);
    body.add(cloak, sash, head, hood, tip);
    root.add(body);
    return {
        root,
        height,
        crouch(amount) {
            body.scale.y = 1 - 0.45 * amount;
        },
        dispose() {
            body.traverse((o) => o.geometry?.dispose());
            cloth.dispose();
            skin.dispose();
            trim.dispose();
        },
    };
}
