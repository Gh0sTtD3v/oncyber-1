// @ts-check

/**
 * The world's own sound (audio and video artworks) goes through one bus
 * that follows the visitor's sound setting: M, or the sound button, turns it
 * off and on (features/sound). Voices of other visitors don't go through it:
 * they have their own controls.
 */

import audioListener from "./audioListener";

import { soundStore } from "@features/games/contract/gameAudio";

import { heardSound } from "@features/sound/soundHintStore";

/** @type { GainNode | null } */
let bus = null

/** The bus, made on first use, after the listener. */
export function worldSoundBus() {

    if (bus) return bus

    const context = audioListener.context

    const node = context.createGain()

    node.connect(audioListener.getInput())

    /** @param { { muted: boolean } } setting */
    const apply = (setting) => {

        const value = setting.muted ? 0 : 1

        node.gain.cancelScheduledValues(context.currentTime)

        // A stopped clock runs no ramps.
        if (context.state !== "running") node.gain.value = value

        else node.gain.setTargetAtTime(value, context.currentTime, 0.03)
    }

    apply(soundStore().get())

    soundStore().subscribe(apply)

    bus = node

    return node
}

/**
 * Send a node that was wired to the listener through the bus instead.
 * @param { AudioNode } node
 */
export function routeToWorldSound(node) {

    node.disconnect()

    node.connect(worldSoundBus())
}

export function worldSoundMuted() {

    return soundStore().get().muted
}

/**
 * Follow the setting: called with `muted` on every change. Returns its undo.
 * @param { (muted: boolean) => void } listener
 */
export function onWorldSound(listener) {

    return soundStore().subscribe((setting) => listener(setting.muted))
}

/** An artwork is heard now: the "Mute Sound [M]" label, once per place. */
export function heardWorldSound() {

    heardSound()
}
