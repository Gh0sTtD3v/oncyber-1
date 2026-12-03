jest.mock("gsap", () => ({
    __esModule: true,
    default: {
        to: (state, { value, onUpdate, onComplete }) => {
            state.value = value;
            onUpdate();
            onComplete();
            return { kill: () => {} };
        },
    },
}));

import { artworkLift, liftArtworkView, PHONE_LIFT } from "./artworkViewLift";

function camera() {
    return {
        aspect: 0.46,
        setViewOffset: jest.fn(),
        clearViewOffset: jest.fn(),
    };
}

test("only a portrait phone lifts the artwork", () => {
    expect(artworkLift(390, 844)).toBe(PHONE_LIFT);
    expect(artworkLift(844, 390)).toBe(0);
    expect(artworkLift(1440, 900)).toBe(0);
    expect(artworkLift(820, 1180)).toBe(0);
});

test("every camera of the flight rises, and all come back after", () => {
    const walk = camera();
    const flight = camera();
    const held = camera();
    liftArtworkView([walk, flight], PHONE_LIFT);
    liftArtworkView([held], PHONE_LIFT);
    for (const cam of [walk, flight, held]) {
        // The full view keeps the camera's aspect, so nothing is squashed.
        expect(cam.setViewOffset).toHaveBeenLastCalledWith(
            0.46,
            1,
            0,
            PHONE_LIFT,
            0.46,
            1
        );
    }
    liftArtworkView([walk], 0);
    for (const cam of [walk, flight, held]) {
        expect(cam.clearViewOffset).toHaveBeenCalled();
    }
});

test("nothing is lifted when there is no lift", () => {
    const cam = camera();
    liftArtworkView([cam], 0);
    expect(cam.setViewOffset).not.toHaveBeenCalled();
});
