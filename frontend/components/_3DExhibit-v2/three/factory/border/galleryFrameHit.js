// @ts-check

import {
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    PlaneGeometry,
    Vector3,
} from "three";

const _v = new Vector3();

const _m = new Matrix4();

const _parent = new Matrix4();

const _size = new Vector3();

// One unit plane for every frame's hit area; never drawn.
const HIT_GEOMETRY = new PlaneGeometry(1, 1);

const HIT_MATERIAL = new MeshBasicMaterial({ visible: false });

/**
 * An invisible plane over the whole frame, behind the art, as a child of the
 * artwork's raycast mesh: a click on the moulding, the mat or the label
 * picks the artwork (in Studio, its menu), like a click on the art does. The
 * art itself is nearer, so it still takes its own clicks.
 *
 * @param { any } artwork a SpaceArtwork
 * @param { any } entry
 * @param { { outer: { w: number, h: number }, label: any } } layout
 * @param { number } z the wall plane, in the artwork's axes
 */
export function placeHitArea(artwork, entry, layout, z) {
    const target = artwork.raycastMesh;

    if (target == null) return;

    if (entry.hit == null) {
        entry.hit = new Mesh(HIT_GEOMETRY, HIT_MATERIAL);

        entry.hit.name = "galleryFrameHit";

        entry.hit.userData.spaceItem = artwork;
    }

    const hit = entry.hit;

    if (hit.parent !== target) target.add(hit);

    // Cover the frame and, when there is one, the label beside it.
    const { outer, label } = layout;

    const right = label ? label.x + label.w / 2 : outer.w / 2;

    const left = -outer.w / 2;

    // A label can be taller than a small frame: cover its top too.
    const labelTop = label ? label.y + label.h / 2 : NaN;

    const top = Number.isFinite(labelTop)
        ? Math.max(outer.h / 2, labelTop)
        : outer.h / 2;

    const bottom = -outer.h / 2;

    _v.set((left + right) / 2, (top + bottom) / 2, z)
        .applyQuaternion(artwork.quaternion)
        .add(artwork.position);

    _size.set(right - left, top - bottom, 1);

    _m.compose(_v, artwork.quaternion, _size);

    // The boxes are placed in the artworks' container; express the plane in
    // the raycast mesh's own space.
    artwork.parent?.updateWorldMatrix(true, false);

    target.updateWorldMatrix(true, false);

    if (artwork.parent) _m.premultiply(artwork.parent.matrixWorld);

    _parent.copy(target.matrixWorld).invert();

    _m.premultiply(_parent);

    _m.decompose(hit.position, hit.quaternion, hit.scale);

    hit.updateMatrix();
}
