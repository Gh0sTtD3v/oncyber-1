// The six booths: a big framed screen on legs with a stepped cube base at
// each foot, and in front of it a round cream stage with a terraced rim in
// the booth's colour. The screen's face is left empty (another module puts
// the picture in, at Plaza.screens[i]); a dark back panel closes it.
import * as THREE from "three/webgpu";
import { ACCENTS, PAINT } from "../palette.js";
import { ARENA_RADIUS, BOOTHS, SCREEN, STAGE_HEIGHT } from "../layout.js";
import { KIND, place, tint } from "./kit.js";
import { SCREEN_LEG, STAGE_TIERS } from "./plan.js";
import { CANDY } from "./candy.js";

export function buildBooths(B, S, { openStages = [] } = {}) {
    const W = SCREEN.width,
        H = SCREEN.height,
        lift = SCREEN.lift;
    const t = 0.55; // frame bar thickness
    const fd = 0.62; // frame depth
    const fz = -0.06; // frame centre (front at +0.25: the face sits in a recess)
    for (const b of BOOTHS) {
        const accent = ACCENTS[b.index];
        const dark = tint(accent, -0.35);
        const M = new THREE.Matrix4().compose(
            new THREE.Vector3(b.screen.x, 0, b.screen.z),
            new THREE.Quaternion().setFromAxisAngle(
                new THREE.Vector3(0, 1, 0),
                b.facing
            ),
            new THREE.Vector3(1, 1, 1)
        );
        const cy = lift + H / 2;
        // Frame bars (top and bottom run the full width).
        const bar = { color: accent, bevel: 0.13, gloss: 0.18, ao: 0 };
        B.box(
            {
                ...bar,
                x: 0,
                y: lift + H + t / 2,
                z: fz,
                w: W + t * 2,
                h: t,
                d: fd,
            },
            M
        );
        B.box(
            { ...bar, x: 0, y: lift - t / 2, z: fz, w: W + t * 2, h: t, d: fd },
            M
        );
        for (const s of [-1, 1])
            B.box(
                {
                    ...bar,
                    x: s * (W / 2 + t / 2),
                    y: cy,
                    z: fz,
                    w: t,
                    h: H,
                    d: fd,
                },
                M
            );
        // A lighter lip round the opening, inset.
        const lip = { color: tint(accent, 0.45), bevel: 0.03, ao: 0 };
        B.box(
            {
                ...lip,
                x: 0,
                y: lift + H + 0.05,
                z: 0.12,
                w: W + 0.2,
                h: 0.1,
                d: 0.3,
            },
            M
        );
        B.box(
            {
                ...lip,
                x: 0,
                y: lift - 0.05,
                z: 0.12,
                w: W + 0.2,
                h: 0.1,
                d: 0.3,
            },
            M
        );
        for (const s of [-1, 1])
            B.box(
                {
                    ...lip,
                    x: s * (W / 2 + 0.05),
                    y: cy,
                    z: 0.12,
                    w: 0.1,
                    h: H,
                    d: 0.3,
                },
                M
            );
        // Back panel and back cover.
        B.box(
            {
                x: 0,
                y: cy,
                z: -0.22,
                w: W + 0.3,
                h: H + 0.3,
                d: 0.12,
                color: tint(PAINT.ink, 0.12),
                bevel: 0,
                ao: 0,
            },
            M
        );
        B.box(
            {
                x: 0,
                y: cy,
                z: -0.33,
                w: W + t * 1.6,
                h: H + t * 1.6,
                d: 0.1,
                color: dark,
                bevel: 0.04,
                ao: 0,
            },
            M
        );
        // Bolts at the frame's corners.
        for (const sx of [-1, 1])
            for (const sy of [-1, 1])
                B.add(
                    S.ball,
                    M.clone().multiply(
                        place({
                            x: sx * (W / 2 + t / 2),
                            y: cy + sy * (H / 2 + t / 2),
                            z: fz + fd / 2,
                            sx: 0.16,
                            sy: 0.16,
                            sz: 0.08,
                        })
                    ),
                    { color: PAINT.cream, ao: 0 }
                );
        // Marquee bulbs along the top bar (they glow a little for the bloom).
        const nb = 9;
        for (let k = 0; k < nb; k++) {
            const x = (k / (nb - 1) - 0.5) * (W + t * 0.6);
            B.add(
                S.ball,
                M.clone().multiply(
                    place({
                        x,
                        y: lift + H + t / 2,
                        z: fz + fd / 2 + 0.02,
                        sx: 0.13,
                        sy: 0.13,
                        sz: 0.1,
                    })
                ),
                { color: tint(PAINT.sun, 0.55), glow: 0.9, ao: 0 }
            );
        }
        // Legs: steel posts with a brace, standing in stepped cube bases.
        for (const s of [-1, 1]) {
            const x = s * SCREEN_LEG;
            B.box(
                {
                    x,
                    y: lift / 2 + 0.2,
                    z: fz - 0.05,
                    w: 0.42,
                    h: lift,
                    d: 0.42,
                    color: PAINT.steel,
                    bevel: 0.06,
                    base: 0.75,
                },
                M
            );
            B.rod(
                S.cyl8,
                new THREE.Vector3(x, 0.9, fz - 0.05),
                new THREE.Vector3(x - s * 1.3, lift - 0.1, fz - 0.05),
                0.08,
                { color: PAINT.steelDark, ao: 0 },
                M
            );
            // Stepped base: three terraced cubes, candy + accent.
            B.box(
                {
                    x,
                    y: 0.2,
                    z: fz,
                    w: 1.7,
                    h: 0.4,
                    d: 1.7,
                    color: CANDY.white,
                    bevel: 0.05,
                },
                M
            );
            B.box(
                {
                    x,
                    y: 0.55,
                    z: fz,
                    w: 1.2,
                    h: 0.3,
                    d: 1.2,
                    color: tint(accent, 0.25),
                    bevel: 0.05,
                    base: 0.4,
                },
                M
            );
            B.box(
                {
                    x: x + s * 0.35,
                    y: 0.55,
                    z: fz + 0.5,
                    w: 0.5,
                    h: 0.3,
                    d: 0.5,
                    color: CANDY.sand,
                    bevel: 0.04,
                    base: 0.4,
                },
                M
            );
            B.box(
                {
                    x,
                    y: 0.82,
                    z: fz,
                    w: 0.75,
                    h: 0.24,
                    d: 0.75,
                    color: CANDY.white,
                    bevel: 0.04,
                    base: 0.7,
                },
                M
            );
        }

        // The stage: cream top with an inset ring line, terraced rim.
        const segs = 48;
        const stageGeo = (S.stageCyl ??= new THREE.CylinderGeometry(
            1,
            1,
            1,
            segs,
            1
        ));
        const [top, mid, low] = STAGE_TIERS;
        const at = (r, h, opts) =>
            B.add(
                stageGeo,
                place({
                    x: b.arena.x,
                    y: h / 2,
                    z: b.arena.z,
                    ry: b.facing,
                    sx: r,
                    sy: h,
                    sz: r,
                }),
                opts
            );
        if (openStages.includes(b.index)) {
            // The game draws its own floor (a pit): walls and rim rings only.
            const wallGeo = (S.stageWall ??= new THREE.CylinderGeometry(
                1,
                1,
                1,
                segs,
                1,
                true
            ));
            const ring = (r, h, opts) => {
                const g = new THREE.RingGeometry(ARENA_RADIUS / r, 1, segs, 1);
                g.rotateX(-Math.PI / 2);
                B.add(
                    g,
                    place({
                        x: b.arena.x,
                        y: h,
                        z: b.arena.z,
                        ry: b.facing,
                        sx: r,
                        sy: 1,
                        sz: r,
                    }),
                    opts
                );
            };
            const wall = (r, h, opts) =>
                B.add(
                    wallGeo,
                    place({
                        x: b.arena.x,
                        y: h / 2,
                        z: b.arena.z,
                        ry: b.facing,
                        sx: r,
                        sy: h,
                        sz: r,
                    }),
                    opts
                );
            const lowPaint = { color: tint(accent, -0.12), base: 0, ao: 0.35 };
            const midPaint = {
                color: tint(accent, 0.18),
                base: low.y,
                ao: 0.3,
            };
            wall(low.r, low.y, lowPaint);
            ring(low.r, low.y, lowPaint);
            wall(mid.r, mid.y, midPaint);
            ring(mid.r, mid.y, midPaint);
            wall(top.r, top.y, { color: PAINT.stageRim, base: mid.y, ao: 0.3 });
            continue;
        }
        at(low.r, low.y, { color: tint(accent, -0.12), base: 0, ao: 0.35 });
        at(mid.r, mid.y, { color: tint(accent, 0.18), base: low.y, ao: 0.3 });
        at(top.r, top.y, {
            color: PAINT.stage,
            color2: PAINT.stageRim,
            kind: KIND.stage,
            lpScale: [ARENA_RADIUS, STAGE_HEIGHT, ARENA_RADIUS],
            base: mid.y,
            ao: 0.3,
        });
    }
}
