import { useEffect, useMemo, useState } from "react";
import VRMS from "@components/_3DExhibit-v2/three/factory/player/vrms.json";
import {
    PROCEDURAL_AVATARS,
    figureAvatarUrl,
} from "@features/procedural-avatar/catalogue";
import {
    createRecordingCrowd,
    readRecordingCrowd,
    type CrowdAvatar,
    type RecordingCrowd,
    type RecordingCrowdOptions,
} from "./recordingCrowd";
import { readFiguresApart } from "./lobbyPreviewOptions";

/**
 * How many variations of a figure avatar a crowd wears. A variation is a
 * person of its character (a complexion, a body and a height of its own:
 * figure/vary.ts) and costs a row of the family's tables, so a crowd
 * wears two dozen of each and few in it are alike. Drawn apart, the old
 * way (`?figures=apart`), each is a model of its own to build, and a few
 * go a long way.
 */
export const CROWD_FIGURE_LOOKS = 24;
const CROWD_FIGURE_LOOKS_APART = 6;

/**
 * The avatars a staged crowd wears. `crowdAvatars` names catalogue or
 * procedural avatars; a figure avatar among them stands for a few of its
 * variations. Without it, the crowd wears the figures: the Stagehand and
 * the Usher.
 */
export function crowdWardrobe(options: RecordingCrowdOptions): CrowdAvatar[] {
    const ids = options.avatarIds.length
        ? options.avatarIds
        : ["figure", "usher"];
    const catalogue = Object.values(VRMS) as {
        id: string;
        url: string;
        image?: string;
    }[];
    const avatars: CrowdAvatar[] = [];
    for (const id of ids) {
        const procedural = PROCEDURAL_AVATARS.find((item) => item.id === id);
        if (procedural?.figure) {
            // The Stagehand as drawn is yours; others come as drawn too.
            const first = id === "figure" ? 1 : 0;
            const looks = readFiguresApart()
                ? CROWD_FIGURE_LOOKS_APART
                : CROWD_FIGURE_LOOKS;
            for (let look = first; look < first + looks; look++)
                avatars.push({
                    url: figureAvatarUrl(id, look),
                    image: procedural.image,
                });
            continue;
        }
        if (procedural) {
            avatars.push({ url: procedural.url, image: procedural.image });
            continue;
        }
        const builtin = catalogue.find((item) => item.id === id);
        if (builtin) avatars.push({ url: builtin.url, image: builtin.image });
    }
    return avatars;
}

/**
 * The staged crowd for `?crowd=N`, or null. Read after mount so the server
 * render and the first client render agree. Local only: nobody else sees
 * these people.
 */
export default function useRecordingCrowd(): {
    options: RecordingCrowdOptions;
    crowd: RecordingCrowd;
} | null {
    const [options, setOptions] = useState<RecordingCrowdOptions | null>(null);
    useEffect(() => setOptions(readRecordingCrowd()), []);
    return useMemo(
        () =>
            options
                ? {
                      options,
                      crowd: createRecordingCrowd(
                          options,
                          crowdWardrobe(options)
                      ),
                  }
                : null,
        [options]
    );
}
