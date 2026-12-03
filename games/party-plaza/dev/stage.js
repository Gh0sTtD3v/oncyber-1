// Smoke test of the preview stage: a cream box and a coral ball on grass.
import { createStage } from "../src/dev/stage.js";
import { surface } from "@oncyber/kit-look/webgpu";
import { PAINT } from "../src/palette.js";
const s = await createStage({ canvas: document.getElementById("c") });
const { THREE, scene } = s;
const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2),
    surface({ color: PAINT.grass })
);
ground.receiveShadow = true;
const box = new THREE.Mesh(
    new THREE.BoxGeometry(3, 3, 3),
    surface({ color: PAINT.cream, pattern: "planks", scale: 2 })
);
box.position.set(-2, 1.5, 0);
const ball = new THREE.Mesh(
    new THREE.SphereGeometry(1.4, 32, 16),
    surface({
        color: PAINT.coral,
        pattern: "stripes",
        patternColor: PAINT.white,
        scale: 2,
        space: "local",
    })
);
ball.position.set(2.5, 1.4, 1);
for (const m of [box, ball]) {
    m.castShadow = m.receiveShadow = true;
}
scene.add(ground, box, ball);
s.render();
await new Promise((r) => setTimeout(r, 200));
s.render();
window.__facts = s.info();
window.__ready = true;
