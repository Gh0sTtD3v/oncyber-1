import { marketplaceProfileUrl } from "@utils/marketplaceProfile";
import {
    artworkCredit,
    creditSocialUrl,
} from "@components/_3DExhibit-v2/three/factory/border/galleryFrame";
import { useArtworkInfo } from "../../ArtworkContext";
import { formatUser } from "../../utils";
import { Profile } from "./Profile";
import { useCyberTranslation } from "@components/context/I18nContext";

export function Creator() {
    const { asset } = useArtworkInfo();
    const { t } = useCyberTranslation();

    // An artist named in Studio's Artwork details takes the card, linked to
    // their X or Instagram when given.
    const credit = artworkCredit(asset);
    const artist = credit?.artist;

    if (!asset.creator && !artist) return null;

    // The credited artist's own X or Instagram wins over the minter's page.
    const social =
        (artist &&
            (creditSocialUrl("x", credit.x) ||
                creditSocialUrl("instagram", credit.instagram))) ||
        undefined;

    const profileUrl = asset.creator
        ? marketplaceProfileUrl(asset.creator.address, asset.account_base_url)
        : undefined;

    return (
        <Profile
            key={asset.creator?.address ?? artist}
            label={t`ART_BY`}
            name={artist}
            url={social || profileUrl}
            preferUrl={!!social}
            user={formatUser(asset.creator)}
        />
    );
}
