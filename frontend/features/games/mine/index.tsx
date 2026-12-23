import { useContext, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Head from "next/head";
import styled from "styled-components";
import { UserContext } from "@components/context/UserContext";
import Header from "@features/landing-carousel/components/Header";
import BottomSearch from "@features/landing-carousel/components/BottomSearch";
import Icon from "@features/landing-carousel/components/Icon";
import { useGridSize } from "@features/landing-carousel/components/GridSizeSwitch";
import {
    Page,
    BrowseSurface,
    EmptyFooter,
    ViewControls,
} from "@features/landing-carousel/components/GridPage";
import EmptyState from "@ui/components/EmptyState";
import {
    LandingActivityProvider,
    useLandingBusy,
} from "@features/landing-carousel/activity";
import type { LandingCard } from "@features/landing-carousel/types";
import { filterMyGames, myGameCard, sortMyGames, type MyGame } from "./model";

const Versions = dynamic(() => import("./Versions"), { ssr: false });
const Scene = dynamic(
    () => import("@features/landing-carousel/components/Scene"),
    { ssr: false }
);
const ConnectModal = dynamic(() => import("@ui/components/ConnectWallet"), {
    ssr: false,
});
const nothing = () => {};
/** How a game is made and published: the docs page. */
const BUILD_HREF = "/docs/build-a-game";

/**
 * /games/mine: the games the signed-in account has published, drafts
 * included (docs/games/publishing.md). The same grid as "My destinations".
 */
export default function MyGamesPage() {
    const { user, token, authenticated, isAnonymous } = useContext(UserContext);
    const signedIn = !!(authenticated && user?.id && token && !isAnonymous);
    return (
        <LandingActivityProvider>
            <Head>
                <title>My games — Oncyber</title>
            </Head>
            {signedIn ? <MyGamesGrid key={user.id} /> : <SignedOut />}
        </LandingActivityProvider>
    );
}

function SignedOut() {
    const [signIn, setSignIn] = useState(false);
    return (
        <Page>
            <Header menu={<Title>My games</Title>} search={null} />
            <main>
                <EmptyState
                    size="page"
                    titleAs="h2"
                    icon="game"
                    title="Your games, in one place."
                    detail="Sign in to see the games you have published, drafts included."
                    action={{
                        label: "Sign in",
                        icon: <Icon name="arrow" size={12} />,
                        variant: "blue",
                        onClick: () => setSignIn(true),
                    }}
                />
            </main>
            {signIn && (
                <ConnectModal
                    open
                    toggle={() => setSignIn(false)}
                    noShowClose={false}
                    fullScreenMobile={false}
                    skipRedirectToAccount
                />
            )}
        </Page>
    );
}

type Loaded =
    | { state: "loading"; games: MyGame[] }
    | { state: "ready"; games: MyGame[] }
    | { state: "error"; games: MyGame[] };

/** The account's games, read once and again on `reload`. */
function useMyGames() {
    const [loaded, setLoaded] = useState<Loaded>({
        state: "loading",
        games: [],
    });
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        let current = true;
        setLoaded((before) => ({ state: "loading", games: before.games }));
        import("@api/gamePublish/_api")
            .then(({ default: api }) => api.mine({}))
            .then(
                (games) =>
                    current &&
                    setLoaded({
                        state: "ready",
                        games: Array.isArray(games) ? (games as MyGame[]) : [],
                    }),
                () =>
                    current &&
                    setLoaded((before) => ({
                        state: "error",
                        games: before.games,
                    }))
            );
        return () => {
            current = false;
        };
    }, [attempt]);
    return { ...loaded, reload: () => setAttempt((count) => count + 1) };
}

export function MyGamesGrid() {
    const { state, games, reload } = useMyGames();
    const [query, setQuery] = useState("");
    const [versions, setVersions] = useState(false);
    const { size, control: sizeControl } = useGridSize();
    const loading = state === "loading";
    const failed = state === "error";
    useLandingBusy(loading);
    const cards = useMemo(
        () => filterMyGames(sortMyGames(games), query).map(myGameCard),
        [games, query]
    );
    const retained = useRef<LandingCard[]>(cards);
    if (cards.length) retained.current = cards;
    const contentKey = `explore:games:${query}`;
    const build = () => window.location.assign(BUILD_HREF);
    const viewControls = (
        <ViewControls>
            {games.length > 0 && (
                <button onClick={() => setVersions(true)}>Versions</button>
            )}
            {sizeControl}
        </ViewControls>
    );
    if (versions && games.length)
        return (
            <Page>
                <Versions
                    games={games}
                    close={() => {
                        setVersions(false);
                        reload();
                    }}
                />
            </Page>
        );
    return (
        <Page>
            <a className="skip-link" href="#my-games">
                Skip to your games
            </a>
            <Header menu={<Title>My games</Title>} search={null} />
            <main id="my-games" aria-label="My games">
                <BrowseSurface>
                    {failed && cards.length > 0 && (
                        <Notice role="alert">
                            Couldn’t refresh your games.{" "}
                            <button onClick={reload}>Try again</button>
                        </Notice>
                    )}
                    <div className="results" aria-busy={loading}>
                        {retained.current.length > 0 && (
                            <Scene
                                cards={retained.current}
                                active={cards.length > 0}
                                interactionsBlocked={false}
                                creating={false}
                                onCreate={build}
                                createLabel="Build a game"
                                createTitle="How to build and publish a game"
                                featuredActionLabel="Play"
                                browseLabel="My games"
                                counterLabel="games"
                                onCardActivate={(card) => {
                                    // A game is a page of its own, not a
                                    // world the grid travels into.
                                    window.location.assign(card.href);
                                    return true;
                                }}
                                contentKey={contentKey}
                                columns={size.columns}
                                visibleRows={size.rows}
                                viewControls={viewControls}
                                resetKey={`${contentKey}:${size.columns}x${size.rows}`}
                                hasMore={false}
                                loadingMore={false}
                                error={false}
                                loadMore={nothing}
                            />
                        )}
                        {cards.length === 0 && (
                            <EmptyState
                                size="page"
                                titleAs="h2"
                                role={failed ? "alert" : "status"}
                                icon={query ? "search" : "game"}
                                title={
                                    loading
                                        ? "Loading your games…"
                                        : failed
                                        ? "Couldn’t load your games."
                                        : query
                                        ? "No matching games."
                                        : "No games yet."
                                }
                                detail={
                                    loading
                                        ? null
                                        : failed
                                        ? "Please try again."
                                        : query
                                        ? "Try another search."
                                        : "A game you publish with the oncyber command shows here as a draft: open by its link, on no list."
                                }
                                action={
                                    loading
                                        ? null
                                        : failed
                                        ? {
                                              label: "Try again",
                                              icon: (
                                                  <Icon
                                                      name="arrow"
                                                      size={12}
                                                  />
                                              ),
                                              onClick: reload,
                                          }
                                        : query
                                        ? {
                                              label: "Show all games",
                                              icon: (
                                                  <Icon
                                                      name="arrow"
                                                      size={12}
                                                  />
                                              ),
                                              onClick: () => setQuery(""),
                                          }
                                        : {
                                              label: "Build a game",
                                              icon: (
                                                  <Icon name="book" size={14} />
                                              ),
                                              variant: "white",
                                              onClick: build,
                                          }
                                }
                            />
                        )}
                    </div>
                    {!cards.length && <EmptyFooter>{viewControls}</EmptyFooter>}
                </BrowseSurface>
            </main>
            {games.length > 0 && (
                <BottomSearch
                    scope="games"
                    value={query}
                    onChange={setQuery}
                    onSearch={setQuery}
                />
            )}
        </Page>
    );
}

const Title = styled.h1`
    font: 400 14px/1.5 var(--oc-font);
    color: var(--oc-secondary);
    margin: 0;
    @media (max-width: 700px) {
        font-size: 12px;
        max-width: 95px;
    }
`;
const Notice = styled.div`
    position: absolute;
    top: -24px;
    left: 11.3%;
    font-size: 12px;
    color: var(--oc-secondary);
    button {
        padding: 0;
        margin-left: 8px;
        border: 0;
        background: none;
        color: var(--oc-accent);
        cursor: pointer;
    }
`;
