// @ts-check

import {

	ArrayCamera,

	HalfFloatType,

	Matrix4,

	PerspectiveCamera,

	Plane,

	RenderTarget,

	Vector3,

	Vector4,

	WebGPUCoordinateSystem

} from 'three'

import {

	Fn,

	cameraIndex,

	positionWorld,

	screenUV,

	uniformArray,

	vec2,

	vec4

} from 'three/tsl'

/**
 * Planar reflections (a mirror floor, water) on a headset.
 *
 * three's `reflector()` draws the reflection for the camera that draws the
 * mirror. A headset draws both eyes at once with an `ArrayCamera`, and the
 * reflector's copy of that camera has no eyes, so three culled everything:
 * in VR a mirror floor was black and water had no reflection. One reflection
 * for both eyes would not do either: each eye has to see the mirror from
 * where it is, or the two pictures disagree.
 *
 * So in VR each eye gets its own mirrored view, both drawn in one pass into
 * one texture, eye i in its i-th half. The mirror's shader, built for the
 * headset's camera, projects each of its points through the virtual eye of
 * the eye it is drawing to find its reflection: that needs neither the
 * size of the frame nor where the eyes sit in it.
 */

/**
 * The two eyes of a headset's camera, or null (any other camera: three's
 * own reflection is right for it). A multiview camera draws both eyes in one
 * call and has no eye index, so it is left to three as well.
 *
 * @param { import('three').Camera } camera
 * @returns { PerspectiveCamera[] | null }
 */
export function headsetEyes( camera ) {

	const pair = /** @type { any } */ ( camera )

	if( pair?.isArrayCamera !== true || pair.isMultiViewCamera === true ) return null

	return pair.cameras?.length === 2 ? pair.cameras : null
}

const _normal = new Vector3()

const _mirrorPosition = new Vector3()

const _eyePosition = new Vector3()

const _view = new Vector3()

const _lookAt = new Vector3()

const _aim = new Vector3()

const _rotation = new Matrix4()

const _plane = new Plane()

const _clipPlane = new Vector4()

const _q = new Vector4()

/**
 * Sets `virtual` to the eye's view in the mirror, as three's `reflector()`
 * does for one camera: the eye reflected in the mirror's plane (the mirror's
 * local +Z is its normal), its projection mirrored in x, and its near plane
 * on the mirror, so nothing behind the mirror shows in the reflection. The
 * virtual eye keeps the eye's scale (VR scales the visitor to the space), so
 * the eye's projection, made for its own units, stays right.
 *
 * @param { PerspectiveCamera } eye - its world matrix and projection current
 * @param { PerspectiveCamera } virtual
 * @param { import('three').Object3D } mirror
 * @returns { boolean } whether the eye is in front of the mirror
 */
export function mirrorEye( eye, virtual, mirror ) {

	_mirrorPosition.setFromMatrixPosition( mirror.matrixWorld )

	_rotation.extractRotation( mirror.matrixWorld )

	_normal.set( 0, 0, 1 ).applyMatrix4( _rotation )

	_eyePosition.setFromMatrixPosition( eye.matrixWorld )

	_view.subVectors( _mirrorPosition, _eyePosition )

	const inFront = _view.dot( _normal ) <= 0

	_view.reflect( _normal ).negate().add( _mirrorPosition )

	_rotation.extractRotation( eye.matrixWorld )

	_lookAt.set( 0, 0, - 1 ).applyMatrix4( _rotation ).add( _eyePosition )

	_aim.subVectors( _mirrorPosition, _lookAt ).reflect( _normal ).negate().add( _mirrorPosition )

	virtual.coordinateSystem = eye.coordinateSystem

	virtual.position.copy( _view )

	virtual.scale.setFromMatrixScale( eye.matrixWorld )

	virtual.up.set( 0, 1, 0 ).applyMatrix4( _rotation ).reflect( _normal )

	virtual.lookAt( _aim )

	virtual.near = eye.near

	virtual.far = eye.far

	virtual.updateMatrixWorld()

	const projection = virtual.projectionMatrix.copy( eye.projectionMatrix )

	const e = projection.elements

	// The reflection is mirrored in x, so is the eye's off-centre projection.
	e[ 8 ] *= - 1

	e[ 12 ] *= - 1

	// Oblique near plane on the mirror (Lengyel, as three does).
	_plane.setFromNormalAndCoplanarPoint( _normal, _mirrorPosition ).applyMatrix4( virtual.matrixWorldInverse )

	_clipPlane.set( _plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant )

	_q.set(
		( Math.sign( _clipPlane.x ) + e[ 8 ] ) / e[ 0 ],
		( Math.sign( _clipPlane.y ) + e[ 9 ] ) / e[ 5 ],
		- 1,
		( 1 + e[ 10 ] ) / e[ 14 ]
	)

	_clipPlane.multiplyScalar( 1 / _clipPlane.dot( _q ) )

	e[ 2 ] = _clipPlane.x

	e[ 6 ] = _clipPlane.y

	e[ 10 ] = virtual.coordinateSystem === WebGPUCoordinateSystem ? _clipPlane.z : _clipPlane.z + 1

	e[ 14 ] = _clipPlane.w

	virtual.projectionMatrixInverse.copy( projection ).invert()

	return inFront
}

/**
 * The size of a headset's reflection texture: as many pixels as three's own
 * (one camera) target of `width` x `height`, split between the eyes, each
 * eye's view in the proportions of that target. It costs a headset what the
 * reflection costs a screen.
 *
 * @param { number } width
 * @param { number } height
 * @returns { { width: number, height: number } } both eyes, side by side
 */
export function headsetSize( width, height ) {

	const eye = Math.max( 1, Math.round( width * Math.SQRT1_2 ) )

	return { width: eye * 2, height: Math.max( 1, Math.round( height * Math.SQRT1_2 ) ) }
}

/**
 * One mirror's reflection for a headset: each eye's view in the mirror, side
 * by side in one texture. Cheap to make: the texture is made on the first VR
 * frame.
 */
export class HeadsetReflection {

	/**
	 * @param { { width: number, height: number, samples?: number } } size -
	 *   three's own target's for this mirror (see `headsetSize`)
	 */
	constructor( { width, height, samples = 0 } ) {

		this.size = { ...headsetSize( width, height ), samples }

		this.eyes = [ new PerspectiveCamera(), new PerspectiveCamera() ]

		for( const eye of this.eyes ) eye.viewport = new Vector4()

		this.camera = new ArrayCamera( this.eyes )

		/** Each virtual eye's projection times its view, for the shader. */
		this.viewProjections = [ new Matrix4(), new Matrix4() ]

		this.viewProjection = uniformArray( this.viewProjections, 'mat4' )

		/** @type { RenderTarget | null } */
		this.target = null

		/** For the blur, made when first needed. @type { RenderTarget | null } */
		this.blurTarget = null
	}

	/** The texture both eyes' views are drawn in. */
	getTarget() {

		const { width, height, samples } = this.size

		this.target ??= new RenderTarget( width, height, { type: HalfFloatType, samples } )

		return this.target
	}

	/** A target the size of `getTarget()`'s, for a blur pass. */
	getBlurTarget() {

		const { width, height } = this.size

		this.blurTarget ??= new RenderTarget( width, height, { type: HalfFloatType } )

		return this.blurTarget
	}

	/**
	 * Where the mirror reads its reflection, `shift` (ripples, in a screen's
	 * uv units) added. Decided when three builds the mirror's shader for a
	 * camera: for a headset's, the eye being drawn projects the point through
	 * its virtual eye into its own half of `getTarget()`; for any other,
	 * three's own `screenUV.flipX()` into three's own target.
	 *
	 * @param { any } [ shift ] - a TSL vec2
	 * @returns { any } a TSL vec2
	 */
	uvNode( shift = vec2( 0, 0 ) ) {

		return Fn( ( builder ) => {

			// the camera this shader is built for
			const camera = /** @type { any } */ ( builder ).camera

			if( headsetEyes( camera ) === null ) return screenUV.flipX().add( shift )

			const clip = this.viewProjection.element( cameraIndex ).mul( vec4( positionWorld, 1.0 ) )

			const ndc = clip.xy.div( clip.w )

			const left = cameraIndex.toFloat().mul( 0.5 )

			// x into the eye's half, y down as screen uvs run; an eye's view is
			// half the texture wide, and so is its share of the shift
			const uv = vec2( ndc.x.add( 1.0 ).mul( 0.25 ).add( left ), ndc.y.oneMinus().mul( 0.5 ) )
				.add( shift.mul( vec2( 0.5, 1.0 ) ) )

			// ripples never reach into the other eye's view
			return vec2( uv.x.clamp( left, left.add( 0.5 ) ), uv.y )
		} )()
	}

	/**
	 * Draws each eye's view in the mirror into `getTarget()`, standing in
	 * for three's `updateBefore`: the reflector node's texture is pointed at
	 * the target, `hasOutput` says whether it holds a reflection. Leaves the
	 * renderer as it found it.
	 *
	 * @param { any } reflector - three's ReflectorBaseNode
	 * @param { { renderer: any, scene: import('three').Scene } } frame
	 * @param { PerspectiveCamera[] } eyes - from `headsetEyes`
	 */
	update( reflector, { renderer, scene }, eyes ) {

		const target = this.getTarget()

		reflector.textureNode.value = target.texture

		const half = target.width / 2

		let seen = false

		eyes.forEach( ( eye, i ) => {

			const virtual = this.eyes[ i ]

			if( mirrorEye( eye, virtual, reflector.target ) ) seen = true

			virtual.viewport.set( i * half, 0, half, target.height )

			this.viewProjections[ i ].multiplyMatrices( virtual.projectionMatrix, virtual.matrixWorldInverse )
		} )

		const currentRenderTarget = renderer.getRenderTarget()

		const currentMRT = renderer.getMRT()

		const currentAutoClear = renderer.autoClear

		renderer.setMRT( null )

		renderer.setRenderTarget( target )

		renderer.autoClear = true

		if( seen || reflector.forceUpdate ) {

			// The pair's own matrices only order the draws; each eye culls and
			// draws with its own.
			const pair = this.camera

			const [ first ] = this.eyes

			pair.coordinateSystem = first.coordinateSystem

			first.matrixWorld.decompose( pair.position, pair.quaternion, pair.scale )

			pair.near = first.near

			pair.far = first.far

			pair.updateMatrixWorld()

			pair.projectionMatrix.copy( first.projectionMatrix )

			pair.projectionMatrixInverse.copy( first.projectionMatrixInverse )

			renderer.render( scene, pair )

			reflector.hasOutput = true
		}
		else if( reflector.hasOutput ) {

			// Both eyes behind the mirror: nothing to reflect.
			renderer.clear()

			reflector.hasOutput = false
		}

		renderer.setMRT( currentMRT )

		renderer.setRenderTarget( currentRenderTarget )

		renderer.autoClear = currentAutoClear

		reflector.forceUpdate = false
	}

	dispose() {

		this.target?.dispose()

		this.target = null

		this.blurTarget?.dispose()

		this.blurTarget = null
	}
}
