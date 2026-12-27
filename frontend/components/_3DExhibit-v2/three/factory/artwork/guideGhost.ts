// The see-through guide Studio shows at an artwork's guide spot. Editor
// only: Studio's Guide spot section creates it, so visitors never load it.
// Built like the spawn component's avatar (kits/cyber/components/spawn).

import { Vector3, type Object3D } from "three";
import VRMS from "@3factory/player/vrms.json";
import GLTF from "@3gltf";
import Players from "@3factory/player";
import Scene from "@3scene";
import Camera from "@3camera";
import {
    DEFAULT_PLAYER_AVATAR_PICTURE,
    USER_HEIGHT,
} from "@components/_3DExhibit-v2/three/constants";
import { UPDATE_USERNAME } from "@components/_3DExhibit-v2/three/factory/player/constants";
import { GUIDE_GHOST_SCALE, scaledAvatarValue } from "./guideGhostSize";
import { ArtworkGuide, defaultGuide, guideWorldPose } from "./guideSpot";

/** How solid the guide looks; the avatar shader dissolves below 1. */
export const GUIDE_GHOST_OPACITY = 0.69;

const GUIDE_VRM = VRMS.sunshine.url;

let ghost: any = null;
let loading: Promise<any> | null = null;
/** Bumped by every hide, so a load that finishes late is dropped. */
let generation = 0;
let wanted: { artwork: Object3D; guide: ArtworkGuide } | null = null;

async function createGhost() {
    if ((GLTF as any)[GUIDE_VRM] == null) {
        await (GLTF as any).loadOnce({ name: GUIDE_VRM, url: GUIDE_VRM });
    }
    const avatar = (Players as any).get({
        userData: {
            avatar: DEFAULT_PLAYER_AVATAR_PICTURE,
            username: "guide",
            walletId: "guide",
            isAdmin: false,
            VRM: GUIDE_VRM,
        },
        exhibit: { id: "guide" },
        user: { id: "guide" },
        roomParameters: { user_height: USER_HEIGHT },
        sessionId: "guide",
        isDummy: true,
        animation: 0,
    });
    avatar.updatePlayer({
        type: UPDATE_USERNAME,
        payload: "Guide",
        textOnly: true,
    });
    avatar.username.wrapper["ignoreLOD"] = true;
    avatar.avatar3D["ignoreLOD"] = true;
    avatar.scaleVRM(
        scaledAvatarValue(avatar.avatar3D.scale, GUIDE_GHOST_SCALE)
    );
    avatar.setOpacity(GUIDE_GHOST_OPACITY);
    avatar.visible = true;
    return avatar;
}

function place() {
    if (ghost == null || wanted == null) return;
    const { position, rotationY } = guideWorldPose(
        wanted.artwork,
        wanted.guide
    );
    ghost.position.copy(position);
    ghost.rotation.set(0, rotationY, 0);
}

/** Shows the guide at `artwork`'s guide spot, or moves it there. */
export function showGuideGhost(artwork: Object3D, guide: ArtworkGuide) {
    wanted = { artwork, guide };
    if (ghost) {
        place();
        return;
    }
    if (loading) return;
    const mine = generation;
    loading = createGhost()
        .then((avatar) => {
            loading = null;
            if (mine !== generation) {
                disposeAvatar(avatar);
                // Hidden and shown again while this one loaded.
                if (wanted) showGuideGhost(wanted.artwork, wanted.guide);
                return;
            }
            ghost = avatar;
            place();
        })
        .catch((error) => {
            loading = null;
            console.error("[guide] could not load the guide avatar", error);
        });
}

/** Moves a shown guide (e.g. while its artwork is dragged). */
export function updateGuideGhost(artwork: Object3D, guide: ArtworkGuide) {
    if (wanted == null) return;
    wanted = { artwork, guide };
    place();
}

/** Removes the guide. */
export function hideGuideGhost() {
    generation++;
    wanted = null;
    if (ghost) {
        disposeAvatar(ghost);
        ghost = null;
    }
}

function disposeAvatar(avatar: any) {
    // Dummy players aren't removed by their own dispose.
    (Scene as any).remove(avatar);
    avatar.dispose();
}

const DOWN = new Vector3(0, -1, 0);

/**
 * A first guide spot for `artwork`, standing on the collision floor under
 * that spot when the space has one to ask (the floor at 0 otherwise).
 */
export function defaultGuideFor(artwork: Object3D): ArtworkGuide {
    const flat = defaultGuide(artwork, null);
    const { position } = guideWorldPose(artwork, {
        ...flat,
        offset: { ...flat.offset, y: 0 },
    });
    let floorY: number | null = null;
    try {
        const world = (Camera as any).currentControls?.world;
        const hit = world?.rayIntersect?.(position, DOWN);
        if (hit && Number.isFinite(hit.distance)) {
            floorY = position.y - hit.distance;
        }
    } catch {
        // No collision world in this mode: keep the floor at 0.
    }
    return defaultGuide(artwork, floorY);
}
