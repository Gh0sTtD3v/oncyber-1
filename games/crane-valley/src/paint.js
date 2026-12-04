// tokens-ok-file: paint for a 3D scene (sky, land, buildings and the plane).
// Crane Valley's one palette: an autumn valley at golden hour. Big surfaces
// are warm and light, the few saturated accents (maples, the shrine's red,
// the plane's teal and orange, the cranes) are where the eye should go.
// Use these names and nothing else.
import * as THREE from "three/webgpu";

export const PAINT = {
    // sky and air
    zenith: 0x5f8fcf,
    sky: 0x9cc0e6,
    horizon: 0xf7d9ad,
    sunGlow: 0xffb36b,
    sun: 0xfff2d6,
    hazeWarm: 0xf0cfa4,
    hazeCool: 0xa9bcd6,
    cloud: 0xfff3e6,
    cloudShade: 0xc7a9b4,
    // land
    grass: 0x93ad4e,
    grassDry: 0xc2ad62,
    meadow: 0xa9b858,
    forestFloor: 0x6b7440,
    autumnRed: 0xb4522e,
    autumnGold: 0xc9973a,
    rock: 0x9c8f84,
    rockDark: 0x6f6670,
    soil: 0x9a6b45,
    sand: 0xe2cc9c,
    pebble: 0xb7ad9c,
    rice: 0xe7bb4e,
    stubble: 0xcfa65c,
    riser: 0x7f9a46,
    path: 0xd8c193,
    // water
    deep: 0x255f7c,
    shallow: 0x58a9b3,
    foam: 0xf3efe2,
    // trees
    cedar: 0x3c6e4c,
    pine: 0x52803f,
    maple: 0xd9442b,
    mapleOrange: 0xee7b2a,
    ginkgo: 0xf1c22f,
    broadleaf: 0x76a03f,
    persimmon: 0x9a8f3c,
    persimmonFruit: 0xf37a1b,
    bamboo: 0x86b54a,
    bark: 0x5a4434,
    barkLight: 0x8f7a64,
    // buildings
    plaster: 0xf3ead8,
    wood: 0x5b3e2c,
    woodDark: 0x3d2a22,
    woodLight: 0xb08a5e,
    tile: 0x6a7891,
    tileWarm: 0x8a716a,
    thatch: 0xab8d5b,
    shrine: 0xd8432c,
    stone: 0xbab2a5,
    paper: 0xf8f1df,
    banner: 0x2d5f8a,
    // the plane
    planeBody: 0xf4ecd6,
    planeTrim: 0x24898a,
    planeStripe: 0xf08b2a,
    planeDark: 0x2d3038,
    pilotJacket: 0x8c4b2a,
    pilotScarf: 0xe9e0c9,
    skin: 0xf0c49c,
    // cranes
    craneColors: [0xfdfaf2, 0xf26b6b, 0xf6b43c, 0x6cc0e0, 0xf59ac0, 0x9be08a],
};

// Low in the west: from the left while the flight heads north up the valley
// (long side shadows), straight ahead for the run west over the pass.
export const SUN_DIR = new THREE.Vector3(-0.84, 0.44, -0.22).normalize();

export const color = (name) => new THREE.Color(PAINT[name]);
