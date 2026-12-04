// tokens-ok-file: paint for a 3D scene.
// The hero: a small high-wing floatplane, cream with a teal nose and an
// orange stripe, and its pilot in a leather helmet with a long scarf. Built
// from the mesh builder at load; the propeller, ailerons, elevator, rudder
// and scarf move. Forward is -z.
import * as THREE from "three/webgpu";
import { Fn, float, positionLocal, sin, vec3 } from "three/tsl";
import { Builder, at } from "./geo.js";
import { U, propMaterial } from "./materials.js";
import { PAINT } from "./paint.js";

const P = PAINT;

export function buildPlane() {
    const root = new THREE.Group();
    root.name = "plane";
    const body = new THREE.Group();
    root.add(body);
    const mat = propMaterial({ grain: 0.35, side: THREE.DoubleSide });

    const b = new Builder();
    // Fuselage: a lathe laid along z, nose forward.
    const prof = [
        [0.0, -3.3],
        [0.42, -3.28],
        [0.6, -3.05],
        [0.68, -2.5],
        [0.72, -1.4],
        [0.7, -0.2],
        [0.58, 1.0],
        [0.4, 2.2],
        [0.22, 3.4],
        [0.05, 3.75],
    ];
    const lathe = (profile, sides, m, c, opts) =>
        b.lathe(
            profile.map(([r, z]) => [r, z]),
            sides,
            m,
            c,
            opts,
        );
    lathe(prof, 14, at(0, 0, 0, -Math.PI / 2, 0, 0, 1, 1, 0.9), P.planeBody);
    // Teal nose cowling and an orange stripe band.
    lathe(
        [
            [0.0, -3.34],
            [0.45, -3.32],
            [0.63, -3.08],
            [0.71, -2.55],
            [0.715, -2.2],
        ],
        14,
        at(0, 0, 0, -Math.PI / 2, 0, 0, 1.02, 1.02, 0.92),
        P.planeTrim,
    );
    lathe(
        [
            [0.71, -0.9],
            [0.715, -0.6],
        ],
        14,
        at(0, 0, 0, -Math.PI / 2, 0, 0, 1.03, 1.03, 0.92),
        P.planeStripe,
    );
    // Spinner.
    b.cone(0.22, 0.55, 10, at(0, 0, -3.25, -Math.PI / 2, 0, 0), P.planeStripe);
    // Exhaust stubs.
    for (const s of [-1, 1])
        b.cyl(
            0.06,
            0.07,
            0.4,
            6,
            at(s * 0.62, -0.2, -2.4, Math.PI / 2, 0, 0),
            P.planeDark,
        );
    // Cockpit: a cut-down collar and a small windscreen.
    b.cyl(0.5, 0.55, 0.12, 14, at(0, 0.55, -0.6), P.woodDark);
    b.box(0.9, 0.42, 0.05, at(0, 0.6, -1.15, -0.5, 0, 0), 0xcfe7ee);
    // The high wing, on a pylon over the cockpit.
    b.box(0.5, 0.55, 1.2, at(0, 0.62, -1.0), P.planeBody);
    const wingY = 1.14;
    b.box(10.6, 0.16, 1.65, at(0, wingY, -1.0), P.planeBody);
    for (const s of [-1, 1]) {
        b.box(1.1, 0.17, 1.66, at(s * 4.85, wingY + 0.002, -1.0), P.planeTrim);
        b.box(
            0.35,
            0.175,
            1.66,
            at(s * 1.65, wingY + 0.003, -1.0),
            P.planeStripe,
        );
        // Wing struts down to the fuselage.
        const strut = new THREE.CylinderGeometry(0.05, 0.05, 2.1, 6);
        strut.translate(0, 1.05, 0);
        b.add(strut, at(s * 0.55, -0.35, -1.2, 0, 0, -s * 1.02), P.woodLight);
    }
    // Tail.
    b.box(3.6, 0.1, 0.8, at(0, 0.15, 3.15), P.planeBody);
    for (const s of [-1, 1])
        b.box(0.6, 0.11, 0.81, at(s * 1.55, 0.151, 3.15), P.planeTrim);
    b.box(0.1, 1.35, 1.1, at(0, 0.15, 3.25, -0.25, 0, 0), P.planeTrim);
    b.box(0.11, 0.3, 0.6, at(0, 0.95, 3.45, -0.25, 0, 0), P.planeStripe);
    // Floats on their struts.
    for (const s of [-1, 1]) {
        lathe(
            [
                [0.0, -3.0],
                [0.25, -2.85],
                [0.36, -2.3],
                [0.38, -0.5],
                [0.3, 1.2],
                [0.12, 2.3],
                [0.0, 2.45],
            ],
            10,
            at(s * 1.35, -1.75, -0.6, -Math.PI / 2, 0, 0, 1, 0.75, 1),
            P.planeBody,
        );
        b.box(
            0.08,
            0.05,
            4.4,
            at(s * 1.35 + s * 0.3, -1.75, -0.8),
            P.planeTrim,
        );
        for (const z of [-2.0, 0.4]) {
            const st = new THREE.CylinderGeometry(0.045, 0.045, 1.55, 6);
            st.translate(0, 0.78, 0);
            b.add(st, at(s * 1.35, -1.75, z, 0, 0, s * 0.62), P.planeDark);
        }
    }
    // The pilot: shoulders, head, leather helmet, goggles.
    b.cyl(0.36, 0.42, 0.45, 10, at(0, 0.3, -0.45), P.pilotJacket);
    b.blob(0.27, 2, at(0, 0.98, -0.45, 0, 0, 0, 1, 1.05, 1), P.skin);
    b.blob(0.29, 2, at(0, 1.04, -0.42, 0, 0, 0, 1, 0.85, 1.05), P.pilotJacket);
    for (const s of [-1, 1]) {
        b.cyl(
            0.09,
            0.09,
            0.08,
            10,
            at(s * 0.11, 1.03, -0.7, Math.PI / 2, 0, 0),
            P.planeStripe,
        );
        b.cyl(
            0.065,
            0.065,
            0.085,
            10,
            at(s * 0.11, 1.03, -0.705, Math.PI / 2, 0, 0),
            0xa8dbe8,
        );
        b.blob(0.08, 1, at(s * 0.28, 0.98, -0.42), P.pilotJacket);
    }
    b.blob(0.2, 1, at(0, 0.66, -0.5, 0, 0, 0, 1.35, 0.6, 1.2), P.pilotScarf);
    const hull = new THREE.Mesh(b.geometry(), mat);
    hull.castShadow = true;
    hull.receiveShadow = true;
    body.add(hull);

    // Control surfaces: ailerons, elevator and rudder, hinged.
    const surf = (w, h, d, x, y, z, c, pivotZ) => {
        const g = new Builder()
            .box(w, h, d, at(0, -h / 2, d / 2), c)
            .geometry();
        const m = new THREE.Mesh(g, mat);
        m.castShadow = true;
        const pivot = new THREE.Group();
        pivot.position.set(x, y, z + pivotZ);
        pivot.add(m);
        body.add(pivot);
        return pivot;
    };
    const ailerons = [-1, 1].map((s) =>
        surf(
            2.6,
            0.12,
            0.45,
            s * 3.1,
            wingY + 0.06,
            -1.0,
            s < 0 ? P.planeBody : P.planeBody,
            0.82,
        ),
    );
    const elevator = surf(3.4, 0.08, 0.45, 0, 0.19, 3.15, P.planeBody, 0.4);
    const rudderG = new Builder()
        .box(0.09, 1.2, 0.45, at(0, 0, 0.22), P.planeStripe)
        .geometry();
    const rudder = new THREE.Group();
    rudder.position.set(0, 0.2, 3.78);
    rudder.rotation.x = -0.25;
    const rudderMesh = new THREE.Mesh(rudderG, mat);
    rudderMesh.castShadow = true;
    rudder.add(rudderMesh);
    body.add(rudder);

    // Propeller: two blades, and a soft disc that shows when it spins fast.
    const prop = new THREE.Group();
    prop.position.set(0, 0, -3.45);
    const pb = new Builder();
    for (const s of [0, Math.PI])
        pb.box(0.16, 1.25, 0.04, at(0, 0, 0, 0, 0.25, s), PAINT.woodLight);
    const blades = new THREE.Mesh(pb.geometry(), mat);
    blades.castShadow = true;
    prop.add(blades);
    const discMat = new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
    });
    discMat.colorNode = vec3(0.86, 0.78, 0.62);
    discMat.opacityNode = Fn(() => {
        const r = positionLocal.xy.length().div(1.25);
        const ring = r.mul(r).mul(0.6).add(0.08);
        return ring.mul(float(1).sub(r.smoothstep(0.92, 1.0))).mul(0.45);
    })();
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.25, 28), discMat);
    disc.renderOrder = 5;
    prop.add(disc);
    body.add(prop);

    // The scarf: a ribbon that flutters behind the pilot's neck.
    const scarfGeo = new THREE.PlaneGeometry(0.16, 1.5, 1, 12);
    scarfGeo.translate(0, -0.75, 0);
    scarfGeo.rotateX(Math.PI / 2);
    const scarfMat = new THREE.MeshLambertNodeMaterial({
        side: THREE.DoubleSide,
    });
    scarfMat.colorNode = vec3(new THREE.Color(P.pilotScarf));
    const flutter = new THREE.Vector3();
    const scarfU = { speed: U.wind };
    scarfMat.positionNode = Fn(() => {
        const p = positionLocal.toVar();
        const along = p.z;
        const t = U.time.mul(14);
        const amp = along.mul(along).mul(0.12);
        p.x.addAssign(sin(t.add(along.mul(4))).mul(amp));
        p.y.addAssign(
            sin(t.mul(1.3).add(along.mul(3)))
                .mul(amp.mul(0.6))
                .add(along.mul(0.12)),
        );
        return p;
    })();
    const scarf = new THREE.Mesh(scarfGeo, scarfMat);
    scarf.position.set(0.12, 0.72, -0.28);
    scarf.castShadow = true;
    body.add(scarf);

    let spin = 0;
    /** Move the moving parts. */
    function animate(dt, { roll = 0, climb = 0, turn = 0, throttle = 1 } = {}) {
        spin += dt * (28 + 22 * throttle);
        prop.rotation.z = spin;
        blades.visible = throttle < 0.05;
        disc.visible = true;
        discMat.opacity = 1;
        ailerons[0].rotation.x = roll * 0.35;
        ailerons[1].rotation.x = -roll * 0.35;
        elevator.rotation.x = -climb * 0.35;
        rudder.rotation.y = turn * 0.3;
        void flutter;
        void scarfU;
    }
    animate(0);
    root.userData.animate = animate;
    root.userData.body = body;
    return root;
}
