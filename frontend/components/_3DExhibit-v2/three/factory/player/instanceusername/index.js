import { Object3D } from 'three'

import { ATLAS_EVENTS } from '@3factory/atlas/constants'

import Wrapper from './wrapper.js'

import Emitter from '@3emitter'

import Events from '@3events'

import Players from "@3factory/player"

import PipeLineMesh from '@3abstract/pipelinemesh'

import Camera from '@3camera'

import Renderer from '@3renderer'

import { APP_STATES, CANVAS, CURRENT_STATE, LOD_VRM_VISIBILITY } from '@3constants'

import { DEFAULT_PLAYER_AVATAR_PICTURE } from '../constants.js'

import { createNameTags } from '@features/name-tags/nameTags'

import { extraNameTags } from '@features/name-tags/extraNameTags'

/*
 * Name tags over the players: the shared tags ( features/name-tags ), the
 * same as the lobby's, drawn as sharp distance field text in one instanced
 * draw. The username atlas still hands each player a block whose wrapper
 * carries the tag's position, visibility and opacity ( chat bubbles move
 * and fade it ); the tag itself is written here every frame from those.
 */

const MAX_TAGS = 64

const MAX_DISTANCE = Math.min( 50, LOD_VRM_VISIBILITY )

export default class InstanceUserName extends Object3D {

	constructor( atlas ){

		super()

		this.atlas = atlas

		this.onBlockDataEvent = this.onBlockData.bind(this)

		this.atlas.on(ATLAS_EVENTS.BLOCK_DATA, this.onBlockDataEvent )

		this.onBlockRemoveEvent = this.onBlockRemove.bind(this)

		this.atlas.on(ATLAS_EVENTS.REMOVE_BLOCK, this.onBlockRemoveEvent )

		this.tags = createNameTags( this, MAX_TAGS, {

			// hidden only when the camera is inside the head ( first person )
			closeFade: [ 0.8, 1.4 ],

			fallbackPhoto: DEFAULT_PLAYER_AVATAR_PICTURE,

			createMesh: ( geometry, material, occlusionMaterial ) => new PipeLineMesh( geometry, material, {

				occlusionMaterial,

				visibleOnMirror: false
			})
		})

		this.tags.mesh.matrixAutoUpdate = false

		this.shown = []

		// after the players and the camera moved, before the frame draws
		this.updateEvent = this.update.bind(this)

		Emitter.on(Events.DUSK_UPDATE, this.updateEvent)
	}

	onBlockRemove( block ){

		if( block.wrapper ) {

			block.wrapper = null
		}
	}

	onBlockData( blocks ){

		let i = 0

		while( i < blocks.length ) {

			const block = blocks[i]

			if( block.wrapper == null ) {

				block.wrapper = new Wrapper()
			}

			i++
		}
	}

	update(){

		const tags = this.tags

		tags.begin()

		const camera = Camera.current

		// Looking at an artwork's details, the art is the subject: no tags
		// over it, the visitor's own included.
		const viewingArt =
			CURRENT_STATE === APP_STATES.TRANSITION ||
			CURRENT_STATE === APP_STATES.EXPOSITION

		if( !this.visible || camera == null || viewingArt ) {

			tags.end( camera || Camera.mainCamera, 0 )

			return
		}

		const main = Players.main?.position

		const shown = this.shown

		shown.length = 0

		for( const player of Players.instances ) {

			const wrapper = player.username?.wrapper

			const position = wrapper?.position

			if( !player.visible || !wrapper?.visible || position == null ) continue

			let distance = 0

			if( main && !wrapper.ignoreLOD ) {

				distance = Math.hypot( position.x - main.x, position.y - main.y, position.z - main.z )

				if( distance >= MAX_DISTANCE ) continue
			}

			const photo = player.nameTagTextOnly ? "" : ( player.nameTagPhoto || DEFAULT_PLAYER_AVATAR_PICTURE )

			shown.push( {
				key: player.userData?.sessionId || "",
				name: player.userData?.username || "",
				photo,
				position,
				opacity: wrapper.opacity ?? 1,
				distance
			} )
		}

		// Tags for others in the space ( AI avatars ), like a player's.
		for( const [ id, extra ] of extraNameTags() ) {

			const position = extra.position()

			if( position == null || !extra.name ) continue

			let distance = 0

			if( main ) {

				distance = Math.hypot( position.x - main.x, position.y - main.y, position.z - main.z )

				if( distance >= MAX_DISTANCE ) continue
			}

			shown.push( { key: id, name: extra.name, photo: extra.photo || DEFAULT_PLAYER_AVATAR_PICTURE, position, opacity: extra.opacity?.() ?? 1, distance } )
		}

		// a full space keeps the nearest
		if( shown.length > MAX_TAGS ) shown.sort( ( a, b ) => a.distance - b.distance )

		for( const { key, name, photo, position, opacity } of shown ) {

			tags.show( key, name, photo, position.x, position.y, position.z, false, opacity )
		}

		// in VR there is no single screen to keep a size on: world size
		const presenting = Renderer.xr?.isPresenting === true

		tags.end( camera, presenting ? 0 : ( CANVAS?.clientHeight || 0 ) )
	}

	dispose(){

		this.atlas.off(ATLAS_EVENTS.BLOCK_DATA, this.onBlockDataEvent )

		this.atlas.off(ATLAS_EVENTS.REMOVE_BLOCK, this.onBlockRemoveEvent )

		Emitter.off(Events.DUSK_UPDATE, this.updateEvent )

		this.tags.dispose()
	}
}
