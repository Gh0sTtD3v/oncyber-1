import { Group, Mesh, PlaneGeometry, Raycaster, Vector3 } from "three";
import { placeHitArea } from "./galleryFrameHit";

function setup() {
    const room = new Group();
    room.position.set(5, 0, 0);
    const artwork = new Group();
    artwork.position.set(1, 1.6, 0);
    artwork.rotation.y = Math.PI / 2;
    artwork.scale.set(2, 2, 1);
    const screen = new Mesh(new PlaneGeometry(1, 0.5));
    artwork.add(screen);
    artwork.raycastMesh = screen;
    room.add(artwork);
    room.updateMatrixWorld(true);
    const layout = {
        outer: { w: 2.6, h: 1.4 },
        label: { x: 1.8, w: 0.56 },
    };
    const entry = {};
    placeHitArea(artwork, entry, layout, -0.02);
    room.updateMatrixWorld(true);
    return { artwork, screen, entry, room };
}

// A ray along the wall's normal, through a point in the artwork's axes.
function hits(artwork, screen, x, y) {
    const origin = new Vector3(x, y, 5)
        .applyQuaternion(artwork.quaternion)
        .add(artwork.position)
        .applyMatrix4(artwork.parent.matrixWorld);
    const direction = new Vector3(0, 0, -1).applyQuaternion(artwork.quaternion);
    return new Raycaster(origin, direction).intersectObject(screen, true);
}

test("a click on the moulding or the label picks the artwork", () => {
    const { artwork, screen, entry } = setup();
    expect(entry.hit.parent).toBe(screen);
    // On the moulding, outside the art.
    const frame = hits(artwork, screen, 1.25, 0.65);
    expect(frame[0].object).toBe(entry.hit);
    expect(frame[0].object.userData.spaceItem).toBe(artwork);
    // On the label beside it.
    expect(hits(artwork, screen, 1.9, -0.6)[0]?.object).toBe(entry.hit);
    // The art itself still takes its own clicks first.
    expect(hits(artwork, screen, 0, 0)[0].object).toBe(screen);
    // Nothing past the label.
    expect(hits(artwork, screen, 2.2, 0)).toHaveLength(0);
});

test("a label taller than its frame is clickable to its top", () => {
    const room = new Group();
    const artwork = new Group();
    const screen = new Mesh(new PlaneGeometry(0.3, 0.3));
    artwork.add(screen);
    artwork.raycastMesh = screen;
    room.add(artwork);
    room.updateMatrixWorld(true);
    const entry = {};
    placeHitArea(
        artwork,
        entry,
        {
            outer: { w: 0.4, h: 0.4 },
            label: { x: 0.5, y: 0.1, w: 0.3, h: 0.6 },
        },
        -0.02
    );
    room.updateMatrixWorld(true);
    // Above the frame's top edge, on the label.
    expect(hits(artwork, screen, 0.5, 0.35)[0]?.object).toBe(entry.hit);
});
