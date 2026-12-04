import {
    artworkCredit,
    artworkDescription,
    artworkTitle,
} from "@components/_3DExhibit-v2/three/factory/border/galleryFrame";
import { ArtworkSummary } from "../../ArtworkSummary";
import { useArtworkInfo } from "../ArtworkContext";

export function ArtworkDescription() {
    const { asset } = useArtworkInfo();
    // A curator's title and description win over the file's own; a file
    // name reads like the wall label ("ANZA 5"), and an upload's
    // "No description provided" placeholder isn't shown.
    const credit = artworkCredit(asset);
    return (
        <ArtworkSummary
            asset={{
                ...asset,
                name: artworkTitle(asset, credit) || asset?.name,
                description: artworkDescription(asset, credit),
            }}
        />
    );
}
