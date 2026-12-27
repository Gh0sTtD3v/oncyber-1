/**
 * Name tags for things in a space that aren't players (AI avatars): each is
 * drawn by the players' tag layer, in the same look, from its name and a
 * position read every frame. Register with setExtraNameTag; remove when the
 * thing goes.
 */
export interface ExtraNameTag {
    name: string;
    /** The picture beside the name (the players' default when empty). */
    photo?: string;
    /** Where the tag's centre is (world space), or null to hide it. */
    position: () => { x: number; y: number; z: number } | null;
    /** How opaque it is now (1 when not given). */
    opacity?: () => number;
}

const tags = new Map<string, ExtraNameTag>();

export function setExtraNameTag(id: string, tag: ExtraNameTag) {
    tags.set(id, tag);
}

export function removeExtraNameTag(id: string) {
    tags.delete(id);
}

export function extraNameTags(): ReadonlyMap<string, ExtraNameTag> {
    return tags;
}
