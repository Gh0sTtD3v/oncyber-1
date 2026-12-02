import React from "react";
import { useProfile } from "@components/hooks/useProfile";
import { LabelledImg } from "./LabelledImg";
import { User } from "@uitypes/user";
import { useCyberTranslation } from "@components/context/I18nContext";
import { shortName } from "@components/_3DExhibit-v2/ui/ControlPanel/ArtworkInfoBulle/shortName";

export interface ProfileProps {
    label?: string;
    user: Partial<User> & { id: string };
    url: string;
    /** A name to show instead of the account's (an artist credit). */
    name?: string;
    /** Link to `url` even when the account has its own page. */
    preferUrl?: boolean;
    className?: string;
    style?: React.CSSProperties;
}

export const Profile = React.forwardRef<HTMLDivElement, ProfileProps>(
    (
        { label, user, url, name, preferUrl, className = "", style = {} },
        ref
    ) => {
        //
        const profile = useProfile(user);

        const { t } = useCyberTranslation();

        const target =
            preferUrl && url ? url : profile?.id ? `/@${profile?.id}` : url;

        const img =
            profile?.avatar ||
            (profile as any)?.user?.profile_img_url ||
            (profile as any)?.profile_img_url ||
            "/images/opensea-black.png";

        const description =
            name ||
            user?.username ||
            profile?.username ||
            shortName(profile?.id || user?.id) ||
            `${t`LOADING`}…`;

        return (
            <LabelledImg
                ref={ref}
                className={className}
                style={style}
                label={label}
                img={img}
                url={target}
                description={description}
            />
        );
    }
);
