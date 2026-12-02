// tokens-ok-file: paint for a 3D scene, not interface colours.
// The van's palette and its canvas-drawn pictures (poster, screen, glass,
// plate), all original.
import * as THREE from "three/webgpu";

export const PAINT = {
    wallBlue: 0x2353a8,
    wallRib: 0x1c4590,
    ceiling: 0x3c4168,
    ceilingRib: 0x31365a,
    floor: 0x9a6a43,
    floorDark: 0x7d5435,
    cream: 0xf4e7c8,
    body: 0xe9573f,
    bodyDark: 0xc9452f,
    stripe: 0xffd166,
    trim: 0x9aa3b5,
    tyre: 0x2d2e3a,
    wood: 0xd99a5b,
    woodDark: 0xa86d3a,
    felt: 0x35a04f,
    lampShade: 0xff7a1f,
    lampCap: 0xf2b98c,
    cord: 0xe0332b,
    bulb: 0xfff2b8,
    beige: 0xd9d2bd,
    screen: 0x7ee08a,
    red: 0xe8352b,
    yellow: 0xffc928,
    green: 0x2fa84a,
    black: 0x2a2b36,
    steel: 0xb9c2d0,
    orange: 0xff8a2a,
    glass: 0xbff3ff,
    sand: 0xeec98a,
    sandDark: 0xd9ac67,
    road: 0x4c5270,
    grass: 0x6cc04a,
    grassDark: 0x4e9e3a,
    leaf: 0x58b848,
    leafDark: 0x3f9a3f,
    trunk: 0x8a5a3b,
    rock: 0xb5aba0,
    hill: 0x8fcf8a,
    hillFar: 0x9fd6c6,
    cardboard: 0xd6a25e,
    canvasRed: 0xd8413a,
    teal: 0x2fb7a6,
    cushion: 0xf28a3c,
    skyTop: 0x4e8fe6,
    skyLow: 0xbfe8ff,
};

function canvasTexture(
    w: number,
    h: number,
    draw: (g: CanvasRenderingContext2D) => void,
) {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext("2d")!;
    draw(g);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
}

/** Glass as a toon painter draws it: pale cyan with two bright streaks. */
export const glassTexture = () =>
    canvasTexture(256, 160, (g) => {
        g.fillStyle = "#7fd9ef";
        g.fillRect(0, 0, 256, 160);
        g.fillStyle = "#d8f8ff";
        g.beginPath();
        g.moveTo(40, 160);
        g.lineTo(120, 0);
        g.lineTo(165, 0);
        g.lineTo(85, 160);
        g.fill();
        g.beginPath();
        g.moveTo(130, 160);
        g.lineTo(190, 0);
        g.lineTo(205, 0);
        g.lineTo(145, 160);
        g.fill();
        g.strokeStyle = "#5bbfdc";
        g.lineWidth = 10;
        g.strokeRect(0, 0, 256, 160);
    });

/** The old computer's screen: a green terminal with a little robot. */
export const screenTexture = () =>
    canvasTexture(256, 192, (g) => {
        g.fillStyle = "#1f6b3a";
        g.fillRect(0, 0, 256, 192);
        g.fillStyle = "#8af59a";
        for (let y = 0; y < 192; y += 6) {
            g.globalAlpha = 0.18;
            g.fillRect(0, y, 256, 2);
        }
        g.globalAlpha = 1;
        // The robot: a round head, two square eyes, an antenna.
        g.lineWidth = 8;
        g.strokeStyle = "#a8ffb4";
        g.beginPath();
        g.roundRect(78, 62, 100, 80, 22);
        g.stroke();
        g.fillStyle = "#a8ffb4";
        g.fillRect(102, 88, 16, 16);
        g.fillRect(138, 88, 16, 16);
        g.fillRect(110, 118, 36, 6);
        g.beginPath();
        g.moveTo(128, 62);
        g.lineTo(128, 38);
        g.stroke();
        g.beginPath();
        g.arc(128, 32, 8, 0, Math.PI * 2);
        g.fill();
        g.font = "bold 18px monospace";
        g.fillText("> READY_", 16, 178);
    });

/** A poster: a smiling sun on wheels, "ROAD CLUB". */
export const posterTexture = () =>
    canvasTexture(256, 320, (g) => {
        g.fillStyle = "#ffc928";
        g.fillRect(0, 0, 256, 320);
        g.strokeStyle = "#2a2b6a";
        g.lineWidth = 10;
        g.strokeRect(12, 12, 232, 296);
        // Rays.
        g.fillStyle = "#ff8a2a";
        for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2;
            g.beginPath();
            g.moveTo(128 + Math.cos(a) * 58, 128 + Math.sin(a) * 58);
            g.lineTo(
                128 + Math.cos(a + 0.13) * 92,
                128 + Math.sin(a + 0.13) * 92,
            );
            g.lineTo(
                128 + Math.cos(a - 0.13) * 92,
                128 + Math.sin(a - 0.13) * 92,
            );
            g.fill();
        }
        g.fillStyle = "#fff1c2";
        g.beginPath();
        g.arc(128, 128, 56, 0, Math.PI * 2);
        g.fill();
        g.stroke();
        g.fillStyle = "#2a2b6a";
        g.beginPath();
        g.arc(108, 118, 7, 0, Math.PI * 2);
        g.arc(148, 118, 7, 0, Math.PI * 2);
        g.fill();
        g.lineWidth = 7;
        g.beginPath();
        g.arc(128, 132, 24, 0.2 * Math.PI, 0.8 * Math.PI);
        g.stroke();
        // Wheels.
        g.fillStyle = "#2a2b6a";
        g.beginPath();
        g.arc(92, 214, 18, 0, Math.PI * 2);
        g.arc(164, 214, 18, 0, Math.PI * 2);
        g.fill();
        g.font = "900 34px system-ui, sans-serif";
        g.textAlign = "center";
        g.fillText("ROAD CLUB", 128, 286);
    });

/** A map spread on the table. */
export const mapTexture = () =>
    canvasTexture(256, 192, (g) => {
        g.fillStyle = "#f3e6c4";
        g.fillRect(0, 0, 256, 192);
        g.fillStyle = "#9fd88a";
        g.beginPath();
        g.ellipse(80, 70, 60, 40, 0.3, 0, Math.PI * 2);
        g.ellipse(190, 130, 50, 36, -0.4, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = "#7cc6e8";
        g.beginPath();
        g.ellipse(170, 50, 36, 18, 0.2, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = "#e8352b";
        g.lineWidth = 5;
        g.setLineDash([10, 8]);
        g.beginPath();
        g.moveTo(20, 170);
        g.bezierCurveTo(90, 120, 120, 160, 160, 90);
        g.lineTo(230, 30);
        g.stroke();
        g.setLineDash([]);
        g.font = "900 30px system-ui";
        g.fillStyle = "#e8352b";
        g.fillText("X", 220, 42);
    });

/** The number plate. */
export const plateTexture = () =>
    canvasTexture(256, 64, (g) => {
        g.fillStyle = "#fbf6e6";
        g.fillRect(0, 0, 256, 64);
        g.strokeStyle = "#2a2b36";
        g.lineWidth = 6;
        g.strokeRect(3, 3, 250, 58);
        g.fillStyle = "#2a2b36";
        g.font = "900 40px monospace";
        g.textAlign = "center";
        g.fillText("CYB 021", 128, 47);
    });

/** The warning sign: a lightning bolt on yellow. */
export const boltTexture = () =>
    canvasTexture(256, 224, (g) => {
        g.fillStyle = "#2a2b36";
        g.beginPath();
        g.moveTo(128, 6);
        g.lineTo(250, 218);
        g.lineTo(6, 218);
        g.closePath();
        g.fill();
        g.fillStyle = "#ffc928";
        g.beginPath();
        g.moveTo(128, 34);
        g.lineTo(226, 204);
        g.lineTo(30, 204);
        g.closePath();
        g.fill();
        g.fillStyle = "#2a2b36";
        g.beginPath();
        g.moveTo(138, 80);
        g.lineTo(100, 150);
        g.lineTo(128, 150);
        g.lineTo(116, 196);
        g.lineTo(158, 120);
        g.lineTo(130, 120);
        g.closePath();
        g.fill();
    });
