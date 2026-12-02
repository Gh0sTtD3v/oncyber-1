import {

    Fn,
    vec3,
    vec4,
    max,
    pow,
    abs,
    dot,
    mix,
    normalize,
    reflect,
    smoothstep,
    attribute,
    normalWorld,
    positionWorld,
    cameraPosition,

} from "three/tsl"

import { ArtworkNodeMaterial } from "@3factory/artwork/nodematerial"

const LIGHT = normalize( vec3( -0.35, 0.85, 0.4 ) )

/**
 * Carved gilt frames (the "lobby" style, shown as Renaissance): unlit like
 * the rest of the artwork pipeline, but shaded as polished metal. The view
 * reflects off each facet into a made-up room (dark floor, a bright band at
 * the horizon, a soft ceiling), tinted by the frame colour the way gold or
 * silver tints what it reflects, plus a sharp highlight from a fixed light.
 * Faces are flat (one normal per triangle), so the relief glints as the
 * visitor walks past.
 */
export const ornateShade = Fn( ( [ color, normal ] ) => {

    const n = normalize( normal )

    const view = normalize( cameraPosition.sub( positionWorld ) )

    const r = reflect( view.negate(), n )

    // The reflected room: floor, horizon band, ceiling.
    const ceiling = smoothstep( -0.15, 0.75, r.y )

    const band = pow( max( abs( r.y.sub( 0.12 ) ).mul( -3.5 ).add( 1.0 ), 0.0 ), 2.0 )

    const env = ceiling.mul( 0.62 ).add( band.mul( 0.7 ) ).add( 0.16 )

    const diffuse = max( dot( n, LIGHT ), 0.0 )

    const metal = color.mul( env.add( diffuse.mul( 0.3 ) ) )

    // A tinted glint: metals keep their colour in the highlight.
    const glint = pow( max( dot( r, LIGHT ), 0.0 ), 28.0 )

    const tint = mix( color, vec3( 1.0 ), 0.45 )

    return vec4( metal.add( tint.mul( glint.mul( 0.85 ) ) ), 1.0 )
} )

const colorNode = ornateShade( attribute( "color", "vec3" ), normalWorld )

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
