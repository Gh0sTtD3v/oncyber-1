// Screens: a canvas on a plane, drawn like the exchange's own terminal
// (pale page, white cards, black type, the four inks), with regions that a
// click on the plane lands in.
// tokens-ok-file: the exchange's own colours, drawn on canvases in 3D.
import * as THREE from "three";

export const INK = {
    page: "#f2f2f4",
    card: "#ffffff",
    line: "#e4e4e8",
    chip: "#ebebee",
    text: "#111111",
    muted: "#86868c",
    up: "#16a05a",
    down: "#e0322b",
    cyan: "#00b5e2",
    magenta: "#e4007c",
    yellow: "#ffd100",
    black: "#111111",
};
const SANS = '"Space Grotesk", "Helvetica Neue", Arial, sans-serif';
const MONO = '"Space Mono", ui-monospace, Menlo, monospace';

/** A screen: spec from layout.js, and how to draw it. */
export function createScreen(name, spec, draw) {
    const [W, H] = spec.px;
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    const material = new THREE.MeshBasicMaterial({
        map: texture,
        toneMapped: false,
    });
    const geometry = new THREE.PlaneGeometry(spec.w, spec.h);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(spec.x, spec.y, spec.z);
    mesh.rotation.y = spec.yaw;
    mesh.name = `screen:${name}`;
    mesh.userData.screen = name;
    const regions = [];
    const g = painter(ctx, regions);
    return {
        name,
        spec,
        mesh,
        canvas,
        texture,
        regions,
        /** Draw the screen from the feed and the shared state. */
        redraw(model) {
            regions.length = 0;
            ctx.save();
            draw(g, model, W, H);
            ctx.restore();
            texture.needsUpdate = true;
        },
        /** The region under a point of the plane (uv from a raycast). */
        hit(uv) {
            const x = uv.x * W,
                y = (1 - uv.y) * H;
            for (let i = regions.length - 1; i >= 0; i--) {
                const r = regions[i];
                if (x >= r.x && y >= r.y && x <= r.x + r.w && y <= r.y + r.h)
                    return r;
            }
            return null;
        },
        dispose() {
            texture.dispose();
            material.dispose();
            geometry.dispose();
        },
    };
}

/** Drawing helpers over a 2D context; `regions` collects what can be clicked. */
function painter(ctx, regions) {
    const g = {
        ctx,
        fill(color, x, y, w, h, r = 0) {
            ctx.fillStyle = color;
            if (!r) return ctx.fillRect(x, y, w, h);
            ctx.beginPath();
            ctx.roundRect(x, y, w, h, r);
            ctx.fill();
        },
        stroke(color, x, y, w, h, r = 0, width = 2) {
            ctx.strokeStyle = color;
            ctx.lineWidth = width;
            ctx.beginPath();
            ctx.roundRect(
                x + width / 2,
                y + width / 2,
                w - width,
                h - width,
                r
            );
            ctx.stroke();
        },
        card(x, y, w, h, r = 22) {
            g.fill(INK.card, x, y, w, h, r);
        },
        text(value, x, y, options = {}) {
            const {
                size = 24,
                weight = 400,
                color = INK.text,
                align = "left",
                mono = false,
                baseline = "alphabetic",
                max,
            } = options;
            ctx.font = `${weight} ${size}px ${mono ? MONO : SANS}`;
            ctx.fillStyle = color;
            ctx.textAlign = align;
            ctx.textBaseline = baseline;
            let text = String(value);
            if (max)
                while (text.length > 1 && ctx.measureText(text).width > max)
                    text = text.slice(0, -2) + "…";
            ctx.fillText(text, x, y);
            return ctx.measureText(text).width;
        },
        width(value, size = 24, weight = 400, mono = false) {
            ctx.font = `${weight} ${size}px ${mono ? MONO : SANS}`;
            return ctx.measureText(String(value)).width;
        },
        /** Something that can be clicked: what to do is `action`. */
        region(x, y, w, h, action, label = "", active = false) {
            regions.push({ x, y, w, h, action, label, active });
        },
        button(label, x, y, w, h, action, options = {}) {
            const { dark = false, active = false, size = 24 } = options;
            g.fill(
                dark ? INK.black : active ? INK.card : INK.chip,
                x,
                y,
                w,
                h,
                h / 2
            );
            if (active && !dark) g.stroke(INK.text, x, y, w, h, h / 2, 2);
            g.text(label, x + w / 2, y + h / 2 + 1, {
                size,
                weight: 500,
                align: "center",
                baseline: "middle",
                color: dark ? "#ffffff" : INK.text,
            });
            if (action) g.region(x, y, w, h, action, label, active);
        },
        /** A row of tabs in a pale tray; `current` is the active id. */
        tabs(items, current, x, y, h, onPick, size = 24) {
            let width = 12;
            const widths = items.map(
                ([, label]) => g.width(label, size, 500) + 44
            );
            width += widths.reduce((a, b) => a + b + 6, 0);
            g.fill(INK.chip, x, y, width, h, 14);
            let at = x + 6;
            items.forEach(([id, label], i) => {
                const w = widths[i];
                if (id === current) g.fill(INK.card, at, y + 6, w, h - 12, 10);
                g.text(label, at + w / 2, y + h / 2 + 1, {
                    size,
                    weight: 500,
                    align: "center",
                    baseline: "middle",
                    color: id === current ? INK.text : INK.muted,
                });
                g.region(at, y, w, h, () => onPick(id), label, id === current);
                at += w + 6;
            });
            return width;
        },
        /** A Credit: 64 inks as 384 hex digits, in a white square. */
        credit(inks, x, y, size, options = {}) {
            const { frame = true } = options;
            if (frame) g.fill("#ffffff", x, y, size, size, size * 0.06);
            if (!inks) {
                g.fill(
                    INK.chip,
                    x + size * 0.25,
                    y + size * 0.25,
                    size / 2,
                    size / 2
                );
                return;
            }
            const inner = frame ? size * 0.5 : size;
            const cell = inner / 8;
            const ox = x + (size - inner) / 2,
                oy = y + (size - inner) / 2;
            for (let i = 0; i < 64; i++) {
                const hex = inks.slice(i * 6, i * 6 + 6);
                if (hex === "ffffff") continue;
                ctx.fillStyle = `#${hex}`;
                ctx.fillRect(
                    Math.floor(ox + (i % 8) * cell),
                    Math.floor(oy + Math.floor(i / 8) * cell),
                    Math.ceil(cell),
                    Math.ceil(cell)
                );
            }
        },
        /** The exchange's mark: four ink squares. */
        mark(x, y, size) {
            const s = size / 2;
            g.fill(INK.cyan, x, y, s, s);
            g.fill(INK.magenta, x + s, y, s, s);
            g.fill(INK.yellow, x, y + s, s, s);
            g.fill(INK.black, x + s, y + s, s, s);
        },
    };
    return g;
}

// ------------------------------------------------------------- numbers

export const eth = (value, digits) => {
    if (value === null || value === undefined || !Number.isFinite(value))
        return "–";
    if (digits !== undefined) return value.toFixed(digits);
    if (value === 0) return "0";
    if (value < 0.0001) return value.toFixed(8);
    if (value < 0.01) return value.toFixed(5);
    if (value < 1) return value.toFixed(4);
    return value.toFixed(3);
};
export const count = (value) =>
    Number.isFinite(value) ? Math.round(value).toLocaleString("en-US") : "–";
export const usd = (value) =>
    Number.isFinite(value)
        ? `$${value.toLocaleString("en-US", {
              maximumFractionDigits: value < 10 ? 2 : 0,
              minimumFractionDigits: value < 10 ? 2 : 0,
          })}`
        : "–";
export const pct = (value, digits = 1) =>
    Number.isFinite(value) ? `${value.toFixed(digits)}%` : "–";

/** "5m", "3h", "2d": how long ago, or how long left. */
export function span(ms) {
    const s = Math.max(0, Math.round(Math.abs(ms) / 1000));
    if (s < 60) return `${s}s`;
    if (s < 3600) return `${Math.round(s / 60)}m`;
    if (s < 86400) return `${Math.round(s / 3600)}h`;
    return `${Math.round(s / 86400)}d`;
}
