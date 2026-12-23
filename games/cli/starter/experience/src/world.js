// The rooftop at sunset, made in code: a tar-and-gravel roof with a low
// parapet, a water tank, string lights, a city skyline below and a sky
// that follows the sun. The sculpture in the middle is a model file
// (public/models/sculpture.glb), loaded by the game and placed here.
//
//   npx oncyber look src/world.js createWorld --span 30
import * as THREE from "three";
import { createJumpTurn } from "@oncyber/avatar-kit";
import { ROOF } from "./rules.js";
export { ROOF, PLINTH, keepOnRoof } from "./rules.js";

function painted(size, paint) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    paint(canvas.getContext("2d"), size);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}

/** The roof's surface: warm gravel with a few seams. */
function gravel() {
    const texture = painted(256, (c, size) => {
        c.fillStyle = "#6b5a52";
        c.fillRect(0, 0, size, size);
        let seed = 11;
        const next = () => ((seed = (seed * 16807) % 2147483647) % 1000) / 1000;
        for (let i = 0; i < 2600; i++) {
            const s = 70 + Math.floor(next() * 60);
            c.fillStyle = `rgb(${s + 30},${s + 10},${s})`;
            c.fillRect(next() * size, next() * size, 2, 2);
        }
        c.fillStyle = "rgba(40,28,30,0.5)";
        c.fillRect(0, size / 2, size, 2);
        c.fillRect(size / 2, 0, 2, size);
    });
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(6, 6);
    return texture;
}

/** A water tank on legs, standing on y = 0, front +z. */
export function createTank() {
    const group = new THREE.Group();
    const wood = new THREE.MeshLambertMaterial({ color: 0x8a5a3c });
    const iron = new THREE.MeshLambertMaterial({ color: 0x3a2c2e });
    const body = new THREE.Mesh(
        new THREE.CylinderGeometry(1.1, 1.1, 2, 12),
        wood
    );
    body.position.y = 2.6;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(1.25, 0.8, 12), iron);
    roof.position.y = 4;
    group.add(body, roof);
    for (const [x, z] of [
        [-0.7, -0.7],
        [0.7, -0.7],
        [-0.7, 0.7],
        [0.7, 0.7],
    ]) {
        const leg = new THREE.Mesh(
            new THREE.BoxGeometry(0.15, 1.6, 0.15),
            iron
        );
        leg.position.set(x, 0.8, z);
        group.add(leg);
    }
    return group;
}

/** The whole rooftop and what is around it. `update(sun)`: 0 is high, 1 set. */
export function createWorld() {
    const group = new THREE.Group();
    const owned = [];
    const own = (x) => (owned.push(x), x);

    const roofTex = own(gravel());
    const floor = new THREE.Mesh(
        own(new THREE.PlaneGeometry(ROOF * 2, ROOF * 2)),
        own(new THREE.MeshLambertMaterial({ map: roofTex }))
    );
    floor.rotation.x = -Math.PI / 2;
    group.add(floor);

    // The parapet: four low walls, closed boxes.
    const brick = own(new THREE.MeshLambertMaterial({ color: 0xa4584a }));
    for (const [x, z, w, d] of [
        [0, -ROOF, ROOF * 2 + 0.6, 0.3],
        [0, ROOF, ROOF * 2 + 0.6, 0.3],
        [-ROOF, 0, 0.3, ROOF * 2],
        [ROOF, 0, 0.3, ROOF * 2],
    ]) {
        const wall = new THREE.Mesh(
            own(new THREE.BoxGeometry(w, 0.9, d)),
            brick
        );
        wall.position.set(x, 0.45, z);
        group.add(wall);
    }
    // The building under the roof, so the edge has something below it.
    const below = new THREE.Mesh(
        own(new THREE.BoxGeometry(ROOF * 2 + 0.6, 40, ROOF * 2 + 0.6)),
        own(new THREE.MeshLambertMaterial({ color: 0x5a3a3e }))
    );
    below.position.y = -20.01;
    group.add(below);

    const tank = createTank();
    tank.position.set(-7.5, 0, -7.5);
    group.add(tank);

    // String lights from the tank to the corners: small bulbs that glow
    // as the sun goes down.
    const bulbMat = own(new THREE.MeshBasicMaterial({ color: 0xffd38a }));
    const bulbGeo = own(new THREE.SphereGeometry(0.07, 6, 4));
    const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, 96);
    const m = new THREE.Matrix4();
    let n = 0;
    for (const [a, b] of [
        [
            [-7.5, 4.3, -7.5],
            [ROOF, 2.4, -ROOF],
        ],
        [
            [-7.5, 4.3, -7.5],
            [-ROOF, 2.4, ROOF],
        ],
        [
            [-7.5, 4.3, -7.5],
            [ROOF, 2.4, ROOF],
        ],
    ])
        for (let i = 0; i < 32; i++) {
            const t = i / 31;
            const sag = Math.sin(t * Math.PI) * 1.2;
            m.makeTranslation(
                a[0] + (b[0] - a[0]) * t,
                a[1] + (b[1] - a[1]) * t - sag,
                a[2] + (b[2] - a[2]) * t
            );
            bulbs.setMatrixAt(n++, m);
        }
    group.add(bulbs);

    // A skyline: dark towers around, a few lit windows.
    const towers = own(new THREE.MeshLambertMaterial({ color: 0x3b2a3a }));
    const towerGeo = own(new THREE.BoxGeometry(1, 1, 1));
    const city = new THREE.InstancedMesh(towerGeo, towers, 60);
    let seed = 5;
    const next = () => ((seed = (seed * 16807) % 2147483647) % 1000) / 1000;
    for (let i = 0; i < 60; i++) {
        const angle = (i / 60) * Math.PI * 2 + next() * 0.1;
        const dist = 45 + next() * 40;
        const h = 10 + next() * 45;
        const w = 5 + next() * 8;
        m.compose(
            new THREE.Vector3(
                Math.cos(angle) * dist,
                h / 2 - 25,
                Math.sin(angle) * dist
            ),
            new THREE.Quaternion(),
            new THREE.Vector3(w, h, w)
        );
        city.setMatrixAt(i, m);
    }
    group.add(city);

    // The sky: a big sphere coloured from horizon to top, repainted as the
    // sun goes down.
    const skyGeo = own(new THREE.SphereGeometry(180, 24, 12));
    const skyMat = own(
        new THREE.MeshBasicMaterial({
            vertexColors: true,
            side: THREE.BackSide,
            fog: false,
        })
    );
    const sky = new THREE.Mesh(skyGeo, skyMat);
    const colors = new Float32Array(skyGeo.attributes.position.count * 3);
    skyGeo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    group.add(sky);
    const sunDisc = new THREE.Mesh(
        own(new THREE.CircleGeometry(9, 24)),
        own(new THREE.MeshBasicMaterial({ color: 0xffb25a, fog: false }))
    );
    group.add(sunDisc);

    const hemi = new THREE.HemisphereLight(0xffc89a, 0x40283a, 1.2);
    const sun = new THREE.DirectionalLight(0xffa860, 2.2);
    group.add(hemi, sun, sun.target);

    const top = new THREE.Color(),
        low = new THREE.Color(),
        c = new THREE.Color();
    function update(set) {
        // set: 0 high gold, 1 the sun under the horizon.
        const s = Math.max(0, Math.min(1, set));
        const elevation = 0.35 - s * 0.4;
        const dir = new THREE.Vector3(
            0,
            Math.sin(elevation),
            -Math.cos(elevation)
        );
        sunDisc.position.copy(dir).multiplyScalar(170);
        sunDisc.lookAt(0, 0, 0);
        sun.position.copy(dir).multiplyScalar(30);
        sun.intensity = 2.2 * (1 - s * 0.8);
        hemi.intensity = 1.2 - s * 0.6;
        top.setHSL(0.68 - s * 0.02, 0.45, 0.35 - s * 0.2);
        low.setHSL(0.07 - s * 0.03, 0.9, 0.6 - s * 0.25);
        const pos = skyGeo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
            const h = Math.max(0, pos.getY(i) / 180);
            c.copy(low).lerp(top, Math.pow(h, 0.6));
            colors.set([c.r, c.g, c.b], i * 3);
        }
        skyGeo.attributes.color.needsUpdate = true;
        bulbMat.color.setHSL(0.11, 1, 0.55 + s * 0.3);
    }
    update(0);

    return {
        group,
        update,
        dispose() {
            owned.forEach((thing) => thing.dispose());
            bulbs.dispose();
            city.dispose();
        },
    };
}

/** A visitor with no avatar: a simple pale figure with a wide hat. */
export function createFigure(height) {
    const root = new THREE.Group();
    const cloth = new THREE.MeshLambertMaterial({ color: 0xf2d6b8 });
    const hat = new THREE.MeshLambertMaterial({ color: 0xc0583e });
    const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.3, height * 0.75, 10),
        cloth
    );
    body.position.y = height * 0.375;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), cloth);
    head.position.y = height * 0.86;
    const brim = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.32, 0.04, 14),
        hat
    );
    brim.position.y = height * 0.95;
    root.add(body, head, brim);
    const turn = createJumpTurn(height);
    return {
        root,
        update(amount, motion, seconds) {
            turn(root, motion, seconds);
            root.scale.y = 1 - 0.35 * amount;
        },
        dispose() {
            root.traverse((o) => o.isMesh && o.geometry.dispose());
            cloth.dispose();
            hat.dispose();
        },
    };
}
