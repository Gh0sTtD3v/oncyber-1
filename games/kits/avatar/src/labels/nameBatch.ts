// One instanced draw for players and characters. In-scene labels use the
// normal depth buffer. A custom compositor can supply its own depth and colour.
import * as T from "three";
import type { NameTagWave } from "../tag.ts";
import type { CharacterTag } from "../characterTag.ts";
import { nameGlyphs } from "./nameGlyphs.ts";
import {
    drawnDepth,
    emMetres,
    layoutTag,
    tagName,
    type Quad,
    shortcutWidth,
    KIND_KEY,
    KIND_CHIP,
    KIND_WAVE,
} from "./nameLayout.ts";

const vertexShader = `
    attribute vec4 anchor, quad, rect;
    attribute vec2 kindAlpha;
    uniform vec2 pixel;
    varying vec2 coord, piece;
    varying vec4 box;
    varying vec2 style;
    void main(){
        coord=uv;
        piece=kindAlpha.x==3. ? rect.zw : quad.zw;
        box=rect;
        style=kindAlpha;
        vec2 p=anchor.xy+(quad.xy+position.xy*quad.zw)*anchor.w*pixel;
        gl_Position=vec4(p,anchor.z,1.);
    }
`;

const fragmentShader = `
    uniform sampler2D field, pictures, worldDepth, worldColor;
    uniform float exposure;
    uniform vec3 fill, ink;
    uniform vec2 texel;
    uniform bool distorted;
    varying vec2 coord, piece;
    varying vec4 box;
    varying vec2 style;
    float display(float linear){
        return linear<.0031308 ? linear*12.92 : 1.055*pow(linear,1./2.4)-.055;
    }
    void main(){
        vec2 centre=coord-.5;
        #if !defined(NAMEPLATE) && !defined(IN_SCENE)
        vec2 screen=gl_FragCoord.xy*texel;
        if(distorted){
            vec2 p=screen-.5;
            screen=p*(.904+.204*dot(p,p))+.5;
        }
        #endif
        vec2 atlas=box.xy+vec2(coord.x,1.-coord.y)*box.zw;
        vec4 result;
        if(style.x<.5){
            #ifdef NAMEPLATE
            float light=box.x*(.62+.32*box.y-.1*box.z);
            result=vec4(mix(fill,vec3(.89,.80,.65),light),.96);
            #else
            vec2 q=abs(centre*piece)-.5*box.xy+.5*box.y;
            float d=length(max(q,vec2(0.)))+min(max(q.x,q.y),0.)-.5*box.y;
            float aa=max(length(vec2(dFdx(d),dFdy(d))),.0001);
            float inside=1.-smoothstep(-.5*aa,.5*aa,d);
            float ring=1.-smoothstep(1.5*aa,2.*aa,-d);
            vec3 color=mix(fill,vec3(1.),.38*ring);
            float body=(179./255.+.2*ring)*inside;
            float shadow=(1.-smoothstep(0.,box.z,max(d,0.)))*.32*(1.-inside);
            float a=body+shadow;
            result=vec4(color*(body/max(a,.0001)),a);
            #endif
        }else if(style.x<1.5){
            float sd=texture2D(field,atlas).r;
            float w=max(fwidth(sd)*.75,1./255.);
            result=vec4(ink,smoothstep(.5-w,.5+w,sd));
        }else if(style.x<2.5){
            float r=length(centre);
            float aa=max(fwidth(r),.0001);
            result=vec4(texture2D(pictures,atlas).rgb,1.-smoothstep(.5-aa,.5,r));
        }else if(style.x>4.5){
            vec2 p=centre*piece;
            float d=length(vec2(p.x,max(abs(p.y)-box.y,0.)))-box.x;
            float aa=max(.55*fwidth(p.x),.0001);
            result=vec4(ink,1.-smoothstep(-aa,aa,d));
        }else{
            // Separate frosted keycap, with an opaque T against bright scenery.
            vec2 p=centre*piece;
            float d=length(p)-.5*box.x;
            float edge=max(.001,.55*fwidth(d));
            float aa=max(.001,.58*fwidth(p.x));
            float bar=max(abs(p.x)-.252,abs(p.y-.235)-.058);
            float stem=max(abs(p.x)-.060,abs(p.y)-.293);
            float paper=smoothstep(-aa,aa,min(bar,stem));
            vec3 key=mix(vec3(.011,.011,.010),vec3(.61,.61,.595),paper*paper);
            result=vec4(key,(1.-.12*paper)*(1.-smoothstep(-edge,edge,d)));
        }
        result.a*=style.y;
        #ifdef IN_SCENE
        if(result.a<.004) discard;
        #elif defined(NAMEPLATE)
        if(result.a<.004) discard;
        if(style.x>.5) result.rgb*=1.55;
        #else
        if(result.a<.004 || gl_FragCoord.z>texture2D(worldDepth,screen).r)discard;
        // Lobby blends in linear light. This target already contains
        // display RGB, so derive equivalent coverage from the underlying
        // brightness. Only tag pixels need the extra sample.
        if(result.a<1.){
            vec3 bg=texture2D(worldColor,screen).rgb*exposure;
            if(distorted) bg=clamp((bg*(2.51*bg+.03))/(bg*(2.43*bg+.59)+.14),0.,1.);
            if(style.x>.5)bg=mix(bg,fill,179./255.);
            const vec3 weights=vec3(.2126,.7152,.0722);
            float src=dot(result.rgb,weights), dst=dot(bg,weights);
            float blended=mix(dst,src,result.a);
            float a=display(src), b=display(dst);
            if(abs(a-b)>.001) result.a=clamp((display(blended)-b)/(a-b),0.,1.);
        }
        #endif
        gl_FragColor=result;
        #include <colorspace_fragment>
    }
`;

type Plate = {
    update(camera: T.Camera, unit: number): void;
    hide(): void;
    dispose(): void;
};
type Tag = {
    readonly object: T.Object3D;
    readonly wave?: NameTagWave;
} & Partial<Pick<CharacterTag, "controls" | "size" | "alpha" | "setPillWidth">>;

/** Reuse entries across frames. Use null for no portrait, undefined for a
 * pending one, and set updated when replacing an existing image. */
export interface LabelEntry {
    tag: Tag;
    name: string;
    photo?: CanvasImageSource | null;
    updated?: boolean;
    self?: boolean;
    worker?: boolean;
    wave?: NameTagWave;
}
type State = LabelEntry & {
    x: number;
    y: number;
    z: number;
    px: number;
    unit: number;
    opacity: number;
    pieces: Quad[];
    controls?: Tag["controls"];
    generation?: number;
    atlas?: string;
    layoutName?: string;
    tile?: number;
    layoutTile?: number;
};
export interface LabelBatchOptions {
    /** Render directly into a three.js scene instead of a post pass. */
    inScene?: boolean;
    screenScale?: (x: number, y: number) => number;
    /** Optional physical signs rendered by the game using the same atlases. */
    workerPlate?: (
        entry: State,
        uniforms: Record<string, T.IUniform>,
        fragmentShader: string
    ) => Plate;
}

export function createNameTagBatch(
    redraw: () => void = () => {},
    options: LabelBatchOptions = {}
) {
    const { screenScale, workerPlate, inScene } = options;
    let glyphSize = 1024;
    let glyphs = nameGlyphs(redraw, glyphSize);
    const tile = 128;
    let cols = 4;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d")!;
    const assigned = new Map<State, number>();
    function makeAtlas() {
        canvas.width = canvas.height = tile * cols;
        const texture = new T.CanvasTexture(canvas);
        texture.flipY = false;
        texture.colorSpace = T.SRGBColorSpace;
        texture.anisotropy = 4;
        return texture;
    }
    let photos = makeAtlas();
    function tiles() {
        return Array.from({ length: cols * cols }, (_, i) => ({
            u: (i % cols) / cols,
            v: Math.floor(i / cols) / cols,
            du: 1 / cols,
            dv: 1 / cols,
        }));
    }
    let slots = tiles();
    const free: number[] = [];
    let next = 0;
    function release(s: State) {
        const index = assigned.get(s);
        if (index !== undefined) {
            assigned.delete(s);
            free.push(index);
        }
    }
    function portrait(state: State) {
        if (state.photo === null) {
            state.tile = undefined;
            return null;
        }
        let i = assigned.get(state);
        if (i === undefined) {
            if (!free.length && next === slots.length) {
                // Keep the texture bounded even in unusually large scenes.
                state.tile = undefined;
                return null;
            }
            i = free.pop() ?? next++;
            assigned.set(state, i);
            state.layoutTile = undefined;
            state.tile = i;
            state.updated = true;
        }
        const box = slots[i];
        if (state.updated) {
            const x = box.u * canvas.width,
                y = box.v * canvas.height;
            ctx.fillStyle = "#383532";
            ctx.fillRect(x, y, tile, tile);
            const image = state.photo;
            if (image) {
                const w =
                    "videoWidth" in image
                        ? image.videoWidth
                        : "displayWidth" in image
                        ? image.displayWidth
                        : Number(image.width);
                const h =
                    "videoHeight" in image
                        ? image.videoHeight
                        : "displayHeight" in image
                        ? image.displayHeight
                        : Number(image.height);
                const side = Math.min(w, h);
                ctx.drawImage(
                    image,
                    (w - side) / 2,
                    (h - side) / 2,
                    side,
                    side,
                    x,
                    y,
                    tile,
                    tile
                );
            }
            photos.needsUpdate = true;
            state.updated = false;
        }
        return box;
    }

    const scene = new T.Scene();
    const camera = new T.Camera();

    // Three requires new buffers when their size changes. Grow only at a
    // new high-water mark. Talk animation only updates existing ranges.
    function allocate(count: number) {
        const geometry = new T.InstancedBufferGeometry();
        const base = new T.PlaneGeometry(1, 1);
        geometry.index = base.index;
        geometry.setAttribute("position", base.getAttribute("position"));
        geometry.setAttribute("uv", base.getAttribute("uv"));
        const attr = (key: string, n: number) => {
            const a = new T.InstancedBufferAttribute(
                new Float32Array(count * n),
                n
            );
            a.setUsage(T.DynamicDrawUsage);
            geometry.setAttribute(key, a);
            return a;
        };
        geometry.instanceCount = 0;
        return {
            geometry,
            anchors: attr("anchor", 4),
            quads: attr("quad", 4),
            rects: attr("rect", 4),
            styles: attr("kindAlpha", 2),
        };
    }
    let buffers = allocate(16 * 36);
    const uniforms = {
        pictures: { value: photos },
        field: { value: glyphs.texture },
        worldDepth: { value: null as T.Texture | null },
        worldColor: { value: null as T.Texture | null },
        exposure: { value: 1 },
        texel: { value: new T.Vector2() },
        pixel: { value: new T.Vector2() },
        distorted: { value: false },
        fill: { value: new T.Color(0x282624) },
        ink: { value: new T.Color(0xf3f3f1) },
    };
    const material = new T.ShaderMaterial({
        uniforms,
        defines: inScene ? { IN_SCENE: 1 } : {},
        vertexShader,
        fragmentShader,
        transparent: true,
        toneMapped: false,
        // Keep the default depth test for the display target as well as
        // the shader's comparison with the original scene depth.
        depthTest: true,
        depthWrite: false,
    });
    const mesh = new T.Mesh(buffers.geometry, material);
    mesh.frustumCulled = false;
    mesh.name = "name-tags";
    mesh.renderOrder = 10;
    mesh.raycast = () => {};
    mesh.layers.enableAll();
    if (!inScene) scene.add(mesh);
    const visible: State[] = [];
    const plates = new Map<State, Plate>();
    const active = new Set<State>();
    const centre = new T.Vector3();
    function project(
        world: T.Scene,
        lens: T.Camera,
        entries: readonly LabelEntry[],
        width: number,
        height: number,
        distorted = false
    ) {
        const states = entries as readonly State[];
        if (!inScene) lens.updateMatrixWorld();
        const ortho = (lens as T.OrthographicCamera).isOrthographicCamera;
        active.clear();
        let portraits = 0;
        for (const state of states) {
            active.add(state);
            if (state.photo !== null) portraits++;
        }
        for (const s of assigned.keys()) {
            if (s.photo === null) release(s);
            else if (!active.has(s)) {
                // A hidden counter sign can return without uploading the whole sheet.
                if (workerPlate && s.worker && s.tag.object.parent) portraits++;
                else release(s);
            }
        }
        if (portraits > slots.length && cols < 16) {
            while (cols < 16 && cols * cols < portraits) cols *= 2;
            photos.dispose();
            uniforms.pictures.value = photos = makeAtlas();
            slots = tiles();
            for (const state of assigned.keys()) {
                state.updated = true;
                state.generation = undefined;
            }
        }
        const pp = height * 0.5 * lens.projectionMatrix.elements[5];
        visible.length = 0;
        for (const [s, plate] of plates) {
            if (!s.tag.object.parent) {
                plate.dispose();
                plates.delete(s);
            } else plate.hide();
        }
        for (const state of states) {
            const root = state.tag.object;
            if (!root.layers.test(lens.layers)) continue;
            let parent: T.Object3D | null = root;
            while (parent && parent !== world && parent.visible)
                parent = parent.parent;
            if (parent !== world) continue;
            if (inScene) centre.setFromMatrixPosition(root.matrixWorld);
            else root.getWorldPosition(centre);
            centre.applyMatrix4(lens.matrixWorldInverse);
            const range = centre.length();
            if (
                centre.z >= 0 ||
                (!ortho && !state.self && (range >= 30 || range <= 0.4))
            )
                continue;
            const viewDepth = -centre.z;
            const depth = ortho ? viewDepth : drawnDepth(viewDepth, range, 0.3);
            const testDepth = state.worker ? viewDepth : depth;
            centre
                .multiplyScalar(testDepth / -centre.z)
                .applyMatrix4(lens.projectionMatrix);
            if (centre.z < -1 || centre.z > 1) continue;
            const scale =
                distorted && screenScale ? screenScale(centre.x, centre.y) : 1;
            state.x = centre.x * scale;
            state.y = centre.y * scale;
            state.z = centre.z;
            const unitDepth = ortho ? 1 : depth;
            state.px = (emMetres(unitDepth, pp) * pp) / unitDepth;
            state.opacity =
                ortho || state.self ? 1 : T.MathUtils.smoothstep(range, 0.4, 1);
            if (state.worker && state.tag.size) {
                const ppm = pp / (ortho ? 1 : viewDepth);
                state.px = state.tag.size(ppm);
                state.unit = state.px / ppm;
                state.opacity *= state.tag.alpha ?? 1;
            }
            if (
                Math.abs(state.x) > 1 + (15 * state.px) / width ||
                Math.abs(state.y) > 1 + (3 * state.px) / height
            )
                continue;
            // Visitors can spawn on the same spot. The local tag comes
            // first. Ease the other name in as the two heads separate.
            const local = visible[0];
            if (state.worker && local?.self) {
                // Keep the interaction unbroken when the shoulder view pans
                // through the local player's name. Only soften the local tag.
                const dx = Math.abs(((state.x - local.x) * width) / 2);
                const dy = Math.abs(((state.y - local.y) * height) / 2);
                const span = local.pieces
                    ? (local.pieces[0].r0 + (local.tag.wave?.width ?? 0)) *
                      local.px *
                      0.5
                    : 48;
                const gap = Math.max(dx - span - 55, dy - local.px - 24);
                local.opacity *=
                    1 -
                    state.opacity * (1 - T.MathUtils.smoothstep(gap, 0, 15));
            } else if (!state.self && local?.self) {
                const em = Math.max(local.px, state.px);
                const separation = Math.hypot(
                    ((state.x - local.x) * width) / (6 * em),
                    ((state.y - local.y) * height) / (2.4 * em)
                );
                state.opacity *= T.MathUtils.smoothstep(separation, 1, 1.65);
                if (state.opacity < 0.004) continue;
            }
            visible.push(state);
        }
        const count = visible.length * 36;
        if (count > buffers.anchors.count) {
            buffers.geometry.dispose();
            buffers = allocate(Math.max(count, buffers.anchors.count * 2));
            mesh.geometry = buffers.geometry;
        }
        const { geometry, anchors, quads, rects, styles } = buffers;
        visible.sort((a, b) => b.z - a.z);
        // Finish every UV before emitting a quad. When a long-lived room
        // runs out of space, compact to visible names first. Only grow if
        // the visible set itself needs more space, e.g. many shaped runs.
        let compacted = false;
        prepare: for (;;) {
            for (const s of visible) {
                const photo = portrait(s);

                if (
                    s.layoutName !== s.name ||
                    s.generation !== glyphs.generation ||
                    s.atlas !== glyphs.texture.uuid ||
                    s.layoutTile !== s.tile ||
                    s.controls !== s.tag.controls
                ) {
                    const text = glyphs.textFor(tagName(s.name));
                    if (!text) {
                        if (!compacted) {
                            glyphs.reset();
                            compacted = true;
                        } else if (glyphSize < 4096) {
                            glyphs.dispose();
                            glyphSize *= 2;
                            glyphs = nameGlyphs(redraw, glyphSize);
                            uniforms.field.value = glyphs.texture;
                        } else break prepare;
                        continue prepare;
                    }
                    s.layoutName = s.name;
                    s.controls = s.tag.controls;
                    s.generation = glyphs.generation;
                    s.atlas = glyphs.texture.uuid;
                    s.layoutTile = s.tile;
                    s.pieces = layoutTag(
                        text,
                        glyphs.capHeight,
                        photo,
                        s.controls
                    );
                    if (s.worker) s.tag.setPillWidth?.(s.pieces[0].r0);
                }
            }
            break;
        }
        let n = 0;
        for (const s of visible) {
            if (
                s.atlas !== glyphs.texture.uuid ||
                s.generation !== glyphs.generation ||
                s.layoutName !== s.name
            )
                continue;
            if (s.worker && workerPlate) {
                let plate = plates.get(s);
                if (!plate) {
                    plate = workerPlate(s, uniforms, fragmentShader);
                    plates.set(s, plate);
                }
                plate.update(lens, s.unit);
                continue;
            }
            const wave = s.wave ?? s.tag.wave;
            const offset = shortcutWidth(s.controls, s.px) / 2;
            const extra = wave?.width ?? 0;
            const bars = wave?.opacity ? wave.bars.length : 0;
            if (n + s.pieces.length + bars > anchors.count) continue;
            for (const p of s.pieces) {
                anchors.setXYZW(n, s.x, s.y, s.z, s.px);
                // Keep the pill centred on the head. Slide the cached photo
                // and glyphs together, leaving the atlas and text untouched.
                const chip = p.kind === KIND_CHIP;
                const grow = chip ? extra : 0;
                const key = p.kind === KIND_KEY;
                const reveal = key
                    ? T.MathUtils.smoothstep(s.opacity, 0, 1)
                    : 1;
                const factor = key ? 0.76 + 0.24 * reveal : 1;
                const x = key
                    ? p.x + extra / 2 + p.r1 / s.px
                    : chip
                    ? p.x
                    : p.x - extra / 2;
                quads.setXYZW(
                    n,
                    x - offset,
                    p.y,
                    (p.w + grow) * factor,
                    p.h * factor
                );
                rects.setXYZW(n, p.r0 + grow, p.r1, p.r2, p.r3);
                styles.setXY(n, p.kind, s.opacity * reveal);
                n++;
            }
            if (!bars || !wave) continue;
            const edge = (s.pieces[0].r0 + extra) / 2;
            // Leave one pixel on both sides for antialiasing at any distance.
            const pad = wave.radius + 1 / s.px;
            for (const { inset, half } of wave.bars) {
                anchors.setXYZW(n, s.x, s.y, s.z, s.px);
                quads.setXYZW(
                    n,
                    edge - inset - offset,
                    0,
                    2 * pad,
                    2 * (half + pad)
                );
                rects.setXYZW(n, wave.radius, half, 0, 0);
                styles.setXY(n, KIND_WAVE, wave.opacity * s.opacity);
                n++;
            }
        }
        // World labels need glyphs before the scene render, even in first person.
        glyphs.upload();
        geometry.instanceCount = n;
        uniforms.pixel.value.set(2 / width, 2 / height);
        uniforms.distorted.value = distorted;
        mesh.visible = !!n;
        if (!n) return;
        for (const a of [anchors, quads, rects, styles]) {
            a.clearUpdateRanges();
            a.addUpdateRange(0, geometry.instanceCount * a.itemSize);
            a.needsUpdate = true;
        }
    }
    function draw(
        renderer: T.WebGLRenderer,
        frame: T.WebGLRenderTarget,
        exposure = 1
    ) {
        if (!buffers.geometry.instanceCount || inScene) return;
        uniforms.texel.value.set(1 / frame.width, 1 / frame.height);
        uniforms.worldDepth.value = frame.depthTexture;
        uniforms.worldColor.value = frame.texture;
        uniforms.exposure.value = exposure;
        const clear = renderer.autoClear;
        renderer.autoClear = false;
        try {
            renderer.render(scene, camera);
        } finally {
            renderer.autoClear = clear;
        }
    }
    return {
        mesh,
        project,
        draw,
        dispose() {
            for (const plate of plates.values()) plate.dispose();
            plates.clear();
            glyphs.dispose();
            photos.dispose();
            material.dispose();
            active.clear();
            assigned.clear();
            visible.length = 0;
            mesh.removeFromParent();
            buffers.geometry.dispose();
        },
    };
}
