import { BoxGeometry, Group, Mesh, Scene } from "three";

const mockListeners = new Set<() => void>();
jest.mock("@components/_3DExhibit-v2/three/events/emitter", () => ({
    __esModule: true,
    default: {
        on: (_: string, fn: any) => mockListeners.add(fn),
        off: (_: string, fn: any) => mockListeners.delete(fn),
    },
}));
jest.mock("@components/_3DExhibit-v2/three/events/events", () => ({
    __esModule: true,
    default: { UPDATE: "update" },
}));
jest.mock("@components/_3DExhibit-v2/three/factory/player/constants", () => ({
    ANIM_DURATION: 0.4,
    ANIM_EASE: "power3.out",
    DISPLACE: 0.2,
}));
// Tweens finish at once.
jest.mock("gsap", () => {
    const to = (target: any, vars: any) => {
        for (const key of Object.keys(vars))
            if (!["duration", "ease", "onComplete"].includes(key))
                target[key] = vars[key];
        vars.onComplete?.();
        return {};
    };
    return {
        __esModule: true,
        default: { to, timeline: () => ({ add: () => {}, kill: () => {} }) },
    };
});
const mockBubbles: any[] = [];
jest.mock(
    "@components/_3DExhibit-v2/three/factory/player/chatbubble/index",
    () => {
        const { Object3D } = jest.requireActual("three");
        return {
            ChatBubble: class {
                instance: any;
                opacity = 1;
                text = "";
                disposed = false;
                constructor() {
                    mockBubbles.push(this);
                }
                async get() {
                    this.instance = new Object3D();
                    return this.instance;
                }
                async set(opts: any) {
                    this.text = opts.text;
                }
                dispose() {
                    this.disposed = true;
                }
            },
        };
    }
);

import {
    AiNameTag,
    BUBBLE_CHARS,
    BUBBLE_MS,
    TAG_ABOVE_HEAD,
    bubbleText,
    headAbove,
    isShown,
} from "./AiNameTag";

/** A 2 unit tall avatar centred on its origin, at x = 5, in a scene. */
function avatar() {
    const root = new Group() as any;
    const body = new Mesh(new BoxGeometry(0.6, 2, 0.4));
    root.add(body);
    root.renderMesh = body;
    root.position.set(5, 1, 0);
    const scene = new Scene();
    scene.add(root);
    return { root, scene };
}

const frame = () => mockListeners.forEach((fn) => fn());

beforeEach(() => {
    jest.useFakeTimers();
    mockListeners.clear();
    mockBubbles.length = 0;
});
afterEach(() => jest.useRealTimers());

it("sits just over the head, and hides with the avatar", () => {
    const { root } = avatar();
    expect(headAbove(root)).toBeCloseTo(1);
    const tag = new AiNameTag(root);
    const at = tag.position()!;
    expect(at.x).toBeCloseTo(5);
    expect(at.y).toBeCloseTo(2 + TAG_ABOVE_HEAD);
    root.visible = false;
    expect(tag.position()).toBeNull();
    root.visible = true;
    root.parent.remove(root);
    expect(isShown(root)).toBe(false);
});

it("shows a reply in a bubble over the head, then brings the tag back", async () => {
    const { root, scene } = avatar();
    const tag = new AiNameTag(root);
    tag.position();
    await tag.say("Hello   there");
    const bubble = mockBubbles[0];
    expect(bubble.text).toBe("Hello there");
    expect(bubble.instance.parent).toBe(scene);
    // The tag lifts and fades; the bubble takes its place.
    expect(tag.opacity).toBe(0);
    frame();
    expect(bubble.instance.visible).toBe(true);
    expect(bubble.instance.position.y).toBeCloseTo(2 + TAG_ABOVE_HEAD);
    // It follows a walk.
    root.position.x = 8;
    frame();
    expect(bubble.instance.position.x).toBeCloseTo(8);

    jest.advanceTimersByTime(BUBBLE_MS);
    expect(tag.opacity).toBe(1);
    frame();
    expect(bubble.instance.visible).toBe(false);

    tag.dispose();
    expect(bubble.disposed).toBe(true);
    expect(bubble.instance?.parent ?? null).toBeNull();
    expect(mockListeners.size).toBe(0);
});

it("cuts a long reply to what a bubble holds", () => {
    const long = "word ".repeat(100);
    const text = bubbleText(long);
    expect(text.length).toBeLessThanOrEqual(BUBBLE_CHARS);
    expect(text.endsWith("…")).toBe(true);
});
