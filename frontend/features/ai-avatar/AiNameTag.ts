/**
 * An AI avatar's name tag, behaving as a player's does
 * (factory/player/instance.js): it sits just over the head, easing to its
 * height; it hides when the avatar does; and when the avatar speaks, a chat
 * bubble rises into its place while the tag lifts and fades, and after five
 * seconds the tag comes back as the bubble rises away. The tag itself is
 * drawn by the players' tag layer (extraNameTags).
 */
import gsap from "gsap";
import { Box3, Object3D, Vector3 } from "three";
import Emitter from "@components/_3DExhibit-v2/three/events/emitter";
import Events from "@components/_3DExhibit-v2/three/events/events";
import { ChatBubble } from "@components/_3DExhibit-v2/three/factory/player/chatbubble/index";
import {
    ANIM_DURATION,
    ANIM_EASE,
    DISPLACE,
} from "@components/_3DExhibit-v2/three/factory/player/constants";

/** The tag's centre above the top of the head, as players' (world units). */
export const TAG_ABOVE_HEAD = 0.2;
/** How long a bubble stays, as players' (ms). */
export const BUBBLE_MS = 5000;
/** A bubble holds at most this much of a reply (as a chat message). */
export const BUBBLE_CHARS = 200;

/** How far the top of its head is above its origin (world units). */
export function headAbove(artwork: any): number {
    try {
        const target = artwork.renderMesh ?? artwork.scene ?? artwork;
        artwork.updateWorldMatrix?.(true, true);
        const top = new Box3().setFromObject(target).max.y;
        const y = artwork.getWorldPosition(new Vector3()).y;
        const above = top - y;
        return Number.isFinite(above) ? above : 0;
    } catch {
        return 0;
    }
}

/** Shown only when it and every parent are, and it's in the scene. */
export function isShown(object: any): boolean {
    let o = object;
    while (o) {
        if (o.visible === false) return false;
        if (!o.parent) return o.isScene === true || o.type === "Scene";
        o = o.parent;
    }
    return false;
}

/** A reply cut to what a bubble holds. */
export function bubbleText(text: string) {
    const clean = String(text).replace(/\s+/g, " ").trim();
    return clean.length > BUBBLE_CHARS
        ? clean.slice(0, BUBBLE_CHARS - 1).trimEnd() + "…"
        : clean;
}

export class AiNameTag {
    readonly artwork: any;
    /** The tag's lift and opacity, eased while a bubble shows. */
    readonly wrapper = { lift: 0, opacity: 1 };
    private height: number | null = null;
    private readonly target: number;
    private bubble: any = null;
    private bubbleLift = { y: 0 };
    /** Which is showing, as a player's NAME_DISPLAY / BUBBLE_DISPLAY. */
    private state: "name" | "bubble" = "name";
    /** The bubble is drawn (still while it rises away). */
    private bubbleShown = false;
    private timeout: ReturnType<typeof setTimeout> | null = null;
    private tween: gsap.core.Timeline | null = null;
    private disposed = false;
    private readonly at = new Vector3();

    constructor(artwork: Object3D & Record<string, any>) {
        this.artwork = artwork;
        this.target = headAbove(artwork) + TAG_ABOVE_HEAD;
        Emitter.on(Events.UPDATE, this.update);
    }

    /** Where the tag's centre is now, or null while the avatar is hidden. */
    position() {
        if (!isShown(this.artwork)) return null;
        this.artwork.getWorldPosition(this.at);
        this.at.y += this.textHeight() + this.wrapper.lift;
        return this.at;
    }

    get opacity() {
        return this.wrapper.opacity;
    }

    /** Shows what it said in a bubble, as a player's chat message. */
    async say(text: string) {
        const message = bubbleText(text);
        if (!message || this.disposed) return;
        if (!this.bubble) {
            this.bubble = new ChatBubble();
            const sprite = await this.bubble.get();
            if (this.disposed) {
                this.bubble.dispose();
                return;
            }
            this.sceneOf()?.add(sprite);
        }
        if (this.state === "name") this.animateIn();
        await this.bubble.set({ text: message, date: "" });
        if (this.disposed) return;
        if (this.timeout) clearTimeout(this.timeout);
        this.timeout = setTimeout(() => this.animateOut(), BUBBLE_MS);
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        Emitter.off(Events.UPDATE, this.update);
        if (this.timeout) clearTimeout(this.timeout);
        this.tween?.kill();
        if (this.bubble?.instance) {
            this.bubble.instance.parent?.remove(this.bubble.instance);
            this.bubble.dispose();
        }
        this.bubble = null;
    }

    /** Eases toward its height, as a player's tag does each frame. */
    private textHeight() {
        this.height =
            this.height == null
                ? this.target
                : this.target * 0.1 + this.height * 0.9;
        return this.height;
    }

    private sceneOf() {
        let o = this.artwork;
        while (o?.parent) o = o.parent;
        return o;
    }

    /** Keeps the bubble over the head as the avatar walks. */
    private update = () => {
        const sprite = this.bubble?.instance;
        if (!sprite) return;
        sprite.visible = this.bubbleShown && isShown(this.artwork);
        if (!sprite.visible) return;
        this.artwork.getWorldPosition(this.at);
        this.at.y += (this.height ?? this.target) + this.bubbleLift.y;
        sprite.parent?.worldToLocal?.(this.at);
        sprite.position.copy(this.at);
    };

    private animateIn() {
        this.tween?.kill();
        this.state = "bubble";
        this.bubbleShown = true;
        this.bubbleLift.y = -DISPLACE;
        this.bubble.opacity = 0;
        const ease = { duration: ANIM_DURATION, ease: ANIM_EASE };
        this.tween = gsap.timeline();
        this.tween.add([
            gsap.to(this.wrapper, { lift: DISPLACE, opacity: 0, ...ease }),
            gsap.to(this.bubbleLift, { y: 0, ...ease }),
            gsap.to(this.bubble, { opacity: 1, ...ease }),
        ]);
    }

    private animateOut() {
        if (!this.bubble || this.disposed) return;
        this.tween?.kill();
        this.state = "name";
        this.wrapper.lift = -DISPLACE;
        const ease = { duration: ANIM_DURATION, ease: ANIM_EASE };
        this.tween = gsap.timeline();
        this.tween.add([
            gsap.to(this.bubbleLift, {
                y: DISPLACE,
                ...ease,
                onComplete: () => {
                    this.bubbleShown = false;
                },
            }),
            gsap.to(this.wrapper, { lift: 0, opacity: 1, ...ease }),
            gsap.to(this.bubble, { opacity: 0, ...ease }),
        ]);
    }
}
