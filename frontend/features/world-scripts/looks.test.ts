import { Texture } from "three";
import { createLookCache, resolveLook } from "./looks";
import { NEUTRAL_STYLE } from "./style";

test("once the room's light is there, lit looks take it and flat ones do not", () => {
    const looks = createLookCache();
    const matte = looks.take(resolveLook({ color: "#ffffff" }, NEUTRAL_STYLE));
    const before = matte.material.colorNode;
    const flat = looks.take(
        resolveLook({ color: "#ffffff", look: "flat" }, NEUTRAL_STYLE)
    );
    const flatBefore = flat.material.colorNode;
    looks.setEnvironment(new Texture());
    expect(matte.material.colorNode).not.toBe(before);
    expect(flat.material.colorNode).toBe(flatBefore);
    // And a surface made afterwards is lit from the start.
    const glossy = looks.take(
        resolveLook({ color: "#ff0000", look: "glossy" }, NEUTRAL_STYLE)
    );
    expect((glossy.material as any).emissiveNode).toBeTruthy();
});
