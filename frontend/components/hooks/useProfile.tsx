import { User } from "@uitypes/user";
import { useEffect, useState } from "react";
import { getUserByWalletId } from "../../utils/saveToDb";

export function mergeUserData(user: Partial<User>, newUser: Partial<User>) {
    //
    let result = { ...newUser };
    result.id ??= user.id;
    result.avatar ??= user.avatar;
    result.username ??= user.username;

    return result;
}

export function useProfile(user: {
    id: string;
    avatar?: string;
    username?: string;
}) {
    //
    const [profile, setProfile] = useState<Partial<User>>(user);

    useEffect(() => {
        (async () => {
            if (user?.id) {
                // we search getUserByWalletId when theres an @
                const d = await getUserByWalletId("@" + user.id);

                // A wallet with no Oncyber account comes back as a success
                // with no user: keep what we had (its address included).
                if (d.success && d.user) {
                    const newUser = mergeUserData(user, d.user);
                    setProfile(newUser);
                }
            }
        })();
    }, [user?.id]);

    return profile;
}
