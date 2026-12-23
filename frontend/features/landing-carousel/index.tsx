import {
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import { UserContext } from "@components/context/UserContext";
import { useRouter } from "next/router";
import type { TemplateGridData } from "./components/TemplateCatalog";
import {
    parseTemplateCategory,
    TEMPLATE_CATEGORIES,
    templateSearchPatch,
    type TemplateCategory,
} from "./templateSearch";
import type { LandingCard } from "./types";
import { creationToggleStep, creationStep } from "./creationSteps";
import Header from "./components/Header";
import ImmersiveViewportStyle from "@features/content-host/ImmersiveViewportStyle";
import dynamic from "next/dynamic";
import Link from "next/link";
import styled from "styled-components";
import {
    nativePhoneControlsQuery,
    phoneHeaderLeft,
    phoneHeaderRight,
} from "@features/content-host/experienceChrome";
import { ActionButton, actionButton, outlineAction } from "@styles/brand";
import EmptyState from "@ui/components/EmptyState";
import ExperienceControlIcon from "@ui/components/ExperienceControlIcon";
import {
    Page,
    BrowseSurface,
    EmptyFooter,
    ViewControls,
} from "./components/GridPage";
import DiscoveryHeader from "./components/DiscoveryHeader";
import BottomSearch from "./components/BottomSearch";
import { BUILD_CARDS } from "./buildOptions";
import Icon from "./components/Icon";
import { GLASSES_ICON_URL } from "./glassesIcon";
import LoadingGrid from "./components/LoadingGrid";
import { CoverImage } from "./components/ExperienceCard";
import { LandingPageProps } from "./types";
import { searchWordSuggestions } from "./notFound";
import { setDefaultFeedCategory } from "./data";
import useDiscovery from "./hooks/useDiscovery";
import useWordMatches from "./hooks/useWordMatches";
import { useLobbyPopulation } from "@features/lobby/useLobbyPopulation";
import { pendingLobbyReturn } from "@utils/lobbyReturnTransition";
import useDestinationPreviews from "./hooks/useDestinationPreviews";
import useYourSpaces from "./hooks/useYourSpaces";
import {
    countSpaces,
    createSpaceCards,
    parseSpaceFilter,
    RESET_SPACES_ID,
    SHOW_ALL_SPACES_ID,
    SPACE_FILTERS,
    withSpaces,
} from "./yourSpaces";
import { CreateIcon } from "./components/CreateIcon";
import {
    LandingActivityProvider,
    useActivitySignal,
    useLandingBusy,
} from "./activity";
import { useCyberTranslation } from "@components/context/I18nContext";
import { MOBILE_GRID_QUERY } from "./coverPreloads";

const Lobby = dynamic(() => import("../lobby/Lobby"), { ssr: false });

const TemplateCatalog = dynamic(() => import("./components/TemplateCatalog"), {
    ssr: false,
});
const GRID = { columns: 2, rows: 2 };
/** The template kinds, as filters beside the templates. */
const TEMPLATE_FILTERS = TEMPLATE_CATEGORIES.map((category) =>
    category.value === "all" ? { ...category, label: "All" } : category
);
/**
 * Starting a new world comes first among your worlds, so it is never
 * past a long list of them.
 */
const NEW_WORLD_ID = "spaces-new-world";
const NEW_WORLD_CARD: LandingCard = {
    id: NEW_WORLD_ID,
    section: "spaces",
    title: "Create a new world",
    href: "/?create=gallery",
    description: "",
    creator: "",
    owner: "",
    room: "",
    visits: 0,
    chains: [],
    collections: [],
    tags: [],
    imageUrls: ["/landing-build/new-world.svg"],
    portrait: false,
    buildStatus: "From a template",
    actionLabel: "Create a new world from a template",
};
/** Phones show one card at a time instead of the 2×2 grid. */
const MOBILE_GRID = { columns: 1, rows: 1 };
const MOBILE_QUERY = MOBILE_GRID_QUERY;

function useMobileLayout() {
    const [mobile, setMobile] = useState(false);
    useEffect(() => {
        const query = window.matchMedia?.(MOBILE_QUERY);
        if (!query) return;
        const update = () => setMobile(query.matches);
        update();
        query.addEventListener?.("change", update);
        return () => query.removeEventListener?.("change", update);
    }, []);
    return mobile;
}

const Scene = dynamic(() => import("./components/Scene"), {
    ssr: false,
    loading: () => <LoadingGrid reserveFooter />,
});

export default function LandingCarouselPage(props: LandingPageProps) {
    // Before any discovery hook reads DEFAULT_FILTERS (landing + lobby panel).
    setDefaultFeedCategory(props.defaultCategory);
    return (
        <LandingActivityProvider>
            <LandingContent {...props} />
        </LandingActivityProvider>
    );
}

function LandingContent(props: LandingPageProps) {
    const discovery = useDiscovery(props);
    const { userData } = useContext(UserContext);
    const avatarIdentity = useRef(userData);
    avatarIdentity.current = userData;
    const avatarKey = JSON.stringify([
        userData?.settings?.vrm,
        (userData?.settings as any)?.avatar_size,
        userData?.avatarContractAddress,
        userData?.walletId,
        (userData as any)?.vrmUrl,
        (userData as any)?.VRM,
    ]);
    const warmedAvatar = useRef<string>(null);
    const warmLobbyAvatar = useCallback(() => {
        if (document.hidden || warmedAvatar.current === avatarKey) return;
        warmedAvatar.current = avatarKey;
        const identity = avatarIdentity.current;
        // Import only avatar assets/animation code. A lobby world, controls,
        // multiplayer and microphone are never started from the landing.
        void import("../lobby/LobbyRenderer")
            .then(({ preloadLobbyRendererAvatar }) =>
                preloadLobbyRendererAvatar(identity)
            )
            .catch(() => {
                // An opportunistic failure must not prevent a later retry.
                if (warmedAvatar.current === avatarKey)
                    warmedAvatar.current = null;
            });
    }, [avatarKey]);
    const {
        filters,
        update,
        cards: discoveryCards,
        loading,
        error,
        hasMore,
        loadingMore,
        loadMoreError,
        loadMore,
    } = discovery;
    const { t } = useCyberTranslation();
    const grid = useMobileLayout() ? MOBILE_GRID : GRID;
    const router = useRouter();
    // A profile link to nobody carries ?lobby=1 too (see next.config.js);
    // its page is the not-found search, not the lobby.
    const inLobby = router.query.lobby === "1" && !props.notFound;
    const [browseVisible, setBrowseVisible] = useState(!inLobby);
    const [lobbyReady, setLobbyReady] = useState(false);
    const [lobbyClosing, setLobbyClosing] = useState(false);
    const mainRef = useRef<HTMLElement>(null);
    useEffect(() => {
        mainRef.current?.toggleAttribute("inert", inLobby);
        if (!inLobby) {
            setBrowseVisible(true);
            setLobbyReady(false);
            setLobbyClosing(false);
            return;
        }
        const timeout = setTimeout(() => setBrowseVisible(false), 700);
        return () => clearTimeout(timeout);
    }, [inLobby]);
    const setLobby = useCallback(
        (open: boolean) => {
            // A not-found page is the landing in search mode at the missing
            // link's address: the lobby opens from the home page instead.
            if (open && props.notFound) {
                void router.push("/?lobby=1");
                return;
            }
            const query = { ...router.query };
            if (open) {
                query.lobby = "1";
                delete query.create;
            } else delete query.lobby;
            void router.push({ pathname: router.pathname, query }, undefined, {
                shallow: true,
                scroll: false,
            });
        },
        [router, props.notFound]
    );
    // A profile link (/@name) opens the lobby with their sidebar on the left.
    const visitedProfile =
        typeof router.query.profile === "string" ? props.profile : undefined;
    const closeProfile = useCallback(() => {
        const { profile, profileLink, ...query } = router.query;
        void router.replace({ pathname: router.pathname, query }, undefined, {
            shallow: true,
            scroll: false,
        });
    }, [router]);
    const leaveLobby = useCallback(() => {
        setBrowseVisible(true);
        setLobbyClosing(true);
    }, []);
    useEffect(() => {
        if (!lobbyClosing) return;
        const timeout = setTimeout(
            () => setLobby(false),
            window.matchMedia("(prefers-reduced-motion: reduce)").matches
                ? 0
                : 650
        );
        return () => clearTimeout(timeout);
    }, [lobbyClosing, setLobby]);
    const step = creationStep(router.pathname, router.query.create);
    const templateContext = step === "gallery";
    const templateQuery =
        typeof router.query.templateSearch === "string"
            ? router.query.templateSearch
            : "";
    const templateCategory = parseTemplateCategory(
        router.query.templateCategory
    );
    const updateTemplates = useCallback(
        (
            patch: {
                create?: string;
                templateSearch?: string;
                templateCategory?: TemplateCategory;
            },
            // Searches sent while typing replace one another in history.
            typed = false
        ) => {
            const query: typeof router.query = { ...router.query, ...patch };
            if (!query.templateSearch) delete query.templateSearch;
            if (query.templateCategory === "all") delete query.templateCategory;
            // Old availability links must not hide the rest of the catalog.
            delete query.availability;
            void router[typed ? "replace" : "push"](
                { pathname: router.pathname, query },
                undefined,
                { shallow: true, scroll: false }
            );
        },
        [router]
    );
    const creating = step !== "explore";
    // A link that found nothing opens searching for its words: the matches,
    // then the staff picks and popular worlds, each under its label. Any
    // change to the search or filters returns to the usual results.
    const notFound = props.notFound;
    const notFoundMode =
        !!notFound &&
        !creating &&
        filters.q === notFound.query &&
        !filters.owner &&
        !filters.chain &&
        !filters.collection;
    const searching = notFoundMode && !!notFound.query;
    const fullSearchPending =
        searching &&
        (loading ||
            (!discoveryCards.length &&
                (loadingMore || (hasMore && !error && !loadMoreError))));
    // Every word has to match, so "frahm genesis" can find nothing while
    // "frahm" finds the Frahm galleries: show those as close matches.
    const wordsWanted =
        searching && !fullSearchPending && !discoveryCards.length;
    const wordMatches = useWordMatches(filters, wordsWanted);
    const resultsPending =
        fullSearchPending || (wordsWanted && wordMatches === null);
    const notFoundCards = useMemo(() => {
        if (!notFoundMode || resultsPending) return null;
        const results = !searching
            ? []
            : discoveryCards.length
            ? discoveryCards
            : wordMatches ?? [];
        const shown = new Set(results.map((card) => card.id));
        return [
            ...results.map((card) => ({
                ...card,
                section: "results" as const,
            })),
            ...notFound.sections.filter((card) => !shown.has(card.id)),
        ];
    }, [
        notFoundMode,
        resultsPending,
        searching,
        discoveryCards,
        wordMatches,
        notFound,
    ]);
    const notFoundLabels = notFoundMode
        ? {
              results: t(
                  discoveryCards.length
                      ? "Results for \u201c{query}\u201d"
                      : "Close to \u201c{query}\u201d",
                  { query: notFound.query }
              ),
              ...(searching && !discoveryCards.length && !wordMatches?.length
                  ? { staff: t("No matches \u00b7 Staff picks") }
                  : {}),
          }
        : undefined;
    const cards = useDestinationPreviews(
        notFoundCards ?? (notFoundMode ? [] : discoveryCards),
        !creating
    );
    // Only the matches page; more would land after the sections.
    const pagedHasMore = notFoundMode ? false : hasMore;
    // The lobby's avatar and its animations are only fetched once a visitor
    // reaches for Jump In (pointer, focus or press): most visitors of the
    // grid never open the lobby, and the files competed with the covers.
    const emptyPageLoader = useRef(loadMore);
    emptyPageLoader.current = loadMore;
    useEffect(() => {
        // A filtered server page can contain no matches but still have a cursor.
        // Keep paging until we can display cards or reach the actual end.
        if (
            !creating &&
            !loading &&
            !loadingMore &&
            hasMore &&
            (!notFoundMode || searching) &&
            !error &&
            !loadMoreError &&
            !(notFoundMode ? discoveryCards.length : cards.length)
        )
            emptyPageLoader.current();
    }, [
        creating,
        loading,
        loadingMore,
        hasMore,
        error,
        loadMoreError,
        cards.length,
        notFoundMode,
        searching,
        discoveryCards.length,
    ]);
    const [templates, setTemplates] = useState<TemplateGridData>(null);
    const [loadTemplates, setLoadTemplates] = useState(step === "gallery");
    // Signed-in creators find their own spaces ahead of the templates. They
    // load with the templates, before the first Create click.
    const yourSpaces = useYourSpaces(loadTemplates);
    const spacesExpanded = router.query.spaces === "all";
    const spaceFilter = parseSpaceFilter(router.query.spacesFilter);
    const filterSpaces = useCallback(
        (filter: string) => {
            const query: typeof router.query = {
                ...router.query,
                create: "gallery",
            };
            if (parseSpaceFilter(filter) === "latest")
                delete query.spacesFilter;
            else query.spacesFilter = filter;
            // Each filter starts from its first spaces again.
            delete query.spaces;
            void router.push({ pathname: router.pathname, query }, undefined, {
                shallow: true,
                scroll: false,
            });
        },
        [router]
    );
    // Your worlds stay above the templates whatever kind of template is
    // picked: the kinds filter the templates alone.
    const showSpaces = step === "gallery";
    const [newWorldJump, setNewWorldJump] = useState(0);
    const goToNewWorld = useCallback(() => setNewWorldJump((n) => n + 1), []);
    // Picked beside the templates, a kind keeps the templates in view:
    // once the URL holds it, the grid goes back to them.
    const [templatesAfter, setTemplatesAfter] = useState<string>(null);
    const filterTemplates = useCallback(
        (category: string) => {
            const next = parseTemplateCategory(category);
            setTemplatesAfter(next);
            updateTemplates({ templateCategory: next, create: "gallery" });
        },
        [updateTemplates]
    );
    useEffect(() => {
        if (templatesAfter === null || templatesAfter !== templateCategory)
            return;
        setTemplatesAfter(null);
        goToNewWorld();
    }, [templatesAfter, templateCategory, goToNewWorld]);
    const spaceCards = useMemo(
        () =>
            showSpaces && yourSpaces.spaces
                ? createSpaceCards(
                      yourSpaces.spaces,
                      templateQuery,
                      spacesExpanded,
                      yourSpaces.currentId,
                      spaceFilter
                  ).map((card) =>
                      card.spaceId && card.spaceId === yourSpaces.openingId
                          ? { ...card, opening: true }
                          : card
                  )
                : [],
        [
            showSpaces,
            yourSpaces.spaces,
            yourSpaces.currentId,
            yourSpaces.openingId,
            templateQuery,
            spacesExpanded,
            spaceFilter,
        ]
    );
    const spaceCount = useMemo(
        () =>
            showSpaces && yourSpaces.spaces
                ? countSpaces(yourSpaces.spaces, templateQuery, spaceFilter)
                : 0,
        [showSpaces, yourSpaces.spaces, templateQuery, spaceFilter]
    );
    useLandingBusy(
        creating
            ? step === "gallery" &&
                  (!templates ||
                      templates.loading ||
                      !!templates.opening ||
                      yourSpaces.loading ||
                      !!yourSpaces.openingId)
            : loading || loadingMore
    );
    const routeActivity = useActivitySignal();
    useEffect(() => {
        const pending = new Set<string>();
        const start = (url: string) => {
            pending.add(url);
            routeActivity(true);
        };
        const finish = (url: string) => {
            pending.delete(url);
            routeActivity(pending.size > 0);
        };
        const fail = (_error: unknown, url: string) => finish(url);
        router.events.on("routeChangeStart", start);
        router.events.on("routeChangeComplete", finish);
        router.events.on("routeChangeError", fail);
        return () => {
            router.events.off("routeChangeStart", start);
            router.events.off("routeChangeComplete", finish);
            router.events.off("routeChangeError", fail);
            routeActivity(false);
        };
    }, [router.events, routeActivity]);
    // Templates (a large catalog, plus prices and the visitor's own spaces)
    // load once a visitor reaches for Create, not on every visit to the grid.
    const prepareCreate = useCallback(() => setLoadTemplates(true), []);
    useEffect(() => {
        if (step !== "explore") setLoadTemplates(true);
    }, [step]);
    const goToStep = useCallback(
        (next: string) => {
            const query = { ...router.query };
            if (next === "explore") delete query.create;
            else query.create = next;
            // "Show all" and a filter of your spaces last for one visit to
            // Create.
            delete query.spaces;
            delete query.spacesFilter;
            // Stay on the same page: only the cards change, including browser Back/Forward.
            if (
                router.pathname.startsWith("/studio/new-") &&
                next === "explore"
            )
                query.create = "explore";
            void router.push({ pathname: router.pathname, query }, undefined, {
                shallow: true,
                scroll: false,
            });
        },
        [router]
    );
    const toggleCreate = useCallback(() => {
        goToStep(creationToggleStep(step));
    }, [step, goToStep]);
    const activateCard = (card: LandingCard) => {
        if (card.id === NEW_WORLD_ID) {
            goToNewWorld();
            return true;
        }
        if (card.id === SHOW_ALL_SPACES_ID) {
            const query = { ...router.query, create: "gallery", spaces: "all" };
            void router.push({ pathname: router.pathname, query }, undefined, {
                shallow: true,
                scroll: false,
            });
            return true;
        }
        if (card.id === RESET_SPACES_ID) {
            // "Show all your spaces" clears the search too, or a search
            // that matches none of them would keep the list empty.
            const query: typeof router.query = {
                ...router.query,
                create: "gallery",
            };
            delete query.spacesFilter;
            delete query.spaces;
            delete query.templateSearch;
            void router.push({ pathname: router.pathname, query }, undefined, {
                shallow: true,
                scroll: false,
            });
            return true;
        }
        if (card.spaceId) {
            if (templates?.opening) return true;
            void yourSpaces.open(card.spaceId);
            return true;
        }
        if (card.id.startsWith("template-")) {
            if (yourSpaces.openingId) return true;
            templates?.open(card);
            return true;
        }
        return false;
    };
    const templateEmpty =
        step === "gallery" &&
        templates &&
        !templates.loading &&
        !yourSpaces.loading &&
        !templates.cards.length &&
        !spaceCards.length;
    useEffect(() => {
        if (!templateEmpty) return;
        const closeEmptyGallery = (event: KeyboardEvent) => {
            if (
                event.key !== "Escape" ||
                event.defaultPrevented ||
                (event.target as HTMLElement).closest(
                    'input, textarea, select, header, dialog, [role="dialog"]'
                )
            )
                return;
            toggleCreate();
        };
        document.addEventListener("keydown", closeEmptyGallery);
        return () => document.removeEventListener("keydown", closeEmptyGallery);
    }, [templateEmpty, toggleCreate]);
    // Both lists arrive before either is drawn, so the grid is drawn once
    // and nothing shifts when the slower one lands.
    const galleryReady =
        !!templates &&
        (!templates.loading || templates.cards.length > 0) &&
        !yourSpaces.loading;
    const templateCards = templates?.cards;
    const galleryCards = useMemo(
        () =>
            galleryReady
                ? withSpaces(
                      spaceCards.length
                          ? [NEW_WORLD_CARD, ...spaceCards]
                          : spaceCards,
                      templateCards || []
                  )
                : [],
        [galleryReady, spaceCards, templateCards]
    );
    // In the staff feed the popular worlds follow the picks under their own
    // label, so the picks are named too and the two labels form a switch.
    const worldCards = useMemo(
        () =>
            cards.some((card) => card.section === "popular") &&
            cards.some((card) => !card.section)
                ? cards.map((card) =>
                      card.section
                          ? card
                          : { ...card, section: "staff" as const }
                  )
                : cards,
        [cards]
    );
    const gridCards = step === "gallery" ? galleryCards : worldCards;
    // Create waits the way the worlds do: the same placeholder grid.
    const galleryLoading = step === "gallery" && !galleryReady;
    const showGrid =
        !templateEmpty && !galleryLoading && (creating || cards.length > 0);
    const retainedGridCards = useRef(gridCards);
    // Create's placeholder grid hides the scene with no cards in it, so the
    // worlds are not shown again, under Create's name, before the
    // templates arrive.
    if (showGrid || galleryLoading) retainedGridCards.current = gridCards;
    // Once drawn, the scene stays mounted (hidden) through Create's
    // loading, keeping each mode's place in the grid.
    const sceneMounted = useRef(false);
    if (retainedGridCards.current.length > 0) sceneMounted.current = true;

    const searchWorlds = (patch: Parameters<typeof update>[0]) => {
        update(patch);
    };
    const createControl = (
        <CreateControl
            id="open-create"
            onPointerEnter={prepareCreate}
            onPointerDown={prepareCreate}
            onFocus={prepareCreate}
            onClick={toggleCreate}
            aria-pressed={creating}
            title={t(
                creating ? "Back to exploring worlds" : "Create a gallery"
            )}
        >
            <span>
                {t("create")}
                <CreateIcon open={creating} />
            </span>
        </CreateControl>
    );
    // The way to the rest of the site, in the footer's left corner: the
    // info mark a space shows beside its title, then the word. As quiet as
    // "create" above it.
    const aboutLink = (
        <AboutLink href="/about">
            <ExperienceControlIcon name="info" size={14} />
            {t("about")}
        </AboutLink>
    );
    const lobbyPopulation = useLobbyPopulation(!creating && !inLobby);
    const viewControls = (
        <ViewControls>
            {!creating && (
                <span className="jump-group">
                    {/* Who is in the lobby sits beside the button, not in
                        it: the button stays the size of Sign in. */}
                    {lobbyPopulation != null && (
                        <span
                            className="lobby-count"
                            role="img"
                            aria-label={t(
                                lobbyPopulation === 1
                                    ? "{count} person in the lobby"
                                    : "{count} people in the lobby",
                                { count: lobbyPopulation }
                            )}
                        >
                            {lobbyPopulation}
                        </span>
                    )}
                    <button
                        className="jump-in"
                        onPointerEnter={warmLobbyAvatar}
                        onPointerDown={warmLobbyAvatar}
                        onFocus={warmLobbyAvatar}
                        onClick={() => {
                            warmLobbyAvatar();
                            setLobby(true);
                        }}
                    >
                        <EnterPortalIcon aria-hidden="true" />
                        <span className="jump-in-label">{t("Jump In")}</span>
                    </button>
                </span>
            )}
        </ViewControls>
    );

    return (
        <LobbyPage
            data-in-lobby={(inLobby && !lobbyClosing) || undefined}
            data-lobby-closing={lobbyClosing || undefined}
            data-lobby-ready={(lobbyReady && !lobbyClosing) || undefined}
        >
            {inLobby && <ImmersiveViewportStyle />}
            <a
                className="skip-link"
                href={inLobby ? "#lobby-controls" : "#worlds"}
            >
                {t(
                    inLobby
                        ? "Skip to lobby controls"
                        : creating
                        ? "Skip to gallery destinations"
                        : "Skip to worlds"
                )}
            </a>
            {/* The page's heading, for screen readers and search engines:
                the visible page is a logo over a canvas of cards. */}
            <h1 className="landing-title">
                {props.notFound?.query
                    ? `Could not find \u201c${props.notFound.query}\u201d`
                    : visitedProfile
                    ? `${
                          visitedProfile.username
                              ? `@${visitedProfile.username}`
                              : visitedProfile.id
                      } on oncyber`
                    : "oncyber: explore 3D spaces, galleries and worlds"}
            </h1>
            {loadTemplates && !inLobby && (
                <TemplateCatalog
                    onChange={setTemplates}
                    query={templateQuery}
                    category={templateCategory}
                    active={step === "gallery"}
                />
            )}
            <DiscoveryHeader
                immersive={inLobby}
                onHome={inLobby ? leaveLobby : undefined}
                key={templateContext ? "templates" : "worlds"}
                filters={filters}
                update={searchWorlds}
                createControl={createControl}
                templates={
                    templateContext
                        ? {
                              category: templateCategory,
                              spaces:
                                  showSpaces && yourSpaces.spaces?.length
                                      ? {
                                            filter: spaceFilter,
                                            update: filterSpaces,
                                        }
                                      : undefined,
                              update: filterTemplates,
                          }
                        : undefined
                }
            />
            <main
                ref={mainRef}
                aria-hidden={inLobby || undefined}
                id="worlds"
                aria-label={t(
                    creating ? "Create with Oncyber" : "Explore Oncyber worlds"
                )}
            >
                <BrowseSurface>
                    {/* Opening shows on the picked card itself. */}
                    {step === "gallery" &&
                        (yourSpaces.error || templates?.error) && (
                            <TemplateStatus role="alert">
                                {t(yourSpaces.error || templates.error)}
                            </TemplateStatus>
                        )}
                    <div className="results" aria-busy={!creating && loading}>
                        {sceneMounted.current && (
                            <Scene
                                active={showGrid && browseVisible}
                                interactionsBlocked={inLobby}
                                creating={creating}
                                onCreate={toggleCreate}
                                cards={retainedGridCards.current}
                                contentKey={
                                    step === "gallery"
                                        ? // What the visitor chose, not what
                                          // arrived: a refreshed catalog
                                          // updates cards in place instead of
                                          // fading the whole grid out and in.
                                          galleryReady
                                            ? `gallery:${templateCategory}:${templateQuery}:${spacesExpanded}:${spaceFilter}`
                                            : "gallery:loading"
                                        : `explore:${discovery.resultKey}`
                                }
                                onCardActivate={activateCard}
                                counterLabel={
                                    step === "gallery" ? "templates" : undefined
                                }
                                columns={grid.columns}
                                visibleRows={grid.rows}
                                footerStart={aboutLink}
                                viewControls={viewControls}
                                resetKey={discovery.resultKey}
                                hasMore={!creating && !loading && pagedHasMore}
                                loadingMore={!creating && loadingMore}
                                error={!creating && (error || loadMoreError)}
                                loadMore={loadMore}
                                sectionLabels={notFoundLabels}
                                // The landing opens on the worlds alone;
                                // its section names come in with the scroll.
                                sectionLabelsOnScroll={
                                    step !== "gallery" && !notFoundMode
                                }
                                sectionCounts={
                                    spaceCount ? { spaces: spaceCount } : null
                                }
                                oneSectionLabel={spaceCards.length > 0}
                                sectionJump={
                                    newWorldJump
                                        ? {
                                              section: "templates",
                                              n: newWorldJump,
                                          }
                                        : undefined
                                }
                                sectionFilters={
                                    step === "gallery" &&
                                    yourSpaces.spaces?.length
                                        ? [
                                              {
                                                  section: "spaces",
                                                  label: "Filter your worlds",
                                                  value: spaceFilter,
                                                  options: SPACE_FILTERS,
                                                  onChange: filterSpaces,
                                              },
                                              {
                                                  section: "templates",
                                                  label: "Filter templates",
                                                  value: templateCategory,
                                                  options: TEMPLATE_FILTERS,
                                                  onChange: filterTemplates,
                                              },
                                          ]
                                        : null
                                }
                            />
                        )}
                        {galleryLoading ||
                        (!creating &&
                            !cards.length &&
                            (loading ||
                                resultsPending ||
                                (pagedHasMore && !error && !loadMoreError))) ? (
                            <LoadingGrid grid={grid} />
                        ) : templateEmpty ? (
                            <EmptyState
                                size="page"
                                titleAs="h2"
                                icon="globe"
                                title={t(
                                    templateQuery
                                        ? "No matching rooms."
                                        : "No galleries found."
                                )}
                                detail={t(
                                    templateCategory !== "all"
                                        ? "Try another template category."
                                        : templateQuery
                                        ? "Try another name, artist, or style."
                                        : "The catalog updates automatically. Please try again in a moment."
                                )}
                                action={
                                    templateCategory !== "all"
                                        ? {
                                              label: t("Show all templates"),
                                              onClick: () =>
                                                  updateTemplates({
                                                      templateCategory: "all",
                                                  }),
                                          }
                                        : templateQuery
                                        ? {
                                              label: t("Clear template search"),
                                              onClick: () =>
                                                  updateTemplates(
                                                      templateSearchPatch("")
                                                  ),
                                          }
                                        : null
                                }
                            />
                        ) : !creating && !cards.length ? (
                            <EmptyState
                                size="page"
                                titleAs="h2"
                                role={error ? "alert" : "status"}
                                icon={error ? "globe" : "search"}
                                title={t(
                                    error
                                        ? "Couldn’t load worlds."
                                        : "No worlds found."
                                )}
                                detail={t(
                                    error
                                        ? "Please try again."
                                        : "Try another search or remove a filter."
                                )}
                                action={
                                    error
                                        ? {
                                              label: t("Try again"),
                                              icon: (
                                                  <Icon
                                                      name="arrow"
                                                      size={12}
                                                  />
                                              ),
                                              onClick: loadMoreError
                                                  ? loadMore
                                                  : discovery.retry,
                                          }
                                        : {
                                              label: t("Explore all"),
                                              icon: (
                                                  <Icon
                                                      name="arrow"
                                                      size={12}
                                                  />
                                              ),
                                              onClick: discovery.reset,
                                          }
                                }
                            >
                                {!error &&
                                    searchWordSuggestions(filters.q).map(
                                        (word) => (
                                            // Every word has to match: one
                                            // word at a time finds more.
                                            <ActionButton
                                                key={word}
                                                onClick={() =>
                                                    searchWorlds({ q: word })
                                                }
                                            >
                                                Search {"\u201c"}
                                                {word}
                                                {"\u201d"}
                                            </ActionButton>
                                        )
                                    )}
                                {!error && hasMore && (
                                    // A failed "load more" with nothing
                                    // shown yet: loading the next page is
                                    // the second way forward.
                                    <ActionButton
                                        onClick={loadMore}
                                        disabled={loadingMore}
                                    >
                                        {t(
                                            loadingMore
                                                ? "Loading…"
                                                : "Load more"
                                        )}
                                    </ActionButton>
                                )}
                            </EmptyState>
                        ) : null}
                    </div>
                    {(templateEmpty ||
                        galleryLoading ||
                        (!creating && !cards.length)) && (
                        <EmptyFooter className="landing-footer">
                            {aboutLink}
                            {viewControls}
                        </EmptyFooter>
                    )}
                    <noscript>
                        <FallbackLinks>
                            {/* The footer is drawn in the browser; this is
                                its about link for whoever reads the HTML. */}
                            <a href="/about">
                                <span>About Oncyber</span>
                            </a>
                            {/* An agent asked to publish here reads the
                                HTML: the way in for it. */}
                            <a href="/llms.txt">
                                <span>
                                    For AI agents: publish a 3D experience or
                                    change a space on Oncyber (llms.txt)
                                </span>
                            </a>
                            {[
                                ...props.initialFeed.cards,
                                ...(props.notFound?.sections ?? []),
                            ].map((card) => (
                                <a href={card.href} key={card.id}>
                                    <CoverImage card={card} />
                                    <span>{card.title}</span>
                                </a>
                            ))}
                        </FallbackLinks>
                    </noscript>
                </BrowseSurface>
            </main>
            {!inLobby && (
                <BottomSearch
                    scope={templateContext ? "templates" : "worlds"}
                    withSpaces={templateContext && yourSpaces.signedIn}
                    value={templateContext ? templateQuery : filters.q}
                    onChange={
                        templateContext ? undefined : (q) => searchWorlds({ q })
                    }
                    liveMs={templateContext ? 150 : undefined}
                    onSearch={(q, typed) =>
                        templateContext
                            ? updateTemplates(
                                  {
                                      ...templateSearchPatch(q),
                                      create: "gallery",
                                  },
                                  typed
                              )
                            : searchWorlds({ q })
                    }
                />
            )}
            {inLobby && (
                <Lobby
                    initialReturn={pendingLobbyReturn()}
                    cards={cards.length ? cards : props.initialFeed.cards}
                    onExit={leaveLobby}
                    onReady={() => setLobbyReady(true)}
                    profile={
                        visitedProfile && {
                            id: visitedProfile.id,
                            name: visitedProfile.username
                                ? `@${visitedProfile.username}`
                                : visitedProfile.id,
                            avatar: visitedProfile.avatar,
                        }
                    }
                    onProfileClose={closeProfile}
                />
            )}
        </LobbyPage>
    );
}

const EnterPortalIcon = styled.span`
    display: block;
    flex: 0 0 22.5px;
    width: 22.5px;
    height: 10px;
    margin: 0 1px 0 -2px;
    /* Anaglyph 3D glasses; the red lens is the Create accent token. */
    background: url("${GLASSES_ICON_URL}") center / contain no-repeat;
`;

const AboutLink = styled(Link)`
    /* Twice, to outrank the page's own rule for links. The same type,
       colour and height as "create". */
    && {
        display: inline-flex;
        align-items: center;
        justify-self: start;
        gap: 8px;
        min-height: 44px;
        padding: 10px 0;
        color: var(--oc-secondary);
        font-size: 14px;
        white-space: nowrap;
        transition: color var(--oc-fast);
    }
    /* The mark is quieter than the word, as it is beside a space's title. */
    .experience-control-icon {
        opacity: 0.6;
        transition: opacity var(--oc-fast);
    }
    &&:hover {
        color: var(--oc-ink);
    }
    &:hover .experience-control-icon,
    &:focus-visible .experience-control-icon {
        opacity: 1;
    }
    @media (max-width: 700px) {
        && {
            gap: 6px;
            font-size: 12px;
        }
    }
`;

const CreateControl = styled.button`
    display: inline-flex;
    align-items: center;
    gap: 12px;
    min-height: 44px;
    padding: 10px 0;
    border: 0;
    border-radius: var(--oc-radius-control);
    background: none;
    color: var(--oc-secondary);
    font-size: 14px;
    cursor: pointer;
    white-space: nowrap;
    transition: color var(--oc-fast);
    &:hover,
    &[aria-pressed="true"] {
        color: var(--oc-ink);
    }
    @media (max-width: 700px) {
        font-size: 12px;
        --create-icon-gap: 6px;
    }
`;

const TemplateStatus = styled.div`
    position: absolute;
    z-index: 2;
    top: -28px;
    left: 11.3%;
    right: 11.3%;
    color: var(--oc-secondary);
    font-size: 11px;
    @media (max-width: 700px) {
        left: 6%;
        right: 6%;
    }
`;
const FallbackLinks = styled.div`
    position: absolute;
    inset: 110px 20px 0;
    overflow: auto;
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 20px;
    background: #101010;
    a {
        position: relative;
        min-height: 180px;
    }
    img {
        width: 100%;
    }
    span {
        display: block;
        padding: 10px;
    }
`;

const LobbyPage = styled(Page)`
    .landing-footer > :first-child {
        justify-self: start;
    }

    &[data-in-lobby] {
        position: fixed;
        inset: 0;
        height: 100dvh;
        overscroll-behavior: none;
        /* Lobby controls must stay inside short and landscape viewports. */
        min-height: 0;
        /* Keep avatar-picker focus from scrolling the faded discovery content. */
        overflow: clip;
    }
    > main {
        transition: opacity 600ms cubic-bezier(0.2, 0.8, 0.2, 1),
            transform 800ms cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    &[data-in-lobby] > main {
        opacity: 0;
        transform: translateY(24px) scale(0.985);
        pointer-events: none;
    }
    &[data-in-lobby] > header {
        pointer-events: none;
    }
    &[data-in-lobby] > header .brand,
    &[data-in-lobby] > header .account-actions {
        pointer-events: auto;
    }
    > header {
        transition: margin 900ms cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    > header .brand,
    > header .account-actions {
        transition: filter 1000ms ease,
            transform 900ms cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    &[data-in-lobby] > header {
        margin: 0 24px;
    }
    &[data-in-lobby] > header .brand,
    &[data-in-lobby] > header .account-actions {
        transform: translateY(calc(48px - 15.3svh));
    }
    [data-lobby-surface] {
        transition: opacity 650ms ease;
    }
    &[data-lobby-closing] [data-lobby-surface] {
        opacity: 0;
        pointer-events: none;
    }
    &[data-lobby-closing] [data-lobby-surface] * {
        pointer-events: none;
    }
    /* The lobby shares the landing’s dark canvas; keep the white identity. */
    &[data-lobby-ready] > header .account-detail {
        color: #969aa3;
    }
    /* The shared outline action, exactly: the same height, padding,
       corners, type and edge as every other action button (Sign in above
       is its blue sibling). Nothing here resizes it. */
    .jump-in {
        ${actionButton}
        ${outlineAction}
        /* At rest it sits at the level of "create": the same secondary ink,
           and an edge of that colour. */
        color: var(--oc-secondary);
        border-color: color-mix(in srgb, var(--oc-secondary) 55%, transparent);
    }
    /* Under the pointer it is white. */
    .jump-in:hover:not(:disabled) {
        color: #fff;
        border-color: #fff;
    }
    .jump-group {
        display: inline-flex;
        align-items: center;
        gap: 12px;
    }
    /* On a phone the arrows sit close by: keep the count clear of them. */
    @media (max-width: 700px) {
        .jump-group {
            gap: 10px;
            margin-left: 12px;
        }
    }
    /* How many people are in the lobby: a count, so the quiet mono voice,
       beside the button it belongs to. */
    .lobby-count {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font: 400 11px/1 var(--oc-mono);
        color: var(--oc-secondary);
        font-variant-numeric: tabular-nums;
    }
    .lobby-count::before {
        content: "";
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: #4ade80;
    }
    @media (max-width: 700px) {
        &[data-in-lobby] > header {
            margin: 0 20px;
        }
        &[data-in-lobby] > header .brand,
        &[data-in-lobby] > header .account-actions {
            transform: translateY(
                calc(44px - var(--landing-header-height) / 2)
            );
        }
    }
    /* A phone: the same slim gutters as a space's top bar. */
    @media ${nativePhoneControlsQuery} {
        &[data-in-lobby] > header {
            margin: 0 ${phoneHeaderRight} 0 ${phoneHeaderLeft};
        }
    }
    @media (prefers-reduced-motion: reduce) {
        > main,
        > header .brand,
        .jump-in {
            transition: none;
            transform: none !important;
        }
    }
`;
