import { HAIR_FILE_CUTS } from "./hairFiles";
import { HAIR_CUTS } from "./hairCuts";
import type { FigureStyle } from "./style";

/** The cut grown where a style has none of its own: the base model's. */
const PLAIN_CUT = "layered";

/**
 * A style with the hair an avatar's address names (see `figureAvatarOf`
 * in catalogue.ts), grown on its own head: a cut of `HAIR_CUTS` by its
 * id, or the cut one of the hair files stands for (`HAIR_FILE_CUTS`: the
 * default file is the style's own cut). Null for no hair. A style that
 * says nothing of its hair's colour takes its brows'.
 */
export function styleWearing(
    style: FigureStyle,
    hair: string | null
): FigureStyle {
    if (!hair) return { ...style, shape: { ...style.shape, hair: undefined } };
    const stands = HAIR_FILE_CUTS[hair];
    const cut =
        stands ??
        (stands === undefined && HAIR_CUTS[hair] ? hair : undefined) ??
        style.shape.hair ??
        PLAIN_CUT;
    return {
        ...style,
        hair: style.hair ?? { colour: style.brows.colour },
        shape: { ...style.shape, hair: cut },
    };
}
