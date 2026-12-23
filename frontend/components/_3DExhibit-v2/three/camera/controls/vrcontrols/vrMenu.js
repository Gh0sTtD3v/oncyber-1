// @ts-check

import {
    CanvasTexture,
    Group,
    Mesh,
    MeshBasicMaterial,
    PlaneGeometry,
    Raycaster,
    SRGBColorSpace,
    Vector3,
} from 'three'

import { actionTokens } from '@styles/tokens/action'

import { baseTokens } from '@styles/tokens/base'

import { lobbyTokens } from '@styles/tokens/lobby'

import { VR_MENU } from './vrMenuMachine'

/**
 * The VR menu's button and panel, in the player's frame (a child of the VR
 * camera's wrapper, so they travel with the visitor). Which one shows, and
 * when, is vrMenuMachine.js; this draws them, places them where the visitor
 * is looking, and says what a ray points at.
 */

const color = baseTokens.color

const FAMILY = actionTokens.type.family

/** Metres. The button sits below the head, the panel in front of it. */
const ICON_SIZE = 0.14

const PANEL_WIDTH = 0.56

const PANEL_HEIGHT = 0.34

const ICON_PX = 256

const PANEL_PX = { width: 1120, height: 680 }

/** The panel's buttons, in canvas pixels. */
const BUTTONS = [
    { target: 'exit', label: 'Exit VR', x: 64, y: 236, width: 992, height: 150, solid: true },
    { target: 'close', label: 'Close', x: 64, y: 426, width: 992, height: 150, solid: false },
]

/** Redraws per second of dwell progress: enough for a smooth bar. */
const DWELL_STEPS = 30

const _origin = new Vector3()

const _direction = new Vector3()

const _head = new Vector3()

const _forward = new Vector3()

/**
 * @param { CanvasRenderingContext2D } ctx
 * @param { number } x
 * @param { number } y
 * @param { number } width
 * @param { number } height
 * @param { number } radius
 */
function roundRect(ctx, x, y, width, height, radius) {
    ctx.beginPath()
    ctx.moveTo(x + radius, y)
    ctx.arcTo(x + width, y, x + width, y + height, radius)
    ctx.arcTo(x + width, y + height, x, y + height, radius)
    ctx.arcTo(x, y + height, x, y, radius)
    ctx.arcTo(x, y, x + width, y, radius)
    ctx.closePath()
}

/** @param { number } width @param { number } height */
function makeCanvas(width, height) {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const texture = new CanvasTexture(canvas)
    texture.colorSpace = SRGBColorSpace
    return { canvas, ctx: /** @type { CanvasRenderingContext2D } */ (canvas.getContext('2d')), texture }
}

/**
 * @param { number } width
 * @param { number } height
 * @param { CanvasTexture } map
 */
function makePlane(width, height, map) {
    const material = new MeshBasicMaterial({ map, transparent: true, depthTest: false, depthWrite: false })
    const mesh = new Mesh(new PlaneGeometry(width, height), material)
    // Over the world, whatever is in front of it.
    mesh.renderOrder = 10000
    mesh.frustumCulled = false
    mesh.visible = false
    return mesh
}

export class VRMenu {

    constructor() {

        this.group = new Group()

        this.group.name = 'vr-menu'

        this.icon = makeCanvas(ICON_PX, ICON_PX)

        this.panel = makeCanvas(PANEL_PX.width, PANEL_PX.height)

        this.iconMesh = makePlane(ICON_SIZE, ICON_SIZE, this.icon.texture)

        this.panelMesh = makePlane(PANEL_WIDTH, PANEL_HEIGHT, this.panel.texture)

        this.group.add(this.iconMesh, this.panelMesh)

        this.raycaster = new Raycaster()

        /** What was last drawn, so a frame redraws only on a change. */
        this.drawn = ''

        this.phase = 'hidden'
    }

    /**
     * What the ray of `pointer` (its -Z axis) points at.
     *
     * @param { any } pointer - an Object3D: a controller, or the head
     * @returns { import('./vrMenuMachine').VRMenuTarget }
     */
    hit(pointer) {

        if (!pointer || this.phase === 'hidden' || this.phase === 'exit') return null

        pointer.updateWorldMatrix(true, false)

        _origin.setFromMatrixPosition(pointer.matrixWorld)

        _direction.set(0, 0, -1).transformDirection(pointer.matrixWorld)

        this.raycaster.set(_origin, _direction)

        if (this.phase === 'icon') {

            return this.raycaster.intersectObject(this.iconMesh, false).length > 0 ? 'icon' : null
        }

        const [hit] = this.raycaster.intersectObject(this.panelMesh, false)

        if (!hit?.uv) return null

        const x = hit.uv.x * PANEL_PX.width

        const y = (1 - hit.uv.y) * PANEL_PX.height

        const button = BUTTONS.find((it) =>
            x >= it.x && x <= it.x + it.width && y >= it.y && y <= it.y + it.height
        )

        return /** @type { any } */ (button?.target ?? null)
    }

    /**
     * Shows the menu as `state` says, placed where `head` looks when it
     * appears.
     *
     * @param { import('./vrMenuMachine').VRMenuState } state
     * @param { any } head - the VR camera, a child of the same wrapper
     */
    update(state, head) {

        if (state.phase !== this.phase) {

            this.phase = state.phase

            this.iconMesh.visible = state.phase === 'icon'

            this.panelMesh.visible = state.phase === 'open'

            if (state.phase === 'icon') this.place(this.iconMesh, head, 0.45, -0.85)

            if (state.phase === 'open') this.place(this.panelMesh, head, 1.0, -0.05)
        }

        const progress = Math.min(1, state.dwell / VR_MENU.DWELL)

        const key = `${state.phase}:${state.hover}:${Math.round(progress * DWELL_STEPS)}`

        if (key === this.drawn) return

        this.drawn = key

        if (state.phase === 'icon') this.drawIcon(state.hover === 'icon', progress)

        if (state.phase === 'open') this.drawPanel(state.hover, progress)
    }

    /**
     * Puts `mesh` ahead of the head (along where it faces, level) and
     * `down` metres below it, turned to face it.
     *
     * @param { Mesh } mesh
     * @param { any } head
     * @param { number } ahead
     * @param { number } down
     */
    place(mesh, head, ahead, down) {

        _forward.set(0, 0, -1).applyQuaternion(head.quaternion)

        // Looking straight down, the top of the head points ahead.
        if (Math.hypot(_forward.x, _forward.z) < 0.2) {

            _forward.set(0, 1, 0).applyQuaternion(head.quaternion)
        }

        _forward.y = 0

        _forward.normalize()

        mesh.position.copy(head.position).addScaledVector(_forward, ahead)

        mesh.position.y += down

        this.group.updateWorldMatrix(true, false)

        head.getWorldPosition(_head)

        mesh.lookAt(_head)

        mesh.updateMatrixWorld(true)
    }

    /** @param { boolean } hovered @param { number } progress */
    drawIcon(hovered, progress) {

        const { ctx, texture } = this.icon

        const c = ICON_PX / 2

        ctx.clearRect(0, 0, ICON_PX, ICON_PX)

        ctx.beginPath()
        ctx.arc(c, c, 112, 0, Math.PI * 2)
        ctx.fillStyle = lobbyTokens.vr.chip
        ctx.fill()
        ctx.lineWidth = hovered ? 8 : 4
        ctx.strokeStyle = hovered ? color.white : color.line.selected
        ctx.stroke()

        // Three bars: the menu.
        ctx.strokeStyle = color.ink
        ctx.lineWidth = 12
        ctx.lineCap = 'round'
        for (const y of [c - 30, c, c + 30]) {
            ctx.beginPath()
            ctx.moveTo(c - 44, y)
            ctx.lineTo(c + 44, y)
            ctx.stroke()
        }

        if (progress > 0) {
            ctx.beginPath()
            ctx.arc(c, c, 122, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2)
            ctx.strokeStyle = color.accent
            ctx.lineWidth = 12
            ctx.stroke()
        }

        texture.needsUpdate = true
    }

    /** @param { import('./vrMenuMachine').VRMenuTarget } hover @param { number } progress */
    drawPanel(hover, progress) {

        const { ctx, texture } = this.panel

        const { width, height } = PANEL_PX

        ctx.clearRect(0, 0, width, height)

        roundRect(ctx, 4, 4, width - 8, height - 8, 48)
        ctx.fillStyle = lobbyTokens.vr.panel
        ctx.fill()
        ctx.lineWidth = 3
        ctx.strokeStyle = color.line.strong
        ctx.stroke()

        ctx.textBaseline = 'alphabetic'
        ctx.textAlign = 'left'
        ctx.fillStyle = color.ink
        ctx.font = `500 60px ${FAMILY}`
        ctx.fillText('Menu', 64, 118)
        ctx.fillStyle = color.muted
        ctx.font = `400 34px ${FAMILY}`
        ctx.fillText('Point and click, or keep looking at a button', 64, 178)

        for (const button of BUTTONS) {

            const hovered = hover === button.target

            roundRect(ctx, button.x, button.y, button.width, button.height, 24)

            if (button.solid) {
                ctx.fillStyle = hovered ? actionTokens.white.hover : actionTokens.white.fill
                ctx.fill()
            }
            else {
                ctx.fillStyle = hovered ? actionTokens.outline.hoverFill : lobbyTokens.vr.clear
                ctx.fill()
                ctx.lineWidth = 3
                ctx.strokeStyle = hovered ? actionTokens.outline.hoverBorder : actionTokens.outline.border
                ctx.stroke()
            }

            if (hovered) {
                // The focus ring, and how far a look has got to choosing it.
                roundRect(ctx, button.x - 10, button.y - 10, button.width + 20, button.height + 20, 32)
                ctx.lineWidth = 5
                ctx.strokeStyle = actionTokens.state.focusRing
                ctx.stroke()

                if (progress > 0) {
                    ctx.save()
                    roundRect(ctx, button.x, button.y, button.width, button.height, 24)
                    ctx.clip()
                    ctx.fillStyle = color.accent
                    ctx.fillRect(button.x, button.y + button.height - 12, button.width * progress, 12)
                    ctx.restore()
                }
            }

            ctx.fillStyle = button.solid ? actionTokens.white.ink : actionTokens.outline.ink
            ctx.font = `500 52px ${FAMILY}`
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            ctx.fillText(button.label, button.x + button.width / 2, button.y + button.height / 2 + 2)
            ctx.textAlign = 'left'
            ctx.textBaseline = 'alphabetic'
        }

        texture.needsUpdate = true
    }

    dispose() {

        this.group.removeFromParent()

        for (const mesh of [this.iconMesh, this.panelMesh]) {

            const material = /** @type { MeshBasicMaterial } */ (mesh.material)

            mesh.geometry.dispose()

            material.dispose()
        }

        this.icon.texture.dispose()

        this.panel.texture.dispose()
    }
}
