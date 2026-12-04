// The one palette. Big surfaces use the light bases; accents mark what
// matters (players, booths, pickups). Nothing else picks a colour: import
// PAINT and use these, or a lighter or darker step of one of them.
//
// Bases are warm and light so the cool shadow side (addLookLights) reads as
// a darker, bluer version of each surface, never grey.

export const PAINT = {
    // Sky (painted gradient, top to horizon) and haze.
    skyTop: 0x3c9cf0,
    skyMid: 0x7cc4fa,
    horizon: 0xd6f0ff,
    cloud: 0xffffff,
    cloudShade: 0xc9dcf5,

    // Ground.
    grass: 0x6cc840,
    grassDeep: 0x4fae34,
    path: 0xe2bd86,
    pathEdge: 0xc99a62,
    stage: 0xfff4e0, // arena floors: cream
    stageRim: 0xf1d9b4,

    // Built things.
    cream: 0xfff6e6,
    wood: 0xd9894a,
    woodDark: 0xa9612f,
    steel: 0x9aa3b2,
    steelDark: 0x6c7484,
    crate: 0xd2733c,

    // Accents (balloons, screen frames, players, pickups).
    coral: 0xff5a5f,
    sun: 0xffc928,
    leaf: 0x4cd25a,
    sky: 0x2fb4ff,
    grape: 0xa66cff,
    pink: 0xff86c2,
    teal: 0x34d6c4,
    blue: 0x4d6cff,

    // Text and ink.
    ink: 0x1d1a2e,
    white: 0xffffff,
};

/** The accents in a fixed order: booth frames, balloons, player colours. */
export const ACCENTS = [
    PAINT.coral,
    PAINT.sun,
    PAINT.leaf,
    PAINT.sky,
    PAINT.grape,
    PAINT.pink,
    PAINT.teal,
    PAINT.blue,
];
