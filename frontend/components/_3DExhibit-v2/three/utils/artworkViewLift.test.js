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

test("the view rises during the flight and comes back after", () => {
    const cam = camera();
    liftArtworkView(cam, PHONE_LIFT);
    expect(cam.setViewOffset).toHaveBeenLastCalledWith(
        1,
        1,
        0,
        PHONE_LIFT,
        1,
        1
    );
    liftArtworkView(cam, 0);
    expect(cam.clearViewOffset).toHaveBeenCalled();
});

test("a camera that takes over is lifted and the old one is put back", () => {
    const first = camera();
    const second = camera();
    liftArtworkView(first, PHONE_LIFT);
    liftArtworkView(second, PHONE_LIFT);
    expect(first.clearViewOffset).toHaveBeenCalled();
    expect(second.setViewOffset).toHaveBeenCalled();
    liftArtworkView(second, 0);
});

test("nothing to do when there is no lift", () => {
    const cam = camera();
    liftArtworkView(cam, 0);
    expect(cam.setViewOffset).not.toHaveBeenCalled();
    expect(cam.clearViewOffset).not.toHaveBeenCalled();
});
