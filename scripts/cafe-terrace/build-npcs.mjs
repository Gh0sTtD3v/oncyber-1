#!/usr/bin/env node
// Models the townsfolk of Arles in 1888 and writes them as VRM 1.0 files to
// frontend/public/worlds/cafe-terrace/npcs/.
//
//   node scripts/cafe-terrace/build-npcs.mjs
//
// Each figure is built in code: a humanoid skeleton in T-pose, clothed in
// simple turned and tubed forms (frock coats, long skirts, shawls, aprons,
// hats), coloured per vertex. They are real VRMs, so they load through the
// same avatar pipeline as visitors, wear the same paint shader and take the
// same motion clips. Colours are flat on purpose: the world's shader does
// the shading.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// GLTFExporter reads its binary through FileReader, which Node lacks.
globalThis.FileReader ??= class {
    readAsArrayBuffer(blob) {
        blob.arrayBuffer().then((buffer) => {
            this.result = buffer;
            this.onloadend?.();
        });
    }
};

const OUT = join(
    dirname(fileURLToPath(import.meta.url)),
    "..",
    "..",
    "frontend",
    "public",
    "worlds",
    "cafe-terrace",
    "npcs"
);

// ---- skeleton: T-pose, facing +Z, metres, for a figure 1.72 m tall ----------
const BONES = [
    ["hips", null, [0, 0.98, 0]],
    ["spine", "hips", [0, 1.08, 0]],
    ["chest", "spine", [0, 1.2, 0]],
    ["upperChest", "chest", [0, 1.32, 0]],
    ["neck", "upperChest", [0, 1.47, 0]],
    ["head", "neck", [0, 1.55, 0]],
    // The mouth hangs on the jaw, which opens (scales) as they talk.
    ["jaw", "head", [0, 1.583, 0.09]],
];
for (const [side, sign] of [
    ["left", 1],
    ["right", -1],
]) {
    BONES.push(
        [`${side}Shoulder`, "upperChest", [0.06 * sign, 1.43, 0]],
        [`${side}UpperArm`, `${side}Shoulder`, [0.185 * sign, 1.42, 0]],
        [`${side}LowerArm`, `${side}UpperArm`, [0.455 * sign, 1.42, 0]],
        [`${side}Hand`, `${side}LowerArm`, [0.7 * sign, 1.42, 0]],
        [`${side}UpperLeg`, "hips", [0.09 * sign, 0.92, 0]],
        [`${side}LowerLeg`, `${side}UpperLeg`, [0.09 * sign, 0.5, 0]],
        [`${side}Foot`, `${side}LowerLeg`, [0.09 * sign, 0.085, 0]],
        [`${side}Toes`, `${side}Foot`, [0.09 * sign, 0.02, 0.13]]
    );
}
const BONE_INDEX = Object.fromEntries(BONES.map(([name], i) => [name, i]));
const at = (name) => new THREE.Vector3(...BONES[BONE_INDEX[name]][2]);

// ---- a figure being modelled -------------------------------------------------
const srgb = (hex) => new THREE.Color(hex); // stored linear, as glTF wants

class Figure {
    constructor() {
        this.position = [];
        this.color = [];
        this.skinIndex = [];
        this.skinWeight = [];
        this.index = [];
    }

    /** `weights(point)` returns up to four [bone name, weight] pairs. */
    add(geometry, colour, weights) {
        // Weld by position alone, so each form shades as one smooth surface.
        geometry.deleteAttribute("normal");
        geometry.deleteAttribute("uv");
        const merged = mergeVertices(geometry);
        const position = merged.getAttribute("position");
        const base = this.position.length / 3;
        const tint = typeof colour === "function" ? colour : () => colour;
        const p = new THREE.Vector3();
        for (let i = 0; i < position.count; i++) {
            p.fromBufferAttribute(position, i);
            this.position.push(p.x, p.y, p.z);
            const c = tint(p);
            this.color.push(c.r, c.g, c.b);
            const list = (
                typeof weights === "string" ? [[weights, 1]] : weights(p)
            )
                .filter(([, w]) => w > 0.001)
                .slice(0, 4);
            const total = list.reduce((sum, [, w]) => sum + w, 0);
            for (let k = 0; k < 4; k++) {
                this.skinIndex.push(list[k] ? BONE_INDEX[list[k][0]] : 0);
                this.skinWeight.push(list[k] ? list[k][1] / total : 0);
            }
        }
        const index = merged.getIndex();
        for (let i = 0; i < index.count; i++)
            this.index.push(base + index.getX(i));
        geometry.dispose();
        merged.dispose();
    }

    build() {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute(
            "position",
            new THREE.Float32BufferAttribute(this.position, 3)
        );
        geometry.setAttribute(
            "color",
            new THREE.Float32BufferAttribute(this.color, 3)
        );
        geometry.setAttribute(
            "skinIndex",
            new THREE.Uint16BufferAttribute(this.skinIndex, 4)
        );
        geometry.setAttribute(
            "skinWeight",
            new THREE.Float32BufferAttribute(this.skinWeight, 4)
        );
        geometry.setIndex(this.index);
        geometry.computeVertexNormals();
        return geometry;
    }
}

// ---- forms ---------------------------------------------------------------------
/** A tapered tube from a to b. */
function tube(a, b, ra, rb, sides = 10) {
    const length = a.distanceTo(b);
    const geometry = new THREE.CylinderGeometry(
        rb,
        ra,
        length,
        sides,
        1,
        false
    );
    geometry.translate(0, length / 2, 0);
    geometry.applyQuaternion(
        new THREE.Quaternion().setFromUnitVectors(
            new THREE.Vector3(0, 1, 0),
            b.clone().sub(a).normalize()
        )
    );
    geometry.translate(a.x, a.y, a.z);
    return geometry;
}
function ball(centre, rx, ry = rx, rz = rx, detail = 2) {
    const geometry = new THREE.IcosahedronGeometry(1, detail);
    geometry.scale(rx, ry, rz);
    geometry.translate(centre.x, centre.y, centre.z);
    return geometry;
}
/** Turned on a lathe about the vertical axis: profile of [radius, y], squashed front to back. */
function turned(profile, depth = 1, sides = 14, x = 0, z = 0) {
    const geometry = new THREE.LatheGeometry(
        profile.map(([r, y]) => new THREE.Vector2(r, y)),
        sides
    );
    geometry.scale(1, 1, depth);
    geometry.translate(x, 0, z);
    return geometry;
}
function disc(y, radius, thickness = 0.012, depth = 1, sides = 16) {
    const geometry = new THREE.CylinderGeometry(
        radius,
        radius,
        thickness,
        sides
    );
    geometry.scale(1, 1, depth);
    geometry.translate(0, y, 0);
    return geometry;
}

/** Torso weights: blend smoothly up the spine by height. */
const SPINE = [
    ["hips", 0.98],
    ["spine", 1.08],
    ["chest", 1.2],
    ["upperChest", 1.32],
];
function upTheSpine(p) {
    if (p.y <= SPINE[0][1]) return [["hips", 1]];
    for (let i = 0; i + 1 < SPINE.length; i++) {
        const [a, ya] = SPINE[i];
        const [b, yb] = SPINE[i + 1];
        if (p.y <= yb) {
            const t = (p.y - ya) / (yb - ya);
            return [
                [a, 1 - t],
                [b, t],
            ];
        }
    }
    return [["upperChest", 1]];
}

// ---- the people ---------------------------------------------------------------
const SKIN = srgb("#f2c9a4");
const FEATURE = srgb("#3a1f1a");
const SHOE = srgb("#2a211c");
const WHITE = srgb("#f4f0e2");

/**
 * @param {object} look
 *   coat, trousers, hat: colours; hatKind: "top" | "bowler" | "boater" | "cap" | "none"
 *   frock: coat length to the thigh; apron: waiter's long apron; smock: worker's blouse
 *   hair, beard ("moustache" | "beard" | null)
 */
function man(look) {
    const f = new Figure();
    const coat = srgb(look.coat);
    const sleeve = srgb(look.sleeve || look.coat);
    const trousers = srgb(look.trousers);
    const hair = srgb(look.hair || "#2b1a12");
    for (const [side, sign] of [
        ["left", 1],
        ["right", -1],
    ]) {
        // Legs and shoes.
        f.add(
            tube(at(`${side}UpperLeg`), at(`${side}LowerLeg`), 0.088, 0.066),
            trousers,
            `${side}UpperLeg`
        );
        f.add(ball(at(`${side}LowerLeg`), 0.068), trousers, `${side}LowerLeg`);
        f.add(
            tube(
                at(`${side}LowerLeg`),
                at(`${side}Foot`).add(new THREE.Vector3(0, -0.02, 0)),
                0.064,
                0.05
            ),
            trousers,
            `${side}LowerLeg`
        );
        f.add(
            ball(
                new THREE.Vector3(0.09 * sign, 0.045, 0.05),
                0.052,
                0.045,
                0.125
            ),
            SHOE,
            `${side}Foot`
        );
        // Arms and hands.
        f.add(ball(at(`${side}UpperArm`), 0.072), sleeve, `${side}UpperArm`);
        f.add(
            tube(at(`${side}UpperArm`), at(`${side}LowerArm`), 0.058, 0.05),
            sleeve,
            `${side}UpperArm`
        );
        f.add(ball(at(`${side}LowerArm`), 0.052), sleeve, `${side}LowerArm`);
        f.add(
            tube(at(`${side}LowerArm`), at(`${side}Hand`), 0.048, 0.04),
            sleeve,
            `${side}LowerArm`
        );
        f.add(
            ball(new THREE.Vector3(0.75 * sign, 1.42, 0), 0.058, 0.03, 0.042),
            SKIN,
            `${side}Hand`
        );
    }
    // Trunk.
    f.add(
        turned(
            [
                [0.02, 0.84],
                [0.15, 0.87],
                [0.168, 0.98],
                [0.152, 1.1],
                [0.172, 1.25],
                [0.19, 1.38],
                [0.15, 1.445],
                [0.062, 1.475],
            ],
            0.68
        ),
        coat,
        upTheSpine
    );
    // The white of a shirt front and collar.
    f.add(
        ball(new THREE.Vector3(0, 1.375, 0.112), 0.045, 0.085, 0.02),
        look.shirt ? srgb(look.shirt) : WHITE,
        "upperChest"
    );
    f.add(
        turned(
            [
                [0.066, 1.452],
                [0.07, 1.47],
                [0.064, 1.495],
            ],
            0.95,
            12
        ),
        WHITE,
        "upperChest"
    );
    if (!look.apron && !look.smock)
        for (const y of [1.12, 1.2, 1.28])
            f.add(
                ball(
                    new THREE.Vector3(0.012, y, 0.118 - (1.28 - y) * 0.03),
                    0.011,
                    0.011,
                    0.008,
                    1
                ),
                srgb("#d8b24a"),
                upTheSpine
            );
    if (look.frock)
        f.add(
            turned(
                [
                    [0.225, 0.6],
                    [0.215, 0.8],
                    [0.17, 1.03],
                ],
                0.8
            ),
            coat,
            "hips"
        );
    if (look.smock)
        f.add(
            turned(
                [
                    [0.22, 0.78],
                    [0.2, 0.92],
                    [0.165, 1.05],
                ],
                0.78
            ),
            coat,
            "hips"
        );
    if (look.apron)
        f.add(
            turned(
                [
                    [0.2, 0.34],
                    [0.19, 0.7],
                    [0.158, 1.04],
                ],
                0.82
            ),
            WHITE,
            "hips"
        );
    // Neck and head.
    f.add(
        tube(
            at("neck").add(new THREE.Vector3(0, -0.02, 0)),
            at("head").add(new THREE.Vector3(0, 0.03, 0)),
            0.05,
            0.047
        ),
        SKIN,
        "neck"
    );
    head(f, { hair, beard: look.beard, beardColour: look.beardColour });
    hat(
        f,
        look.hatKind,
        srgb(look.hat || "#151515"),
        look.band && srgb(look.band)
    );
    return f;
}

function woman(look) {
    const f = new Figure();
    const dress = srgb(look.dress);
    const trim = srgb(look.trim || look.dress).multiplyScalar(0.7);
    const bodice = srgb(look.bodice || look.dress);
    const hair = srgb(look.hair || "#20140e");
    for (const [side, sign] of [
        ["left", 1],
        ["right", -1],
    ]) {
        // Legs stay under the skirt; only the shoes show.
        f.add(
            tube(at(`${side}UpperLeg`), at(`${side}LowerLeg`), 0.07, 0.055, 8),
            SHOE,
            `${side}UpperLeg`
        );
        f.add(
            tube(at(`${side}LowerLeg`), at(`${side}Foot`), 0.052, 0.042, 8),
            SHOE,
            `${side}LowerLeg`
        );
        f.add(
            ball(
                new THREE.Vector3(0.09 * sign, 0.04, 0.045),
                0.045,
                0.04,
                0.11
            ),
            SHOE,
            `${side}Foot`
        );
        f.add(ball(at(`${side}UpperArm`), 0.06), bodice, `${side}UpperArm`);
        f.add(
            tube(at(`${side}UpperArm`), at(`${side}LowerArm`), 0.05, 0.04),
            bodice,
            `${side}UpperArm`
        );
        f.add(ball(at(`${side}LowerArm`), 0.042), bodice, `${side}LowerArm`);
        f.add(
            tube(at(`${side}LowerArm`), at(`${side}Hand`), 0.038, 0.032),
            bodice,
            `${side}LowerArm`
        );
        f.add(
            ball(new THREE.Vector3(0.745 * sign, 1.42, 0), 0.05, 0.026, 0.037),
            SKIN,
            `${side}Hand`
        );
    }
    // A long bell skirt with a darker band at the hem.
    f.add(
        turned(
            [
                [0.37, 0.05],
                [0.355, 0.2],
                [0.33, 0.4],
                [0.28, 0.62],
                [0.21, 0.84],
                [0.13, 1.0],
                [0.116, 1.04],
            ],
            0.92,
            18
        ),
        (p) => (p.y < 0.16 ? trim : dress),
        "hips"
    );
    f.add(
        turned(
            [
                [0.02, 0.96],
                [0.12, 0.99],
                [0.112, 1.06],
                [0.13, 1.18],
                [0.152, 1.28],
                [0.162, 1.39],
                [0.12, 1.45],
                [0.055, 1.475],
            ],
            0.7
        ),
        bodice,
        upTheSpine
    );
    // A shawl or fichu over the shoulders, crossed at the front.
    if (look.shawl)
        f.add(
            turned(
                [
                    [0.215, 1.2],
                    [0.2, 1.3],
                    [0.15, 1.42],
                    [0.085, 1.475],
                ],
                0.8,
                16
            ),
            srgb(look.shawl),
            (p) =>
                p.y < 1.3
                    ? [
                          ["chest", 0.5],
                          ["upperChest", 0.5],
                      ]
                    : [["upperChest", 1]]
        );
    f.add(
        tube(
            at("neck").add(new THREE.Vector3(0, -0.02, 0)),
            at("head").add(new THREE.Vector3(0, 0.03, 0)),
            0.042,
            0.04
        ),
        SKIN,
        "neck"
    );
    head(f, { hair, long: true });
    if (look.coiffe) {
        // The Arlésienne's hair: drawn up into a knot, wrapped with a ribbon.
        f.add(
            ball(new THREE.Vector3(0, 1.745, -0.035), 0.05, 0.045, 0.05),
            hair,
            "head"
        );
        f.add(
            turned(
                [
                    [0.058, 1.74],
                    [0.06, 1.775],
                    [0.04, 1.795],
                ],
                1,
                10,
                0,
                -0.035
            ),
            srgb(look.coiffe),
            "head"
        );
        f.add(
            tube(
                new THREE.Vector3(0, 1.75, -0.085),
                new THREE.Vector3(0, 1.6, -0.115),
                0.03,
                0.022,
                6
            ),
            srgb(look.coiffe),
            "head"
        );
    } else
        hat(
            f,
            look.hatKind || "bonnet",
            srgb(look.hat || "#3b2a22"),
            look.band && srgb(look.band)
        );
    return f;
}

function head(f, { hair, beard, beardColour, long }) {
    f.add(
        ball(new THREE.Vector3(0, 1.635, 0.008), 0.088, 0.11, 0.098),
        SKIN,
        "head"
    );
    f.add(
        ball(new THREE.Vector3(0, 1.622, 0.1), 0.014, 0.022, 0.02, 1),
        SKIN,
        "head"
    );
    // Hair: a cap over the back of the skull.
    f.add(
        ball(new THREE.Vector3(0, 1.665, -0.022), 0.093, 0.097, 0.096),
        hair,
        "head"
    );
    if (long)
        f.add(
            ball(new THREE.Vector3(0, 1.6, -0.05), 0.085, 0.085, 0.07),
            hair,
            "head"
        );
    // Two dabs for eyes and one for the mouth, dark as the painting's.
    for (const x of [-0.032, 0.032])
        f.add(
            ball(new THREE.Vector3(x, 1.652, 0.094), 0.009, 0.007, 0.006, 1),
            FEATURE,
            "head"
        );
    f.add(
        ball(
            new THREE.Vector3(0, 1.583, beard === "beard" ? 0.106 : 0.092),
            0.021,
            0.006,
            0.01,
            1
        ),
        FEATURE,
        "jaw"
    );
    const whiskers = srgb(beardColour || "#2b1a12");
    if (beard === "moustache" || beard === "beard")
        f.add(
            ball(new THREE.Vector3(0, 1.594, 0.094), 0.042, 0.012, 0.015, 1),
            whiskers,
            "head"
        );
    if (beard === "beard")
        f.add(
            ball(new THREE.Vector3(0, 1.556, 0.05), 0.07, 0.055, 0.062),
            whiskers,
            "head"
        );
}

function hat(f, kind, colour, band) {
    const TOP = 1.725;
    if (kind === "top") {
        f.add(disc(TOP, 0.135, 0.014, 1.08), colour, "head");
        f.add(
            turned(
                [
                    [0.082, TOP],
                    [0.08, TOP + 0.135],
                    [0.086, TOP + 0.15],
                    [0.001, TOP + 0.151],
                ],
                1.06,
                14
            ),
            colour,
            "head"
        );
        if (band)
            f.add(
                turned(
                    [
                        [0.084, TOP + 0.006],
                        [0.083, TOP + 0.034],
                    ],
                    1.06,
                    14
                ),
                band,
                "head"
            );
    } else if (kind === "bowler") {
        f.add(disc(TOP, 0.128, 0.014, 1.08), colour, "head");
        f.add(
            turned(
                [
                    [0.09, TOP],
                    [0.088, TOP + 0.05],
                    [0.07, TOP + 0.09],
                    [0.035, TOP + 0.108],
                    [0.001, TOP + 0.112],
                ],
                1.08,
                14
            ),
            colour,
            "head"
        );
    } else if (kind === "boater") {
        f.add(disc(TOP, 0.165, 0.012, 1.05, 20), colour, "head");
        f.add(
            turned(
                [
                    [0.092, TOP],
                    [0.092, TOP + 0.058],
                    [0.001, TOP + 0.059],
                ],
                1.06,
                16
            ),
            colour,
            "head"
        );
        if (band)
            f.add(
                turned(
                    [
                        [0.094, TOP + 0.006],
                        [0.094, TOP + 0.03],
                    ],
                    1.06,
                    16
                ),
                band,
                "head"
            );
    } else if (kind === "cap") {
        f.add(
            ball(new THREE.Vector3(0, TOP + 0.012, -0.004), 0.098, 0.04, 0.108),
            colour,
            "head"
        );
        f.add(
            ball(new THREE.Vector3(0, TOP - 0.008, 0.1), 0.06, 0.008, 0.04, 1),
            colour,
            "head"
        );
    } else if (kind === "bonnet") {
        f.add(disc(TOP - 0.005, 0.15, 0.012, 1.0, 18), colour, "head");
        f.add(
            turned(
                [
                    [0.085, TOP],
                    [0.075, TOP + 0.045],
                    [0.001, TOP + 0.06],
                ],
                1.05,
                14
            ),
            colour,
            "head"
        );
        if (band)
            f.add(
                turned(
                    [
                        [0.088, TOP + 0.004],
                        [0.082, TOP + 0.028],
                    ],
                    1.05,
                    14
                ),
                band,
                "head"
            );
    }
}

const PEOPLE = {
    // The strollers of the painting, and their neighbours.
    "gentleman-top-hat": {
        figure: man,
        height: 1.76,
        look: {
            coat: "#3a4a86",
            trousers: "#4c5890",
            frock: true,
            hatKind: "top",
            hat: "#2a3566",
            beard: "moustache",
        },
    },
    "gentleman-bowler": {
        figure: man,
        height: 1.72,
        look: {
            coat: "#4a3324",
            trousers: "#6a5a44",
            frock: true,
            hatKind: "bowler",
            hat: "#3a2a20",
            beard: "beard",
            beardColour: "#3a2416",
        },
    },
    "gentleman-boater": {
        figure: man,
        height: 1.7,
        look: {
            coat: "#54688c",
            trousers: "#c8bd9a",
            hatKind: "boater",
            hat: "#e2c56a",
            band: "#1b2540",
            beard: "moustache",
        },
    },
    painter: {
        figure: man,
        height: 1.71,
        look: {
            coat: "#2f5fae",
            trousers: "#3b4a78",
            smock: true,
            shirt: "#2f5fae",
            hatKind: "boater",
            hat: "#e8c95e",
            band: "#7a5a20",
            beard: "beard",
            beardColour: "#c2551c",
            hair: "#b5521c",
        },
    },
    waiter: {
        figure: man,
        height: 1.74,
        look: {
            coat: "#3a4474",
            sleeve: "#f1ede0",
            trousers: "#3a4474",
            apron: true,
            hatKind: "none",
            beard: "moustache",
            hair: "#1c1410",
        },
    },
    workman: {
        figure: man,
        height: 1.68,
        look: {
            coat: "#3e6a8e",
            trousers: "#5a4a3a",
            smock: true,
            shirt: "#3e6a8e",
            hatKind: "cap",
            hat: "#3c4660",
            beard: "moustache",
        },
    },
    arlesienne: {
        figure: woman,
        height: 1.62,
        look: {
            dress: "#3c4a80",
            shawl: "#f2ede0",
            coiffe: "#2a3360",
            hair: "#191009",
        },
    },
    "lady-red": {
        figure: woman,
        height: 1.6,
        look: {
            dress: "#b23420",
            trim: "#6a1c14",
            shawl: "#232838",
            hatKind: "bonnet",
            hat: "#2a2630",
            band: "#b23420",
        },
    },
    "lady-ochre": {
        figure: woman,
        height: 1.64,
        look: {
            dress: "#d9a436",
            trim: "#8a5a1c",
            bodice: "#e6c468",
            shawl: "#3a6a58",
            hatKind: "bonnet",
            hat: "#e2c56a",
            band: "#3a6a58",
        },
    },
    "lady-blue": {
        figure: woman,
        height: 1.61,
        look: {
            dress: "#3a558e",
            trim: "#1e2c54",
            shawl: "#e8dcc0",
            coiffe: "#1a1c2a",
            hair: "#3a2414",
        },
    },
};

// ---- export --------------------------------------------------------------------
async function exportVrm(name, { figure, height, look }) {
    const scale = height / 1.74;
    const geometry = figure(look).build();
    geometry.scale(scale, scale, scale);

    const bones = BONES.map(([boneName]) => {
        const bone = new THREE.Bone();
        bone.name = boneName;
        return bone;
    });
    BONES.forEach(([, parent, position], i) => {
        const world = new THREE.Vector3(...position).multiplyScalar(scale);
        if (parent) {
            const parentWorld = new THREE.Vector3(
                ...BONES[BONE_INDEX[parent]][2]
            ).multiplyScalar(scale);
            bones[i].position.copy(world.sub(parentWorld));
            bones[BONE_INDEX[parent]].add(bones[i]);
        } else bones[i].position.copy(world);
    });
    const material = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.95,
        metalness: 0,
        side: THREE.DoubleSide,
    });
    material.name = "Cloth";
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.name = "Body";
    const root = new THREE.Group();
    root.name = name;
    root.add(bones[0], mesh);
    root.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(bones));
    const scene = new THREE.Scene();
    scene.add(root);

    const glb = await new Promise((resolve, reject) =>
        new GLTFExporter().parse(scene, resolve, reject, { binary: true })
    );
    const bytes = Buffer.from(glb);
    const jsonLength = bytes.readUInt32LE(12);
    const json = JSON.parse(
        bytes.subarray(20, 20 + jsonLength).toString("utf8")
    );
    const rest = bytes.subarray(20 + jsonLength);
    const node = (boneName) => json.nodes.findIndex((n) => n.name === boneName);
    json.extensionsUsed = [...(json.extensionsUsed || []), "VRMC_vrm"];
    json.extensions = {
        ...(json.extensions || {}),
        VRMC_vrm: {
            specVersion: "1.0",
            meta: {
                name: `Arles 1888: ${name}`,
                version: "1",
                authors: ["Oncyber"],
                licenseUrl: "https://vrm.dev/licenses/1.0/",
                avatarPermission: "everyone",
                commercialUsage: "corporation",
                creditNotation: "unnecessary",
                modification: "allowModificationRedistribution",
            },
            humanoid: {
                humanBones: Object.fromEntries(
                    BONES.map(([boneName]) => [
                        boneName,
                        { node: node(boneName) },
                    ])
                ),
            },
        },
    };
    let text = Buffer.from(JSON.stringify(json), "utf8");
    if (text.length % 4)
        text = Buffer.concat([text, Buffer.alloc(4 - (text.length % 4), 0x20)]);
    const header = Buffer.alloc(20);
    header.writeUInt32LE(0x46546c67, 0);
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(20 + text.length + rest.length, 8);
    header.writeUInt32LE(text.length, 12);
    header.writeUInt32LE(0x4e4f534a, 16);
    const out = Buffer.concat([header, text, rest]);
    await writeFile(join(OUT, `${name}.vrm`), out);
    console.log(
        `${name}.vrm: ${(out.length / 1024).toFixed(0)} KB, ${
            geometry.getAttribute("position").count
        } vertices`
    );
}

await mkdir(OUT, { recursive: true });
for (const [name, person] of Object.entries(PEOPLE))
    await exportVrm(name, person);
await writeFile(
    join(OUT, "index.json"),
    JSON.stringify(
        Object.entries(PEOPLE).map(([name, p]) => ({ name, height: p.height }))
    )
);
