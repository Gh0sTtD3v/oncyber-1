export type { BuildNow, HeadPlace } from "./build";
export {
    drawnAt,
    styleFigure,
    type FigureFace,
    type FigureHair,
    type FigureForm,
    type StyleFigureOptions,
    type StyledFigure,
} from "./createFigure";
export {
    CHARACTER_CELLS,
    characterOf,
    createFigureCast,
    type CastFigure,
    type CharacterHair,
    type FigureCast,
    type FigureCastOptions,
    type FigureCharacter,
    type HairLevelData,
} from "./cast";
export {
    DETAIL_PIXELS,
    createFigureCrowd,
    createFigurePoses,
    type CrowdFigure,
    type CrowdView,
    type FigureCrowd,
    type FigureCrowdOptions,
    type FigurePoses,
} from "./crowd";
export {
    levelFor,
    levelTolerance,
    pixelSize,
    type FigureLevels,
} from "./levels";
export {
    growHair,
    scalpOf,
    type HairCut,
    type Hairline,
    type LockGroup,
} from "./hair";
export { HAIR_CUTS, cutOf } from "./hairCuts";
export { FIGURE_URLS, loadFigure } from "./load";
export {
    shapeKeyOf,
    styleFile,
    takeCharacter,
    type MadeCharacter,
    type MadeHair,
    type StyledFile,
} from "./make";
export {
    createFigureMaker,
    type FigureMaker,
    type FigureMakerCounts,
    type FigureMakerOptions,
    type MakeOptions,
} from "./maker";
export { createFigureLooks, type FigureLooks } from "./looks";
export { blinkAt } from "./shading";
export { STANCES, standFigure, type Stance } from "./stances";
export {
    BODYSUIT,
    FIGURE_STYLES,
    PLAIN_STYLE,
    STAGEHAND_STYLE,
    type FaceFeature,
    type FaceNose,
    type FigureBuild,
    type FigureFrame,
    type FigureShape,
    type FigureStyle,
    type FigureSuit,
} from "./style";
export { fitSuit, limbsOf, type FigureLimbs, type FittedSuit } from "./suit";
export {
    FIGURE_BODIES,
    HEIGHT_SPREAD,
    SKIN_SPREAD,
    bodyOf,
    builtAs,
    complexionOf,
    figurePerson,
    madeFigure,
    madeSuit,
    madeTall,
    variedFigure,
    variedLook,
    type FigureBody,
} from "./vary";
export type { FigureInfo, FigureLandmarks, FigurePart } from "./format";
export {
    DEFAULT_HAIR,
    HAIR_FILES,
    HAIR_FILE_CUTS,
    hairUrl,
    type HairFile,
} from "./hairFiles";
export { styleWearing } from "./wornCut";
export { wearHair } from "./wearHair";
