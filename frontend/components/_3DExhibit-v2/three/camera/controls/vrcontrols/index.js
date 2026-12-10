
// @ts-check

import { Group, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, Quaternion, RingGeometry, Vector3 } from 'three'

import Events from '@3events'

import Emitter from '@3emitter'





import mediator from '@3mediator'

import DiskCursor from '@3factory/cursor/diskcursor'


import { AbstractControls } from '../abstract'


import { Physics } from '../physics';




import XRControllerFactory from "./xrcontrollerfactory"

import Renderer from "@3renderer"

import { VRMenu } from "./vrMenu"

import { VR_MENU_START, menuTakesSelect, transitionVRMenu } from "./vrMenuMachine"

import { choosePointer, floorTarget, holdsController, pointsByItself } from "./vrPointer"

import { VRDiagnostics, describeDrawing } from "./vrDiagnostics"

import { amplitude_logAnalyticsEvent } from "@utils/analytics"

import Players from "@3factory/player"

import { VR_MENU } from "./vrMenuMachine"

import { BODY, FLOOR_DWELL_START, bodyFit, followHead, ringArcIndices, scaleFor, stepFloorDwell, vrWorldScale } from "./vrLook"

import { STICK, easeStep, readSticks, walkFactor } from "./vrComfort"

import { LEGACY_PACE } from "../physics/groundMotion"

import { MINIMUM_MIX_RATIO } from "@3constants"

import { ownBodyCut } from "@3factory/player/instanceavatarvrm/nearCamera"

/** The look-to-move ring on the floor cursor (radius 0.5). */
const DWELL_RING = { INNER: 0.42, SEGMENTS: 64 }

/** World units: nearer than this is not drawn (the body is close to the eyes). */
const VR_NEAR = 0.05

const DOWN = new Vector3(0, -1, 0)




export class VRControls extends AbstractControls {


    /**
     * @param { import("@gltypes").ControlsOptions } opts
     */
    constructor(opts) {

        super()

        this.BUTTONS = {
            A: 4,
            B: 5
        }

        this.name = 'VRControls'

        this.currentSpace = opts.space

        this.roomParameters = opts.roomParameters

        this.cameraWrapper = new Group()

        this.cameraWrapper.rotation.order = "YXZ"

        this.currentSpace.scene.add(this.cameraWrapper)

        this.setCamera(opts.camera)

        /** @type { Group } */
        this.controller1 = null

        /** @type { Group } */
        this.controller2 = null

        this.matrix1 = new Matrix4()

        /**
         * What aims: a controller, or the head on a headset without one
         * (vrPointer.js). `lastPointer` is the controller that clicked last.
         */
        this.pointer = null

        this.lastPointer = null

        /** The look-down menu (vrMenu.js, vrMenuMachine.js). */
        this.menu = null

        /** @type { import('./vrMenuMachine').VRMenuState } */
        this.menuState = VR_MENU_START

        /** Whether the click being held started on the menu. */
        this.menuPress = false

        /** The floor the pointer is on, where a click moves to (or null). */
        this.floorPoint = null

        /** What this VR visit reports (vrDiagnostics.js). */
        this.diagnostics = null

        /** Whether a volume button is held as a click. */
        this.volumeHeld = false

        /** Moving by looking at the floor (vrLook.js). */
        this.floorDwell = FLOOR_DWELL_START

        /** Whether a click came while the head aimed: then it has a button, and looking does not move. */
        this.headClicked = false

        /** The visitor's body heading in VR (radians), or null before the first frame. */
        this.bodyYaw = null

        /** How the avatar is drawn bigger or smaller in VR, to undo (fitBody). */
        this.bodyFitted = null

        /** The avatar's opacity before VR showed it, to give back. */
        this.bodyOpacity = null

        /** @type { Group } */
        this.controllerGrip1 = null

        /** @type { Group } */
        this.controllerGrip2 = null

        /** Whether the turning stick has come back since its last turn (vrComfort.js). */
        this.turnArmed = true

        /** How far the eyes are shown above the body's eye height, easing over a step (units). */
        this.stepOffset = 0

        /** The rig's height as last shown, or null: anything else moved it since. */
        this.shownY = null

        /** The body's height before this frame's moves. */
        this.bodyY = 0

        this.initCamera()

        this.world = new Physics(opts)

        this.playerState = this.world.playerState

    }

    async init() {

        await this.world.init()
    }

    reset() {

        this.playerState.reset()
    }

    copyState(otherControls) {

        this.world.copyState(otherControls.world)
    }

    initCamera() {

        this.cameraWrapper.position.copy(this.camera.position)

        this.cameraWrapper.rotation.copy(this.camera.rotation)

        this.camera.position.set(0,0,0)

        this.camera.rotation.set(0,0,0)

        this.cameraWrapper.updateMatrixWorld(true)

        this.camera.updateMatrixWorld(true)
    }


    initVRControllers() {

        if(this.controller1 != null) return

        const { controller1, controller2, controllerGrip1, controllerGrip2 } = XRControllerFactory.getControllers()


        this.controller1 = controller1

        this.controller2 = controller2

        this.controllerGrip1 = controllerGrip1

        this.controllerGrip2 = controllerGrip2

        this.payload1 = {
            isVR: true,
            index: 1,
            controller: this.controller1
        }


        this.mouseCursor = DiskCursor.get({ roomParameters: this.roomParameters })

        this.currentSpace.scene.add(this.mouseCursor)

        // The cursor's border fills round, like a clock hand, as a look at
        // the floor counts towards moving there: a faint track, then the arc.
        const ring = (opacity) => new Mesh(

            new RingGeometry(DWELL_RING.INNER, 0.5, DWELL_RING.SEGMENTS, 1, Math.PI / 2),

            new MeshBasicMaterial({

                color: 0xffffff,

                transparent: true,

                opacity,

                depthWrite: false,

                polygonOffset: true,

                polygonOffsetFactor: -3.0,

                polygonOffsetUnits: -10.0,
            })
        )

        this.dwellTrack = ring(0.2)

        this.dwellFill = ring(0.85)

        this.dwellFill.renderOrder = 1

        this.dwellTrack.add(this.dwellFill)

        this.dwellTrack.visible = false

        this.mouseCursor.add(this.dwellTrack)
    }

    /** @param { PerspectiveCamera } camera */
    setCamera(camera) {

        if(this.camera) {

            this.cameraWrapper.remove(this.camera)
        }

        this.camera = camera

        this.cameraWrapper.add(camera)

        this.world?.setCamera(camera)
    }



    /**
     * A click from any input source: a controller's trigger, a pinch, or a
     * headset's own button (often reported on the second slot, or only
     * while it is held), aimed by the pointer.
     */
    onSelectStart = (event) => {

        if (pointsByItself(event?.target)) this.lastPointer = event.target

        this.aim()

        // A button that clicks while the head aims: it moves you, looking need not.
        if (this.pointer === this.camera && event?.target != null) this.headClicked = true

        if (menuTakesSelect(this.menuState, this.menuHover())) {

            this.menuPress = true

            return
        }

        this.menuPress = false

        mediator.mousedown(this.payload1)
    }

    onSelectEnd = () =>  {

        if (this.menuPress) {

            this.menuPress = false

            this.setMenuState(transitionVRMenu(this.menuState, {

                type: 'select',

                hover: this.menuHover(),
            }))

            return
        }

        mediator.mouseup(this.payload1)

        const target = this.floorPoint?.clone()

        setTimeout(() => {

            if(target) this.moveTo(target)
        })
    }

    /**
     * Moves the visitor to `target` on a floor, keeping their height above
     * the floor (a step up or down a level lands on it).
     *
     * @param { Vector3 } target
     */
    moveTo(target) {

        const user = this.camera.parent

        const below = this.world.collisions ? this.world.rayIntersect(user.position, DOWN) : null

        const height = below ? user.position.y - below.position.y : 0

        user.position.set(target.x, below ? target.y + height : user.position.y, target.z)

        // A move by pointing or looking is not a step: nothing to ease.
        this.stepOffset = 0

        this.bodyY = user.position.y

        this.playerState.veclocity?.set(0, 0, 0)

        this.diagnostics?.moved()
    }

    /**
     * What on the menu is aimed at: by the pointer, or, without a controller
     * in hand, by the head too (a tracked hand need not point at it).
     */
    menuHover() {

        if (!this.menu) return null

        const hover = this.menu.hit(this.pointer)

        if (hover !== null || this.pointer === this.camera || this.holdsController()) return hover

        return this.menu.hit(this.camera)
    }

    /** Whether a controller is in hand (not a tracked hand, not the head). */
    holdsController() {

        return holdsController([this.controller1, this.controller2])
    }

    /**
     * A volume button as the click, on a headset used without controllers
     * (the head or a hand aims). With a controller in hand, the button is
     * left to the volume.
     *
     * @param { boolean } down
     * @returns { boolean } whether the button was used as a click
     */
    onVolume = (down) => {

        if (down && this.holdsController()) return false

        // A repeat of a held button stays ours; a release we never took is not.
        if (down === this.volumeHeld) return down

        this.volumeHeld = down

        if (down) this.onSelectStart({ target: null })

        else this.onSelectEnd()

        return true
    }

    /** What floor the pointer is on: the world's collision mesh along its ray. */
    findFloor() {

        this.floorPoint = null

        if (!this.pointer || !this.world.collisions) return

        if (this.menuState.phase === 'open' || this.menuState.hover !== null) return

        this.pointer.updateWorldMatrix(true, false)

        this.tmpVec3.setFromMatrixPosition(this.pointer.matrixWorld)

        this.tmpForward.set(0, 0, -1).transformDirection(this.pointer.matrixWorld)

        const hit = this.world.rayIntersect(this.tmpVec3, this.tmpForward)

        this.floorPoint = floorTarget(hit && {

            distance: hit.distance,

            position: hit.position,

            normalY: hit.triangle.getNormal(this.tmpNormal).y,
        })
    }

    /** Picks what aims this frame; tells the raycaster when it moved. */
    aim() {

        const pointer = choosePointer({

            controllers: [this.controller1, this.controller2],

            last: this.lastPointer,

            head: this.camera,
        })

        if (pointer !== this.pointer || !this.matrix1.equals(pointer.matrixWorld)) {

            this.pointer = pointer

            this.matrix1.copy(pointer.matrixWorld)

            this.payload1.controller = pointer

            mediator.mousemove(this.payload1)
        }
    }

    /** @param { import('./vrMenuMachine').VRMenuState } state */
    setMenuState(state) {

        if (state === this.menuState) return

        if (state.phase !== this.menuState.phase) this.diagnostics?.menu(state.phase)

        this.menuState = state

        this.menu?.update(state, this.camera)

        if (state.phase === 'exit') {

            // Ending the session takes the page out of VR (world3D: VR_SESSION_END).
            Renderer.xr?.getSession?.()?.end?.().catch(() => {})
        }
    }

    /**
     * Moves by looking: with the head aiming and no button, a steady look at
     * the floor moves there (vrLook.js); the cursor fills as it counts.
     */
    lookToMove(deltaTime) {

        const pitch = Math.asin(Math.max(-1, Math.min(1, this.headForward.y)))

        const looking = this.pointer === this.camera && !this.headClicked &&

            this.menuState.phase === 'hidden' && pitch > VR_MENU.SHOW_PITCH

        if (!looking) {

            this.floorDwell = FLOOR_DWELL_START

            this.dwellTrack.visible = false

            return
        }

        const step = stepFloorDwell(this.floorDwell, {

            look: this.headForward,

            onFloor: this.floorPoint != null,

            dt: deltaTime,
        })

        this.floorDwell = step.state

        this.dwellTrack.visible = step.progress > 0 && !step.move

        this.dwellFill.geometry.setDrawRange(0, ringArcIndices(step.progress, DWELL_RING.SEGMENTS))

        if (step.move && this.floorPoint) this.moveTo(this.floorPoint.clone())
    }

    /**
     * The visitor's own avatar under them: a little behind the eyes, turning
     * with the head, so looking down shows the body (vrLook.js).
     */
    placeBody() {

        const player = Players.main

        const avatar = player?.avatar3D

        if (!avatar || player.deactivated) return

        if (!avatar.visible) avatar.visible = true

        // Drawn whole under the eyes: no fade near the camera (instanceavatarvrm/nearCamera.js).
        avatar.wholeNearCamera = true

        // First person fades the own avatar out; keep what to give back.
        if (this.bodyOpacity == null) this.bodyOpacity = avatar.opacity

        if (avatar.opacity !== 1) avatar.opacity = 1

        this.fitBody(avatar)

        this.camera.getWorldPosition(this.tmpVec3)

        const headYaw = Math.atan2(-this.headForward.x, -this.headForward.z)

        // Looking straight up or down there is no heading: keep the body's.
        const flat = Math.hypot(this.headForward.x, this.headForward.z) > 0.1

        if (this.bodyYaw == null) this.bodyYaw = headYaw

        else if (flat) this.bodyYaw = followHead(this.bodyYaw, headYaw)

        const height = (this.world.collisions?.collider_height ?? 0) / BODY.EYES

        const back = BODY.BACK * height

        player.position.x = this.tmpVec3.x + Math.sin(this.bodyYaw) * back

        player.position.z = this.tmpVec3.z + Math.cos(this.bodyYaw) * back

        player.rotation.y = this.bodyYaw

        // No head: the eyes are there (vrLook.js: BODY.NECK).
        ownBodyCut.value = height > 0 ? player.position.y + height * BODY.NECK : 1e9
    }

    /**
     * Draws the avatar with its head at the eyes (vrLook.js: bodyFit). Only
     * how it is drawn here: its size for the space and for others is kept,
     * and put back when VR ends.
     */
    fitBody(avatar) {

        const factor = bodyFit({

            eye: this.world.collisions?.collider_height,

            head: avatar.headPosition?.y,
        })

        const fit = this.bodyFitted

        const unchanged = fit && fit.avatar === avatar && fit.factor === factor && fit.applied() === fit.value

        if (unchanged) return

        this.unfitBody()

        if (factor === 1) return

        if (avatar.isHighQuality && avatar.highQualityMeshes) {

            const meshes = avatar.highQualityMeshes

            const before = meshes.scale.x

            meshes.scale.setScalar(before * factor)

            this.bodyFitted = { avatar, factor, value: meshes.scale.x, applied: () => meshes.scale.x, undo: () => meshes.scale.setScalar(before) }

            return
        }

        // The instanced draw reads `scale` alone; `setScale` would also move the head the eyes follow.
        const before = avatar.scale

        avatar.scale = scaleFor(before, factor, MINIMUM_MIX_RATIO)

        this.bodyFitted = { avatar, factor, value: avatar.scale, applied: () => avatar.scale, undo: () => { avatar.scale = before } }
    }

    unfitBody() {

        if (this.bodyFitted && this.bodyFitted.applied() === this.bodyFitted.value) this.bodyFitted.undo()

        this.bodyFitted = null
    }

    /** Puts the visitor's avatar back as the page had it (hidden in first person). */
    releaseBody() {

        this.unfitBody()

        const player = Players.main

        if (player?.avatar3D) {

            player.avatar3D.visible = player.visible

            player.avatar3D.wholeNearCamera = false

            ownBodyCut.value = 1e9

            if (this.bodyOpacity != null) player.avatar3D.opacity = this.bodyOpacity
        }

        this.bodyOpacity = null

        this.bodyYaw = null
    }

    /**
     * Sizes the visitor to the space: eyes at a person's height in the
     * headset, whatever units the space is in (vrLook.js).
     */
    fitToSpace() {

        this.cameraWrapper.scale.setScalar(vrWorldScale(this.world.collisions?.collider_height))

        if (this.camera.near === VR_NEAR) return

        this.camera.near = VR_NEAR

        this.camera.updateProjectionMatrix()
    }

    /** The head's forward direction, this frame. */
    headForward = new Vector3(0, 0, -1)

    tmpForward = new Vector3()

    tmpNormal = new Vector3()

    /** Shows the menu's button after a steady look down; dwell counts as a click. */
    updateMenu(deltaTime) {

        if (!this.menu) return

        this.tmpForward.set(0, 0, -1).applyQuaternion(this.camera.getWorldQuaternion(this.tmpQuaternion))

        const pitch = Math.asin(Math.max(-1, Math.min(1, this.tmpForward.y)))

        this.setMenuState(transitionVRMenu(this.menuState, {

            type: 'frame',

            pitch,

            look: this.tmpForward,

            noController: !this.holdsController(),

            hover: this.menuHover(),

            dt: deltaTime,
        }))
    }

    onRaycast = (e) => {

        // console.log("onRaycast", e)

        this.cursorPosition = e.point
    }

    get gamepad1() {
        return this.controller1?.userData?.gamepad
    }

    get gamepad2() {
        return this.controller2?.userData?.gamepad
    }

    tmpVec3 = new Vector3()

    tmpQuaternion = new Quaternion()


    update = (deltaTime, elapsedTime) => {

        // Each frame: a portal can bring another space, with its own units and near plane.
        this.fitToSpace()

        // Moves below start from the body's own height, not the eased one.
        this.unshowStep()

        this.headForward.set(0, 0, -1).applyQuaternion(this.camera.getWorldQuaternion(this.tmpQuaternion))

        this.aim()

        this.updateMenu(deltaTime)

        this.lookToMove(deltaTime)

        // The floor cursor; none while the menu is up or pointed at.
        this.findFloor()

        if(this.floorPoint) {

            this.mouseCursor.visible = true

            this.mouseCursor.position.set(
                this.floorPoint.x,
                this.floorPoint.y + 0.01,
                this.floorPoint.z
            );


        }
        else {

            this.mouseCursor.visible = false
        }

        const sticks = this.sticksNow()

        this.turnArmed = sticks.armed

        if (sticks.turn !== 0) this.turnAboutHead(sticks.turn)

        this.playerState.keyStates = sticks.keyStates

        this.playerState.stick = sticks.walk

        this.playerState.rampTime = STICK.RAMP

        // A full push walks STICK.WALK metres a second, whatever the space's units and speed.
        this.world.update(deltaTime, elapsedTime, walkFactor(this.world.speed, this.cameraWrapper.scale.x, LEGACY_PACE))

        this.showStep(deltaTime)

        this.placeBody()

        this.diagnostics?.frame(deltaTime)
    }


    /**
     * What the controllers ask for this frame: where the sticks walk and
     * turn (vrComfort.js), and A jumps.
     */
    sticksNow() {

        const sticks = []

        const keyStates = {}

        for (const controller of [this.controller1, this.controller2]) {

            const gamepad = controller?.userData?.gamepad

            // A tracked hand has no stick.
            if (!gamepad || controller.userData.hand) continue

            gamepad.update()

            sticks.push({ hand: gamepad.hand, x: gamepad.pan.x, z: gamepad.pan.z })

            if (gamepad.buttons[this.BUTTONS.A]?.pressed) keyStates["Space"] = true
        }

        return { ...readSticks(sticks, this.turnArmed), keyStates }
    }

    /**
     * Turns the visitor `angle` radians to the left about their head, which
     * stays where it is: turned about the rig's middle instead, a head a
     * step away from it swung through an arc.
     *
     * @param { number } angle
     */
    turnAboutHead(angle) {

        const wrapper = this.cameraWrapper

        const before = this.camera.getWorldPosition(this.tmpVec3)

        const x = before.x

        const z = before.z

        wrapper.rotation.y += angle

        const after = this.camera.getWorldPosition(this.tmpVec3)

        wrapper.position.x += x - after.x

        wrapper.position.z += z - after.z

        wrapper.updateMatrixWorld(true)

        // The body turns with the visitor.
        if (this.bodyYaw != null) this.bodyYaw += angle
    }

    /**
     * Takes away the eased offset `showStep` showed, so this frame moves
     * from the body's own height; if anything else moved the rig since
     * (a portal, a spawn), there is nothing to ease.
     */
    unshowStep() {

        const position = this.cameraWrapper.position

        if (this.shownY !== null && position.y === this.shownY) position.y -= this.stepOffset

        else this.stepOffset = 0

        this.shownY = null

        this.bodyY = position.y
    }

    /**
     * Shows the eyes easing over a step the body took this frame
     * (vrComfort.js: easeStep).
     *
     * @param { number } deltaTime
     */
    showStep(deltaTime) {

        const position = this.cameraWrapper.position

        this.stepOffset = easeStep(this.stepOffset, position.y - this.bodyY, deltaTime, this.cameraWrapper.scale.y)

        position.y += this.stepOffset

        this.shownY = position.y
    }

    playFeedback() {
        this.gamepad1?.pulse?.()
    }


    addEvents() {

        this.initVRControllers()

        Emitter.on(Events.PRE_UPDATE, this.update)

        this.currentSpace?.floors.forEach(floor => {

            floor.on(Events.FLOOR_INTERSECTED, this.onRaycast)
        })

        this.connectControllers()

        this.fitToSpace()
    }

    removeEvents() {

        Emitter.off(Events.PRE_UPDATE, this.update)

        this.currentSpace?.floors.forEach(floor => {

            floor.off(Events.FLOOR_INTERSECTED, this.onRaycast)
        })

        this.disconnectControllers()

        this.releaseBody()

        this.unshowStep()

        this.playerState.stick = null

        this.playerState.rampTime = undefined

        this.cameraWrapper.scale.setScalar(1)
    }

    connectControllers() {

        if(this.controller1 == null) return

        this.controller1.addEventListener("selectstart", this.onSelectStart)

        this.controller1.addEventListener("selectend", this.onSelectEnd)

        this.controller2.addEventListener("selectstart", this.onSelectStart)

        this.controller2.addEventListener("selectend", this.onSelectEnd)

        if(this.menu == null) {

            this.menu = new VRMenu()

            this.cameraWrapper.add(this.menu.group)
        }

        const session = Renderer.xr?.getSession?.()

        if (session && this.diagnostics == null) {

            this.diagnostics = new VRDiagnostics({

                session,

                log: (name, properties) => { amplitude_logAnalyticsEvent(name, properties) },

                drawing: describeDrawing(Renderer),

                onVolume: this.onVolume,
            })
        }


        this.cameraWrapper.add(this.controller1)

        this.cameraWrapper.add(this.controller2)

        this.cameraWrapper.add(this.controllerGrip1)

        this.cameraWrapper.add(this.controllerGrip2);
    }

    disconnectControllers() {

        if(this.controller1 == null) return

        this.controller1.removeEventListener("selectstart", this.onSelectStart)

        this.controller1.removeEventListener("selectend", this.onSelectEnd)

        this.controller2.removeEventListener("selectstart", this.onSelectStart)

        this.controller2.removeEventListener("selectend", this.onSelectEnd)

        this.diagnostics?.end()

        this.diagnostics = null

        this.volumeHeld = false

        this.menu?.dispose()

        this.menu = null

        this.menuState = VR_MENU_START


        this.camera.parent.remove(this.controller1)

        this.camera.parent.remove(this.controller2)

        this.camera.parent.remove(this.controllerGrip1)

        this.camera.parent.remove(this.controllerGrip2);
    }

    dispose() {

        this.removeEvents()

        this.camera.parent.remove(this.camera)

        if(this.mouseCursor) {

            this.mouseCursor.dispose()

            this.currentSpace.scene.remove(this.mouseCursor)
        }
    }
}
