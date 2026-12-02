import { artworkCredit } from "@components/_3DExhibit-v2/three/factory/border/galleryFrame";
import { ArtworkSummary } from "../../ArtworkSummary";
import { useArtworkInfo } from "../ArtworkContext";

export function ArtworkDescription() {
    const { asset } = useArtworkInfo();
    // A curator's title and description win over the file's own.
    const credit = artworkCredit(asset);
    return (
        <ArtworkSummary
            asset={
                credit
                    ? {
                          ...asset,
                          name: credit.title || asset?.name,
                          description: credit.description || asset?.description,
                      }
                    : asset
            }
        />
    );
}
