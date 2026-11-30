// The things in the hall that move with the market: a giant Credit on its
// plinth (the one picked on the market screen, else the best value
// listed), the Balance's three columns (where the Balance is), and the
// ticker band that runs round the walls.
// tokens-ok-file: the exchange's inks, as 3D paint.
import * as THREE from "three";
import { BALANCE_PLINTH, CREDIT_PLINTH, HALL, TICKER } from "./layout.js";
import { INK } from "./ui.js";

const CELL = 0.3;

export function createArt() {
    const group = new THREE.Group();
    group.name = "art";
    const owned = [];
    const keep = (thing) => (owned.push(thing), thing);

    // The giant Credit: 64 cubes, its blank cells left out.
    const credit = new THREE.InstancedMesh(
        keep(new THREE.BoxGeometry(CELL * 0.94, CELL * 0.94, CELL * 0.94)),
        keep(new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0 })),
        64
    );
    credit.count = 0;
    const creditHolder = new THREE.Group();
    creditHolder.position.set(
        CREDIT_PLINTH.x,
        CREDIT_PLINTH.height + 0.4,
        CREDIT_PLINTH.z
    );
    creditHolder.add(credit);
    group.add(creditHolder);
    const matrix = new THREE.Matrix4(),
        color = new THREE.Color();
    let shownInks = null;
    function showCredit(inks) {
        if (inks === shownInks) return;
        shownInks = inks;
        let n = 0;
        if (inks)
            for (let i = 0; i < 64; i++) {
                const hex = inks.slice(i * 6, i * 6 + 6);
                if (hex === "ffffff") continue;
                const x = (i % 8) - 3.5,
                    y = 7 - Math.floor(i / 8);
                matrix.makeTranslation(x * CELL, y * CELL + CELL / 2, 0);
                credit.setMatrixAt(n, matrix);
                credit.setColorAt(n, color.set(`#${hex}`));
                n++;
            }
        credit.count = n;
        credit.instanceMatrix.needsUpdate = true;
        if (credit.instanceColor) credit.instanceColor.needsUpdate = true;
    }

    // The Balance's columns: Credits, Statements, released.
    const columnGeometry = keep(new THREE.BoxGeometry(0.7, 1, 0.7));
    const columns = [INK.cyan, INK.magenta, INK.yellow].map((ink, i) => {
        const mesh = new THREE.Mesh(
            columnGeometry,
            keep(new THREE.MeshStandardMaterial({ color: ink, roughness: 0.5 }))
        );
        mesh.position.set(
            BALANCE_PLINTH.x + (i - 1) * 0.85,
            BALANCE_PLINTH.height,
            BALANCE_PLINTH.z
        );
        mesh.scale.y = 0.01;
        group.add(mesh);
        return { mesh, target: 0.01 };
    });

    // The ticker: one canvas, scrolling, on a strip in front of each wall.
    const tickerCanvas = document.createElement("canvas");
    tickerCanvas.width = 4096;
    tickerCanvas.height = 96;
    const ticker = keep(new THREE.CanvasTexture(tickerCanvas));
    ticker.colorSpace = THREE.SRGBColorSpace;
    ticker.wrapS = THREE.RepeatWrapping;
    ticker.anisotropy = 8;
    const tickerMaterial = keep(
        new THREE.MeshBasicMaterial({ map: ticker, toneMapped: false })
    );
    // How many metres of wall the canvas spans.
    const span = (tickerCanvas.width / tickerCanvas.height) * TICKER.h;
    const strips = [
        [0, -HALL.z + 0.105, 0, 2 * HALL.x],
        [0, HALL.z - 0.105, Math.PI, 2 * HALL.x],
        [-HALL.x + 0.105, 0, Math.PI / 2, 2 * HALL.z],
        [HALL.x - 0.105, 0, -Math.PI / 2, 2 * HALL.z],
    ];
    for (const [x, z, yaw, length] of strips) {
        const geometry = keep(new THREE.PlaneGeometry(length, TICKER.h));
        const uv = geometry.attributes.uv;
        for (let i = 0; i < uv.count; i++)
            uv.setX(i, uv.getX(i) * (length / span));
        const strip = new THREE.Mesh(geometry, tickerMaterial);
        strip.position.set(x, TICKER.y, z);
        strip.rotation.y = yaw;
        group.add(strip);
    }
    function writeTicker(items) {
        const c = tickerCanvas.getContext("2d");
        const H = tickerCanvas.height;
        c.fillStyle = "#0b0b0b";
        c.fillRect(0, 0, tickerCanvas.width, H);
        c.font = `500 52px "Space Grotesk", Arial, sans-serif`;
        c.textBaseline = "middle";
        const inks = [INK.cyan, INK.magenta, INK.yellow, "#ffffff"];
        let x = 30,
            i = 0;
        // Round and round until the canvas is full, so it joins up.
        while (x < tickerCanvas.width - 40 && items.length) {
            const text = items[i % items.length];
            c.fillStyle = inks[i % 4];
            c.fillRect(x, H / 2 - 9, 18, 18);
            x += 36;
            c.fillStyle = "#f4f4f4";
            c.fillText(text, x, H / 2 + 3);
            x += c.measureText(text).width + 70;
            i++;
        }
        ticker.needsUpdate = true;
    }

    let time = 0;
    return {
        group,
        showCredit,
        writeTicker,
        /** Where the Balance is, in percent: [credits, statements, released]. */
        setColumns(parts) {
            const top = Math.max(...parts, 1);
            parts.forEach((value, i) => {
                columns[i].target = Math.max(0.05, (value / top) * 3.6);
            });
        },
        update(seconds) {
            time += seconds;
            creditHolder.rotation.y = Math.sin(time * 0.25) * 0.6;
            ticker.offset.x = (time * 0.035) % 1;
            for (const c of columns) {
                c.mesh.scale.y +=
                    (c.target - c.mesh.scale.y) * Math.min(1, seconds * 2);
                c.mesh.position.y = BALANCE_PLINTH.height + c.mesh.scale.y / 2;
            }
        },
        dispose() {
            credit.dispose();
            owned.forEach((thing) => thing.dispose());
        },
    };
}
