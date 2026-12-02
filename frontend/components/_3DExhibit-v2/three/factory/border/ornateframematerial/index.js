import {

    Fn,
    vec3,
    vec4,
    max,
    pow,
    dot,
    normalize,
    attribute,
    varying,
    normalWorld,

} from "three/tsl"

import { ArtworkNodeMaterial } from "@3factory/artwork/nodematerial"

const LIGHT = normalize( vec3( -0.35, 0.85, 0.4 ) )

const SHEEN = normalize( vec3( -0.2, 0.55, 0.8 ) )

/**
 * Carved gilt frames (the "lobby" style): unlit like the rest of the
 * artwork pipeline, with a fixed light from above and a soft metallic sheen
 * so the faceted relief reads. Faces are flat (one normal per triangle).
 */
export const ornateShade = Fn( ( [ color, normal ] ) => {

    const diffuse = max( dot( normal, LIGHT ), 0.0 )

    const sheen = pow( max( dot( normal, SHEEN ), 0.0 ), 14.0 )

    const lit = color.mul( diffuse.mul( 0.75 ).add( 0.38 ) )

    return vec4( lit.add( color.add( vec3( 0.35, 0.3, 0.2 ) ).mul( sheen.mul( 0.45 ) ) ), 1.0 )
} )

const colorNode = varying( ornateShade( attribute( "color", "vec3" ), normalWorld ) )

const occlusionColorNode = vec4( vec3( 0.0 ), 1.0 )

export default class OrnateFrameMaterial extends ArtworkNodeMaterial {

    static get type() {

        return "OrnateFrameMaterial"
    }

    constructor() {

        super()

        this.colorNode = colorNode

        this.fog = true
    }

    setupVariant( variant ) {

        if( variant == "OCCLUSION" ) {

            return { colorNode: occlusionColorNode, fog: false }
        }

        return null
    }
}
