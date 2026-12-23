import type { GetServerSidePropsContext } from "next";
import MyGamesPage from "@features/games/mine";
import { gamesPreviewEnabled } from "@features/games/gamesPreview";

/**
 * /games/mine: the games the signed-in account has published, drafts
 * included (features/games/mine). "mine" is not a game id
 * (publishedGames.ts, `publishIdProblem`). Hidden until games launch, like
 * every game page.
 */
export default function MyGames() {
    return <MyGamesPage />;
}

export const getServerSideProps = async (
    context: GetServerSidePropsContext
) => {
    if (!gamesPreviewEnabled()) return { notFound: true };
    const { AuthServerSidePropsLite } = await import(
        "@utils/authServerSideProps"
    );
    return AuthServerSidePropsLite(async () => ({}))(context);
};
