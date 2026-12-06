import { splitTriangles, type Recipe } from "../lib/rebuild.ts";

/** Kongtopia (destination kongtopia_final). */
export const slug = "kongtopia_final";

/** The file the destination serves today as low, mid and high. */
export const source =
    "https://cyber.mypinata.cloud/ipfs/QmZMbwTo4r2YBY2ZMDP4cRj6gh9PfbCRan4vTzFAFMoS4X";

export const recipe: Recipe = {
    mergeGroups: ["display", "collision", "collision_invisible"],
    mergeCell: 64,
    keep: [/^Portal_/, /^Entry_Boat/, /^Boat_Gate_Col$/],
    ktx2MinSize: 512,
    ktx2Quality: 255,
    flatDeviation: 3.5,
    roughnessTolerance: 3,
    positionBits: 16,
    // The island's invisible wall has one face across the front of the dock,
    // between visitors and the boat (z = 13.6, x from -34.9 to 32.3). It gets
    // its own name so the world's code can open it when the boat is ready.
    prepare(document, report) {
        const onDockFront = (z: number) => Math.abs(z - 13.6) < 0.05;
        const moved = splitTriangles(
            document,
            "Island_Col",
            "Boat_Gate_Col",
            (a, b, c) =>
                onDockFront(a[2]) && onDockFront(b[2]) && onDockFront(c[2])
        );
        if (moved !== 2)
            throw new Error(`dock wall: ${moved} triangles, expected 2`);
        report.notes.push("dock wall in front of the boat named Boat_Gate_Col");
    },
};
