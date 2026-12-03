// The faces of the six big screens. Each is one canvas drawn in 2D and
// shown on a plane inside its frame. A face is made once, in prepare, and
// redrawn only when what it says changes (a second ticking over, a name
// arriving, a phase), so a busy plaza uploads a few small textures a second
// and creates none.
import * as THREE from "three/webgpu";
import { ACCENTS, PAINT } from "../palette.js";
import { SCREEN } from "../layout.js";

const W = 1024;
const H = 576;
const FONT = '"SpaceGrotesk", "Oncyber Game Sans", system-ui, sans-serif';
const css = (hex) => `#${hex.toString(16).padStart(6, "0")}`;

export function createScreens(booths, games) {
    const faces = booths.map((booth, i) => {
        const canvas = document.createElement("canvas");
        canvas.width = W;
        canvas.height = H;
        const ctx = canvas.getContext("2d");
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 4;
        texture.generateMipmaps = true;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        const material = new THREE.MeshBasicNodeMaterial({
            map: texture,
            fog: false,
        });
        material.userData.noInk = true;
        const mesh = new THREE.Mesh(
            new THREE.PlaneGeometry(SCREEN.width, SCREEN.height),
            material
        );
        mesh.name = `screen-${i}`;
        return {
            i,
            canvas,
            ctx,
            texture,
            material,
            mesh,
            key: "",
            game: games[i],
        };
    });

    function draw(face, view) {
        const { ctx, game } = face;
        const accent = ACCENTS[face.i % ACCENTS.length];
        // Backdrop: the booth's colour with soft diagonal bands.
        ctx.fillStyle = css(accent);
        ctx.fillRect(0, 0, W, H);
        ctx.save();
        ctx.globalAlpha = 0.14;
        ctx.fillStyle = "#ffffff";
        for (let x = -H; x < W; x += 90) {
            ctx.beginPath();
            ctx.moveTo(x, H);
            ctx.lineTo(x + 45, H);
            ctx.lineTo(x + 45 + H, 0);
            ctx.lineTo(x + H, 0);
            ctx.fill();
        }
        ctx.restore();
        // Panel.
        round(ctx, 36, 30, W - 72, H - 60, 34);
        ctx.fillStyle = css(PAINT.cream);
        ctx.fill();
        ctx.lineWidth = 8;
        ctx.strokeStyle = css(PAINT.ink);
        ctx.stroke();

        ctx.fillStyle = css(PAINT.ink);
        ctx.textBaseline = "alphabetic";
        ctx.textAlign = "left";
        ctx.font = `700 64px ${FONT}`;
        ctx.fillText(game.title, 80, 116);
        chip(ctx, W - 80, 64, phaseLabel(view), accent);

        const p = view.phase;
        if (p === "idle") {
            icon(ctx, game.id, 250, 330, accent);
            ctx.font = `500 34px ${FONT}`;
            wrap(ctx, game.how, 480, 250, 460, 44);
            ctx.font = `700 34px ${FONT}`;
            ctx.fillText("Step on the stage to play", 480, 420);
            ctx.font = `500 26px ${FONT}`;
            ctx.globalAlpha = 0.6;
            ctx.fillText(
                `${game.minPlayers === 1 ? "1" : game.minPlayers} to ${
                    game.maxPlayers
                } players`,
                480,
                462
            );
            ctx.globalAlpha = 1;
        } else if (p === "gather") {
            ctx.font = `700 150px ${FONT}`;
            ctx.textAlign = "center";
            ctx.fillText(String(Math.ceil(view.left)), 230, 360);
            ctx.font = `500 28px ${FONT}`;
            ctx.fillText("starting", 230, 410);
            ctx.textAlign = "left";
            ctx.font = `700 32px ${FONT}`;
            ctx.fillText(
                `On the stage: ${view.gathered.length} / ${game.maxPlayers}`,
                430,
                200
            );
            names(ctx, view.gathered.map(view.nameOf), 430, 250);
        } else if (p === "intro") {
            ctx.textAlign = "center";
            ctx.font = `700 200px ${FONT}`;
            ctx.fillText(String(Math.max(1, Math.ceil(-view.t))), W / 2, 380);
            ctx.font = `500 34px ${FONT}`;
            ctx.fillText(game.how, W / 2, 470);
        } else if (p === "play") {
            ctx.font = `700 120px ${FONT}`;
            ctx.textAlign = "center";
            ctx.fillText(String(Math.max(0, Math.ceil(view.left))), 200, 330);
            ctx.font = `500 26px ${FONT}`;
            ctx.fillText("seconds", 200, 372);
            ctx.textAlign = "left";
            rows(ctx, view.standings, view.nameOf, game.kind, 420, 190, 6);
        } else if (p === "results") {
            ctx.font = `700 40px ${FONT}`;
            ctx.textAlign = "center";
            ctx.fillText("Results", W / 2, 190);
            podium(ctx, view.standings, view.nameOf, game.kind);
        }
    }

    return {
        faces,
        /**
         * Once a frame per screen, with what it should say. Redraws only
         * when the text changes.
         */
        update(i, view) {
            const face = faces[i];
            const key = keyOf(view);
            if (key === face.key) return;
            face.key = key;
            draw(face, view);
            face.texture.needsUpdate = true;
        },
        dispose() {
            for (const f of faces) {
                f.texture.dispose();
                f.material.dispose();
                f.mesh.geometry.dispose();
            }
        },
    };
}

function keyOf(v) {
    const names = (ids) => ids.map(v.nameOf).join("|");
    if (v.phase === "idle") return "idle";
    if (v.phase === "gather")
        return `g${Math.ceil(v.left)}:${names(v.gathered)}`;
    if (v.phase === "intro") return `i${Math.ceil(-v.t)}`;
    const s = (v.standings || [])
        .map((r) => `${v.nameOf(r.id)}:${r.place}:${r.score}:${r.out ? 1 : 0}`)
        .join("|");
    if (v.phase === "play") return `p${Math.ceil(v.left)}:${s}`;
    return `r:${s}`;
}

function phaseLabel(v) {
    return {
        idle: "Open",
        gather: "Joining",
        intro: "Get ready",
        play: "Live",
        results: "Results",
    }[v.phase];
}

function round(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

function chip(ctx, right, top, text, accent) {
    ctx.font = `700 26px ${FONT}`;
    const w = ctx.measureText(text).width + 40;
    round(ctx, right - w, top, w, 46, 23);
    ctx.fillStyle = css(PAINT.ink);
    ctx.fill();
    ctx.fillStyle = css(accent);
    ctx.textAlign = "center";
    ctx.fillText(text, right - w / 2, top + 32);
    ctx.textAlign = "left";
    ctx.fillStyle = css(PAINT.ink);
}

function wrap(ctx, text, x, y, width, line) {
    const words = String(text).split(" ");
    let row = "";
    for (const word of words) {
        const next = row ? `${row} ${word}` : word;
        if (ctx.measureText(next).width > width && row) {
            ctx.fillText(row, x, y);
            y += line;
            row = word;
        } else row = next;
    }
    if (row) ctx.fillText(row, x, y);
}

const clip = (s, n = 16) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function names(ctx, list, x, y) {
    ctx.font = `500 30px ${FONT}`;
    list.slice(0, 8).forEach((name, k) => {
        const col = k % 2;
        const row = Math.floor(k / 2);
        ctx.fillText(clip(name), x + col * 270, y + row * 46);
    });
}

function rows(ctx, standings = [], nameOf, kind, x, y, max) {
    ctx.font = `500 32px ${FONT}`;
    standings.slice(0, max).forEach((r, k) => {
        ctx.globalAlpha = r.out ? 0.45 : 1;
        ctx.fillText(`${r.place}. ${clip(nameOf(r.id))}`, x, y + k * 50);
        ctx.textAlign = "right";
        ctx.fillText(
            kind === "score" ? String(r.score) : r.out ? "out" : "in",
            x + 520,
            y + k * 50
        );
        ctx.textAlign = "left";
    });
    ctx.globalAlpha = 1;
}

function podium(ctx, standings = [], nameOf, kind) {
    const spots = [
        { place: 2, x: W / 2 - 280, h: 120 },
        { place: 1, x: W / 2, h: 170 },
        { place: 3, x: W / 2 + 280, h: 90 },
    ];
    const colors = [PAINT.sun, PAINT.steel, PAINT.wood];
    for (const s of spots) {
        const r = standings[s.place - 1];
        const base = H - 70;
        round(ctx, s.x - 120, base - s.h, 240, s.h, 18);
        ctx.fillStyle = css(colors[s.place - 1]);
        ctx.fill();
        ctx.lineWidth = 6;
        ctx.strokeStyle = css(PAINT.ink);
        ctx.stroke();
        ctx.fillStyle = css(PAINT.ink);
        ctx.textAlign = "center";
        ctx.font = `700 54px ${FONT}`;
        ctx.fillText(String(s.place), s.x, base - s.h + 62);
        if (r) {
            ctx.font = `700 30px ${FONT}`;
            ctx.fillText(clip(nameOf(r.id), 14), s.x, base - s.h - 46);
            ctx.font = `500 24px ${FONT}`;
            ctx.fillText(
                kind === "score"
                    ? `${r.score}`
                    : r.out
                    ? `${r.outAt.toFixed(1)} s`
                    : "survived",
                s.x,
                base - s.h - 14
            );
        }
    }
    ctx.textAlign = "left";
}

/** A small picture per game, drawn with shapes (no images). */
function icon(ctx, id, cx, cy, accent) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.lineWidth = 8;
    ctx.strokeStyle = css(PAINT.ink);
    const fill = (c) => {
        ctx.fillStyle = css(c);
        ctx.fill();
        ctx.stroke();
    };
    ctx.beginPath();
    ctx.arc(0, 0, 130, 0, Math.PI * 2);
    fill(PAINT.white);
    if (id === "spin-sweep") {
        ctx.rotate(-0.4);
        round(ctx, -110, -14, 220, 28, 14);
        fill(PAINT.coral);
        ctx.beginPath();
        ctx.arc(0, 0, 26, 0, Math.PI * 2);
        fill(PAINT.sun);
    } else if (id === "tile-tumble") {
        const cs = [
            PAINT.coral,
            PAINT.sun,
            PAINT.leaf,
            PAINT.sky,
            PAINT.grape,
            PAINT.pink,
            PAINT.teal,
            PAINT.sun,
            PAINT.coral,
        ];
        for (let k = 0; k < 9; k++) {
            round(
                ctx,
                -84 + (k % 3) * 58,
                -84 + Math.floor(k / 3) * 58,
                50,
                50,
                8
            );
            fill(cs[k]);
        }
    } else if (id === "gem-shower") {
        for (const [x, y, s, c] of [
            [-40, -30, 1, PAINT.sky],
            [45, 10, 0.8, PAINT.pink],
            [-10, 55, 0.7, PAINT.leaf],
        ]) {
            ctx.beginPath();
            ctx.moveTo(x, y - 44 * s);
            ctx.lineTo(x + 36 * s, y);
            ctx.lineTo(x, y + 44 * s);
            ctx.lineTo(x - 36 * s, y);
            ctx.closePath();
            fill(c);
        }
    } else if (id === "quick-draw") {
        ctx.beginPath();
        ctx.arc(0, -20, 62, 0, Math.PI * 2);
        fill(PAINT.leaf);
        round(ctx, -40, 50, 80, 36, 10);
        fill(PAINT.steel);
        ctx.fillStyle = css(PAINT.white);
        ctx.font = `700 44px ${FONT}`;
        ctx.textAlign = "center";
        ctx.fillText("GO", 0, -4);
    } else if (id === "shadow-drop") {
        ctx.beginPath();
        ctx.ellipse(0, 70, 90, 22, 0, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(29,26,46,0.35)";
        ctx.fill();
        round(ctx, -60, -90, 120, 110, 30);
        fill(PAINT.grape);
    } else if (id === "pump-pop") {
        ctx.beginPath();
        ctx.ellipse(0, -30, 70, 82, 0, 0, Math.PI * 2);
        fill(PAINT.pink);
        round(ctx, -14, 52, 28, 60, 6);
        fill(PAINT.steel);
    } else {
        ctx.beginPath();
        ctx.arc(0, 0, 60, 0, Math.PI * 2);
        fill(accent);
    }
    ctx.restore();
}
