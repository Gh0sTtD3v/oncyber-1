// @ts-check

/**
 * Fills in a fat line's screen size for hit tests when it has never been
 * drawn (three leaves it at 0 and then reports no hit).
 * @param {{ _resolution?: { x: number, y: number, copy: Function }, material?: any }} line
 */
export function syncHitResolution( line ) {

    const own = line._resolution

    if ( !own || ( own.x !== 0 && own.y !== 0 ) ) return

    const res = line.material?.resolution

    if ( res?.isVector2 && res.x > 0 && res.y > 0 ) own.copy( res )
}
