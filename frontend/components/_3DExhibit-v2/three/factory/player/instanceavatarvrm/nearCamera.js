// @ts-check

import { uniform } from "three/tsl";

/**
 * Added to an avatar instance's opacity attribute (geometry.js) to mark it
 * as the visitor's own body in VR, under their eyes (material/index.js):
 * drawn whole however near the camera (no camera fade), and without its
 * head, which is where the eyes are. Opacities are 0 to 1, so the flag
 * reads back as "2 or more".
 */
export const WHOLE_NEAR_CAMERA = 2;

/**
 * World height above which that body is not drawn: its neck. Set each frame
 * by the VR controls; out of reach when nothing is cut.
 */
export const ownBodyCut = uniform(1e9);
