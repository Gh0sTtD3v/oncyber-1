import { SCENE_RENDER_ORDER as ORDER } from "./sceneRenderOrder";

test("labels draw after the see-through world and under the focus veil", () => {
    expect(ORDER.label).toBeGreaterThan(ORDER.transparentWorld);
    expect(ORDER.label).toBeLessThan(ORDER.fade);
});
