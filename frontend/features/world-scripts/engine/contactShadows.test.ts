import { BoxGeometry, Group, Mesh } from "three";
import {
    createContactShadows,
    SHADOW_DARKNESS,
    SHADOW_REACH,
    shadowFor,
} from "./contactShadows";

test("a shadow is darkest and tightest at rest and gone out of reach", () => {
    expect(shadowFor(0, 1)).toEqual({ opacity: SHADOW_DARKNESS, size: 1.25 });
    const mid = shadowFor(1, 1)!;
    expect(mid.opacity).toBeLessThan(SHADOW_DARKNESS);
    expect(mid.size).toBeGreaterThan(1.25);
    expect(shadowFor(SHADOW_REACH + 0.1, 1)).toBe(null);
    expect(shadowFor(-1, 1)).toBe(null);
});

test("laid on what the ray finds, removed when nothing is near below", () => {
    const holder = new Group();
    const shadows = createContactShadows(() => holder);
    const box = new Mesh(new BoxGeometry(2, 1, 1));
    box.position.set(0, 3.5, 0);
    box.updateMatrixWorld();
    const rays: number[][] = [];
    shadows.place("a", box, (origin) => {
        rays.push(origin);
        return { distance: 1, point: [0, 1.98, 0] };
    });
    expect(rays[0][1]).toBeCloseTo(2.98);
    const disc = holder.children[0];
    expect(disc.position.y).toBeCloseTo(1.985);
    expect(disc.scale.x).toBeCloseTo(shadowFor(1, 2)!.size);
    shadows.place("a", box, () => null);
    expect(holder.children).toHaveLength(0);
    expect(shadows.size).toBe(0);
});
