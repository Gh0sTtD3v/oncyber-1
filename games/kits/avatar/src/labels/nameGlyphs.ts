// Browser glyph atlas from Oncyber frontend/features/name-tags/nameTags.
// Keep joined scripts intact and measure atlas letters as they are drawn.
import * as THREE from "three";
import { coverageToSdf } from "./nameSdf.ts";
import {
    type Glyph,
    type TagText,
    fitLetters,
    fitName,
    needsShaping,
} from "./nameLayout.ts";
const FAMILY =
    '"Oncyber Sans", "Aeonik", "SpaceGrotesk", "SpaceGrotesk Fallback", "Helvetica Neue", Arial, sans-serif';
const WEIGHT = 500,
    GLYPH_PX = 42,
    BUFFER = 7,
    RADIUS = 7,
    MAX_GLYPHS = 30;
const ROW_PX = Math.ceil(GLYPH_PX * 1.45) + 2 * BUFFER;

const T = { maxNameEm: 11 };
export function nameGlyphs(redraw: () => void, GLYPH_ATLAS = 1024) {
    // Glyphs: coverage drawn by the browser, turned into distance.
    const scratch = document.createElement("canvas");
    // Wide enough for a whole shaped name (see needsShaping).
    scratch.width = Math.ceil(GLYPH_PX * (T.maxNameEm + 1)) + 2 * BUFFER;
    scratch.height = ROW_PX;
    const context = scratch.getContext("2d", {
        willReadFrequently: true,
    });
    if (!context) throw new Error("Name tag glyphs unavailable");
    const scratchContext = context;
    const fontCss = `${WEIGHT} ${GLYPH_PX}px ${FAMILY}`;
    const glyphData = new Uint8Array(GLYPH_ATLAS * GLYPH_ATLAS);
    const glyphTexture = new THREE.DataTexture(
        glyphData,
        GLYPH_ATLAS,
        GLYPH_ATLAS,
        THREE.RedFormat,
        THREE.UnsignedByteType
    );
    glyphTexture.minFilter = THREE.LinearFilter;
    glyphTexture.magFilter = THREE.LinearFilter;
    glyphTexture.generateMipmaps = false;
    glyphTexture.flipY = false;
    glyphTexture.needsUpdate = true;
    let glyphs = new Map<string, Glyph>();
    let texts = new Map<string, TagText>();
    let capHeight = 0.7;
    let shelfX = 0;
    let shelfY = 0;
    let generation = 0,
        dirty = true;

    const resetGlyphs = () => {
        glyphs = new Map();
        texts = new Map();
        glyphData.fill(0);
        shelfX = shelfY = 0;
        generation++;
        scratchContext.font = fontCss;
        const cap = scratchContext.measureText("H").actualBoundingBoxAscent;
        if (cap > 0) capHeight = cap / GLYPH_PX;
        dirty = true;
    };

    function rasterGlyph(char: string): Glyph | null {
        const ctx = scratchContext;
        ctx.font = fontCss;
        ctx.textBaseline = "alphabetic";
        ctx.textAlign = "left";
        const m = ctx.measureText(char);
        const ascent = Math.ceil(m.actualBoundingBoxAscent || 0);
        const descent = Math.ceil(m.actualBoundingBoxDescent || 0);
        const left = Math.ceil(m.actualBoundingBoxLeft || 0);
        const inkWidth = Math.min(
            scratch.width - 2 * BUFFER,
            Math.ceil((m.actualBoundingBoxRight || 0) + left)
        );
        const inkHeight = Math.min(ROW_PX - 2 * BUFFER, ascent + descent);
        if (inkWidth <= 0 || inkHeight <= 0)
            return {
                u: 0,
                v: 0,
                du: 0,
                dv: 0,
                left: 0,
                top: 0,
                width: 0,
                height: 0,
            };
        const w = inkWidth + 2 * BUFFER;
        const h = inkHeight + 2 * BUFFER;
        if (shelfX + w > GLYPH_ATLAS) {
            shelfX = 0;
            shelfY += ROW_PX;
        }
        if (shelfY + ROW_PX > GLYPH_ATLAS) return null;
        ctx.clearRect(0, 0, w, h);
        // Ink for measuring a glyph's shape into the distance field; the
        // tag's colour is the material's, from the tokens.
        ctx.fillStyle = "#fff";
        ctx.fillText(char, BUFFER + left, BUFFER + ascent);
        const pixels = ctx.getImageData(0, 0, w, h).data;
        const alpha = new Uint8Array(w * h);
        for (let i = 0; i < alpha.length; i++) alpha[i] = pixels[i * 4 + 3];
        const field = coverageToSdf(alpha, w, h, RADIUS);
        for (let row = 0; row < h; row++)
            glyphData.set(
                field.subarray(row * w, row * w + w),
                (shelfY + row) * GLYPH_ATLAS + shelfX
            );
        const glyph: Glyph = {
            u: shelfX / GLYPH_ATLAS,
            v: shelfY / GLYPH_ATLAS,
            du: w / GLYPH_ATLAS,
            dv: h / GLYPH_ATLAS,
            left: (-left - BUFFER) / GLYPH_PX,
            top: (ascent + BUFFER) / GLYPH_PX,
            width: w / GLYPH_PX,
            height: h / GLYPH_PX,
        };
        shelfX += w + 1;
        // A new glyph is drawn this frame: upload it with this frame.
        dirty = true;
        return glyph;
    }

    const measure = (text: string) => {
        scratchContext.font = fontCss;
        return scratchContext.measureText(text).width / GLYPH_PX;
    };

    function textFor(name: string): TagText | null {
        const cached = texts.get(name);
        if (cached) return cached;
        if (texts.size > 512) texts.clear();
        if (needsShaping(name)) {
            // The browser shapes the whole run, joining and ordering it.
            const fittedName = fitName(Array.from(name), measure);
            const key = `\u0001${fittedName}`;
            let run = glyphs.get(key);
            if (!run) {
                const made = rasterGlyph(fittedName);
                if (!made) return null;
                run = made;
                glyphs.set(key, run);
            }
            const text = {
                glyphs: [{ glyph: run, x: 0 }],
                width: measure(fittedName),
            };
            texts.set(name, text);
            return text;
        }
        const fitted = fitLetters(
            Array.from(name).slice(0, MAX_GLYPHS).join(""),
            measure
        );
        const placed: TagText["glyphs"] = [];
        for (const char of fitted.text) {
            let glyph = glyphs.get(char);
            if (!glyph) {
                const made = rasterGlyph(char);
                if (!made) return null;
                glyph = made;
                glyphs.set(char, glyph);
            }
            placed.push({ glyph, x: fitted.positions[placed.length] });
        }
        const text = { glyphs: placed, width: fitted.width };
        texts.set(name, text);
        return text;
    }

    let disposed = false;
    function fontsReady() {
        if (disposed) return;
        resetGlyphs();
        redraw();
    }
    resetGlyphs();
    // The same face can finish before the first host frame.
    document.fonts
        ?.load(fontCss)
        .then(fontsReady)
        .catch(() => {});
    document.fonts?.addEventListener("loadingdone", fontsReady);
    return {
        texture: glyphTexture,
        reset: resetGlyphs,
        textFor,
        get generation() {
            return generation;
        },
        get capHeight() {
            return capHeight;
        },
        upload() {
            if (dirty) {
                glyphTexture.needsUpdate = true;
                dirty = false;
            }
        },
        dispose() {
            disposed = true;
            document.fonts?.removeEventListener("loadingdone", fontsReady);
            glyphTexture.dispose();
        },
    };
}
