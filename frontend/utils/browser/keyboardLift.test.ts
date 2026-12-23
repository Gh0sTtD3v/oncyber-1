import { keyboardLift } from "./keyboardLift";

test("the keyboard's height is how far it covers the page", () => {
    // an 844px phone with a 336px keyboard up
    expect(keyboardLift(844, { height: 508, offsetTop: 0 })).toBe(336);
    // the browser panned the view up to show the field: still covered
    expect(keyboardLift(844, { height: 508, offsetTop: 120 })).toBe(216);
});

test("no keyboard, a browser bar or no viewport lifts nothing", () => {
    expect(keyboardLift(844, { height: 844, offsetTop: 0 })).toBe(0);
    expect(keyboardLift(844, { height: 790, offsetTop: 0 })).toBe(0);
    expect(keyboardLift(844, null)).toBe(0);
});
