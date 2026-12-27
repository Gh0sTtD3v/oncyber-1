/**
 * Name tags over the AI avatars, looking and behaving as players' do
 * (AiNameTag): its bot's name and picture (from the bots dashboard), else
 * the avatar's own name and its picture from the avatar picker, and what it
 * says in a speech bubble. They follow the
 * avatar as it walks. Browser only; mounted by the in-space AI layer.
 */
import { useEffect, useRef } from "react";
import AIApi from "@api/ai/_api";
import Camera from "@components/_3DExhibit-v2/three/camera";
import { getAvatarPicture } from "@components/_3DExhibit-v2/three/factory/artwork/meshes/model/avatarAnimations";
import {
    removeExtraNameTag,
    setExtraNameTag,
} from "@features/name-tags/extraNameTags";
import { AiNameTag } from "./AiNameTag";
import { onAiSpeech } from "./aiSpeech";
import { type AiContact, setAiContacts } from "./aiDirectMessages";
import { aiAvatarName, isAiAvatar } from "./aiAvatarSettings";
import { worldArtworks } from "./worldArtworks";

const SCAN_MS = 500;
/** Bot names and pictures are fetched again this often (a dashboard edit). */
const FACES_MS = 60_000;

export interface AvatarFace {
    name: string;
    picture: string;
}

/** The tag's id for an avatar. */
export const tagId = (avatarId: string) => `ai-avatar:${avatarId}`;

export function useAiNameTags({
    world,
    names,
    exhibitId,
}: {
    world: { current: any };
    /** Bot names from the voices, by avatar id. */
    names: Record<string, string>;
    exhibitId: string | undefined;
}) {
    const namesRef = useRef(names);
    namesRef.current = names;

    useEffect(() => {
        let faces: Record<string, AvatarFace> = {};
        let gone = false;
        const loadFaces = async () => {
            if (!exhibitId) return;
            try {
                const res: any = await AIApi.avatarFaces({ exhibitId });
                if (!gone && res?.faces) faces = res.faces;
            } catch {
                // Tags keep the avatars' own names and pictures.
            }
        };
        void loadFaces();
        const facesTimer = setInterval(loadFaces, FACES_MS);
        const tags = new Map<string, AiNameTag>();
        const drop = (id: string) => {
            tags.get(id)?.dispose();
            tags.delete(id);
            removeExtraNameTag(tagId(id));
        };
        const scan = () => {
            const editing = !!(Camera as any).isEditing;
            const seen = new Set<string>();
            const contacts: AiContact[] = [];
            if (!editing) {
                for (const artwork of worldArtworks(world)) {
                    const id = artwork?.userData?.id;
                    if (
                        !id ||
                        !artwork.isAvatarModel ||
                        !isAiAvatar(artwork.userData)
                    )
                        continue;
                    seen.add(id);
                    let tag = tags.get(id);
                    if (tag && tag.artwork !== artwork) {
                        drop(id);
                        tag = undefined;
                    }
                    if (!tag) {
                        tag = new AiNameTag(artwork);
                        tags.set(id, tag);
                    }
                    const shown = tag;
                    const name =
                        namesRef.current[id] ||
                        faces[id]?.name ||
                        aiAvatarName(artwork.userData);
                    const photo =
                        faces[id]?.picture ||
                        getAvatarPicture(artwork.userData) ||
                        "";
                    contacts.push({ avatarId: id, name, picture: photo });
                    setExtraNameTag(tagId(id), {
                        name,
                        photo,
                        position: () => shown.position(),
                        opacity: () => shown.opacity,
                    });
                }
            }
            for (const id of Array.from(tags.keys())) {
                if (!seen.has(id)) drop(id);
            }
            // Who can be messaged: the chat and the people list.
            setAiContacts(
                contacts.sort((a, b) => a.name.localeCompare(b.name))
            );
        };
        scan();
        const timer = setInterval(scan, SCAN_MS);
        const off = onAiSpeech((id, text) => {
            void tags.get(id)?.say(text);
        });
        return () => {
            gone = true;
            clearInterval(facesTimer);
            clearInterval(timer);
            off();
            Array.from(tags.keys()).forEach(drop);
            setAiContacts([]);
        };
    }, [world, exhibitId]);
}
