import { Vector2 } from "three";
import { syncHitResolution } from "./lineHitResolution";

test("a line that was never drawn takes the material's resolution", () => {
    const line = {
        _resolution: new Vector2(0, 0),
        material: { resolution: new Vector2(1012, 698) },
    };
    syncHitResolution(line);
    expect(line._resolution.toArray()).toEqual([1012, 698]);
});

test("a drawn line keeps the size the renderer gave it", () => {
    const line = {
        _resolution: new Vector2(2024, 1396),
        material: { resolution: new Vector2(1012, 698) },
    };
    syncHitResolution(line);
    expect(line._resolution.toArray()).toEqual([2024, 1396]);
});

test("a material without a resolution leaves the line alone", () => {
    const line = { _resolution: new Vector2(0, 0), material: {} };
    syncHitResolution(line);
    expect(line._resolution.toArray()).toEqual([0, 0]);
});
