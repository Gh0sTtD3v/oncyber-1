import { useContext, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import styled from "styled-components";
import { UserContext } from "@components/context/UserContext";
import { AuthServerSidePropsLite } from "@utils/authServerSideProps";
import ConnectWallet from "@ui/components/ConnectWallet";
import ExperienceControlIcon from "@ui/components/ExperienceControlIcon";
import Icon from "@features/landing-carousel/components/Icon";
import { experienceControl } from "@features/content-host/experienceChrome";
import { LOBBY_GUEST_PORTRAIT } from "@features/lobby/lobbyIdentity";
import CliService from "@api/cli/_api";
import { readCliAuthRequest } from "@features/cli-auth/request";
import {
    actionButton,
    brandFoundation,
    outlineAction,
    whiteAction,
} from "@styles/brand";
import { baseTokens as base } from "@styles/tokens";

/** What the oncyber command may do once connected, one row each. */
const ACCESS = [
    {
        title: "Your worlds",
        text: "Read and edit the worlds you can already edit here.",
    },
    {
        title: "Your games",
        text: "Check, publish and push live drafts under your account.",
    },
    {
        title: "Nothing more",
        text: "No wallet, no payments, no other account settings.",
    },
];

/**
 * The browser side of the terminal sign-in (`oncyber login`, and the world
 * tool's `login`; pages/api/_v2/cli/{authorize,exchange}.ts mint and trade
 * the code). The terminal opens this page with `?state=&callback=`, the
 * signed-in visitor authorizes, and the browser goes to the terminal's own
 * localhost callback with a single-use code. The terminal then sends the
 * browser back here with `?result=` so the end of the sign-in is said on
 * the site, in its own look.
 *
 * A terminal the browser cannot reach (a coding agent in the cloud) opens
 * it with `?challenge=` instead: the terminal picks the approval up by
 * itself, and the page keeps the code to carry over by hand behind "It
 * asks for a code" (features/cli-auth/request.ts).
 *
 * Drawn like /about: the quiet dark canvas, the centred identity, a mono
 * eyebrow over one large line, panels with soft corners and the shared
 * action buttons.
 */
export default function CliAuth() {
    const { token, authenticated, user, userData } = useContext(UserContext);
    const router = useRouter();
    const [authorizing, setAuthorizing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [code, setCode] = useState("");
    const [codeShown, setCodeShown] = useState(false);
    const [copied, setCopied] = useState(false);
    const [cancelled, setCancelled] = useState(false);

    const signedIn = Boolean(authenticated && user?.id && token);
    const request = readCliAuthRequest(router.query);
    const pasteFirst = request.kind === "code" && request.paste;
    const name =
        typeof userData?.username === "string" && userData.username.trim()
            ? userData.username
            : user?.id;
    const portrait =
        typeof userData?.avatar === "string" && userData.avatar
            ? userData.avatar
            : LOBBY_GUEST_PORTRAIT;

    async function handleAuthorize() {
        setError(null);
        setAuthorizing(true);
        try {
            if (request.kind === "code") {
                const answer = await CliService.authorize({
                    challenge: request.challenge,
                });
                setCode(answer.code);
                setAuthorizing(false);
                return;
            }
            if (request.kind !== "callback") return;
            const { code } = await CliService.authorize({});
            const target = new URL(request.callback);
            target.searchParams.set("code", code);
            target.searchParams.set("state", request.state);
            window.location.href = target.toString();
        } catch (err) {
            setError(err?.message ?? "The sign-in could not be authorized.");
            setAuthorizing(false);
        }
    }

    function cancel() {
        setCancelled(true);
        // Closes a tab the terminal opened; otherwise the page says so.
        window.close();
    }

    async function copyCode() {
        try {
            await navigator.clipboard.writeText(code);
            setCopied(true);
        } catch {
            // No clipboard here: the code is on the page to select.
        }
    }

    const who = signedIn ? (
        <Who>
            <img src={portrait} alt="" />
            <span>
                <strong>{name}</strong>
                <small>Signed in</small>
            </span>
        </Who>
    ) : null;

    let screen: ReactNode;
    if (request.kind === "result" && request.ok) {
        screen = (
            <Screen
                tone="done"
                eyebrow="oncyber login"
                title="Your terminal is signed in."
                lead="Go back to your terminal; it has what it needs. You can close this tab."
            >
                {who}
                <Actions>
                    <Link href="/" className="action">
                        Back to Oncyber
                    </Link>
                </Actions>
            </Screen>
        );
    } else if (request.kind === "result") {
        screen = (
            <Screen
                tone="failed"
                eyebrow="oncyber login"
                title="That sign-in didn't go through."
                lead="The link didn't match the terminal waiting for it, or it timed out. Nothing was shared. Run oncyber login again to get a fresh one."
            >
                <Command>oncyber login</Command>
            </Screen>
        );
    } else if (request.kind === "invalid") {
        screen = (
            <Screen
                tone="failed"
                eyebrow="oncyber login"
                title="This sign-in link is incomplete."
                lead="It doesn't say which terminal is signing in. Start again from your terminal, and open the link it gives you."
            >
                <Command>oncyber login</Command>
            </Screen>
        );
    } else if (cancelled) {
        screen = (
            <Screen
                tone="failed"
                eyebrow="oncyber login"
                title="Sign-in cancelled."
                lead="Nothing was shared with the terminal. You can close this tab."
            >
                <Actions>
                    <Link href="/" className="action">
                        Back to Oncyber
                    </Link>
                </Actions>
            </Screen>
        );
    } else if (code) {
        screen = (
            <Screen
                eyebrow="oncyber login"
                title={
                    pasteFirst
                        ? "Approved. One last step."
                        : "Approved. You can close this tab."
                }
                lead={
                    pasteFirst
                        ? "Paste this code into your coding agent. It works once, until this time tomorrow, and only for the agent that made this link."
                        : codeShown
                        ? "Give it this code: it works once, until this time tomorrow, and only in the terminal that made this link."
                        : "Your terminal or coding agent signs in by itself now. There is nothing to paste or bring back."
                }
            >
                {/* The code stays out of sight for a terminal on the
                    person's own machine: shown first, people carried it
                    back when nothing asked for it. An agent in the cloud
                    asks for it, so there it comes first. */}
                {pasteFirst || codeShown ? (
                    <>
                        <Command data-cli-code>{code}</Command>
                        <Actions>
                            <button className="action white" onClick={copyCode}>
                                {copied ? "Copied" : "Copy code"}
                            </button>
                        </Actions>
                    </>
                ) : (
                    <Actions>
                        <button
                            className="action"
                            data-cli-show-code
                            onClick={() => setCodeShown(true)}
                        >
                            It asks for a code
                        </button>
                    </Actions>
                )}
            </Screen>
        );
    } else if (!signedIn) {
        // The site's own sign-in sheet, as it is everywhere else, standing
        // on the page with no dialog around it.
        screen = (
            <SignInCard data-cli-sign-in>
                <ConnectWallet
                    customModalWrapper
                    toggle={() => {}}
                    header="Sign in to connect your terminal"
                    lead="Use the account you build with. Next you'll see what the terminal can do before you allow it."
                    callbackAfterAuth={() => router.reload()}
                />
            </SignInCard>
        );
    } else {
        screen = (
            <Screen
                eyebrow="oncyber login"
                title="Connect your terminal to your account."
                lead={
                    request.kind === "code"
                        ? "This signs in a terminal on another machine. Go on only if you started it yourself; if someone sent you this link, close the page."
                        : "The oncyber command on this computer asked to act as you."
                }
            >
                {who}
                <Panel as="ul" className="access">
                    {ACCESS.map((row) => (
                        <li key={row.title}>
                            <strong>{row.title}</strong>
                            <span>{row.text}</span>
                        </li>
                    ))}
                </Panel>
                {error && <ErrorText role="alert">{error}</ErrorText>}
                <Actions>
                    <button
                        className="action white"
                        onClick={handleAuthorize}
                        disabled={authorizing}
                    >
                        {authorizing ? "Authorizing…" : "Authorize"}
                    </button>
                    <button
                        className="action"
                        onClick={cancel}
                        disabled={authorizing}
                    >
                        Cancel
                    </button>
                </Actions>
            </Screen>
        );
    }

    return (
        <Page>
            <header className="top">
                <Link href="/" className="back" aria-label="Back to Oncyber">
                    <Icon name="back" size={17} />
                </Link>
                <Link href="/" className="brand" aria-label="Oncyber home">
                    <img
                        className="symbol"
                        src="/brand/oncyber-original.svg"
                        alt=""
                    />
                    <img
                        className="wordmark"
                        src="/brand/oncyber-wordmark-white.png"
                        alt="Oncyber"
                    />
                </Link>
            </header>
            <main>{screen}</main>
        </Page>
    );
}

/** One screen of the sign-in: the mark, the eyebrow, the line, the lead. */
function Screen({
    eyebrow,
    title,
    lead,
    tone,
    children,
}: {
    eyebrow: string;
    title: string;
    lead: string;
    tone?: "done" | "failed";
    children?: ReactNode;
}) {
    return (
        <section className="hero" data-tone={tone}>
            <span className="mark">
                <ExperienceControlIcon
                    name={tone === "failed" ? "info" : "permissions"}
                    size={56}
                />
                {tone === "done" && <span className="badge" aria-hidden />}
            </span>
            <p className="eyebrow">{eyebrow}</p>
            <h1>{title}</h1>
            <p className="lead">{lead}</p>
            {children}
        </section>
    );
}

export const getServerSideProps = AuthServerSidePropsLite();

const Page = styled.div`
    ${brandFoundation}
    position: relative;
    min-height: 100vh;
    background: var(--oc-canvas);
    color: var(--oc-secondary);

    &,
    * {
        box-sizing: border-box;
    }
    a {
        color: inherit;
        text-decoration: none;
    }
    a:focus-visible:not(.back),
    button:focus-visible {
        outline: ${base.focus.width}px solid var(--oc-accent);
        outline-offset: ${base.focus.offsetLoose}px;
    }
    .top {
        display: flex;
        justify-content: center;
        padding: 56px 24px 0;
    }
    .back {
        ${experienceControl}
        position: absolute;
        top: 24px;
        left: 24px;
    }
    .brand {
        display: flex;
        align-items: center;
        gap: 10px;
    }
    .brand .symbol {
        width: 34px;
        height: 34px;
    }
    .brand .wordmark {
        width: 108px;
        height: auto;
    }
    main {
        width: 100%;
        max-width: 560px;
        margin: 0 auto;
        padding: 0 24px 72px;
    }
    .hero {
        margin: 88px auto 0;
        text-align: center;
    }
    .mark {
        position: relative;
        display: inline-block;
        color: var(--oc-ink);
    }
    .mark .experience-control-icon {
        display: block;
        opacity: 1;
    }
    /* The done screen's mark carries a small white check. */
    .badge {
        position: absolute;
        right: -4px;
        bottom: -2px;
        width: 22px;
        height: 22px;
        border-radius: 50%;
        background: var(--oc-ink);
        box-shadow: 0 0 0 3px var(--oc-canvas);
    }
    .badge::after {
        content: "";
        position: absolute;
        left: 7px;
        top: 5px;
        width: 6px;
        height: 10px;
        border: solid var(--oc-canvas);
        border-width: 0 2px 2px 0;
        transform: rotate(45deg);
    }
    [data-tone="failed"] .mark {
        color: var(--oc-accent-create);
    }
    .eyebrow {
        margin: 12px 0 20px;
        font: 400 11px/16px var(--oc-mono);
        letter-spacing: 0.02em;
        color: var(--oc-muted);
    }
    h1 {
        margin: 0;
        color: var(--oc-ink);
        font-size: clamp(28px, 4.2vw, 40px);
        font-weight: 500;
        line-height: 1.12;
        letter-spacing: -0.02em;
        text-wrap: balance;
    }
    .lead {
        max-width: 460px;
        margin: 20px auto 0;
        font-size: 16px;
        line-height: 1.6;
        text-wrap: pretty;
    }
    .action {
        ${actionButton}
        ${outlineAction}
        cursor: pointer;
    }
    .action.white {
        ${whiteAction}
    }
    .action:disabled {
        opacity: 0.5;
        cursor: not-allowed;
    }
    /* What the terminal may do: the about page's question rows. */
    .access {
        list-style: none;
        margin: 28px 0 0;
        padding: 0;
        text-align: left;
    }
    .access li {
        display: grid;
        grid-template-columns: minmax(0, 4fr) minmax(0, 8fr);
        gap: 16px;
        padding: 16px 20px;
    }
    .access li + li {
        border-top: 1px solid var(--oc-line);
    }
    .access strong {
        color: var(--oc-ink);
        font-size: 14px;
        font-weight: 500;
    }
    .access span {
        font-size: 14px;
        line-height: 1.55;
    }
    @media (max-width: 480px) {
        .access li {
            grid-template-columns: 1fr;
            gap: 4px;
        }
    }
`;

/** The sign-in sheet's paper, as the dialog draws it over any page. */
const SignInCard = styled.div`
    width: min(100%, 440px);
    margin: clamp(24px, 6vh, 64px) auto 0;
    border-radius: ${base.radius.panel}px;
    background: ${base.color.paper};
    color: ${base.color.paperInk};
`;

const Panel = styled.div`
    border: 1px solid var(--oc-line);
    border-radius: ${base.radius.panel}px;
    background: var(--oc-panel);
`;

/** Who is signed in, as the account sidebar shows a person. */
const Who = styled.div`
    display: inline-flex;
    align-items: center;
    gap: 12px;
    margin: 28px auto 0;
    padding: 8px 18px 8px 8px;
    border: 1px solid var(--oc-line);
    border-radius: 999px;
    background: var(--oc-panel);
    text-align: left;

    img {
        width: 36px;
        height: 36px;
        border-radius: 50%;
        object-fit: cover;
    }
    span {
        display: flex;
        flex-direction: column;
    }
    strong {
        color: var(--oc-ink);
        font-size: 14px;
        font-weight: 500;
        line-height: 1.3;
    }
    small {
        font: 400 11px/16px var(--oc-mono);
        letter-spacing: 0.02em;
        color: var(--oc-muted);
    }
`;

const Actions = styled.div`
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 12px;
    margin-top: 32px;
`;

/** A command or a code, in the mono voice, to read or select whole. */
const Command = styled.code`
    display: block;
    margin: 28px auto 0;
    padding: 14px 18px;
    border: 1px solid var(--oc-line);
    border-radius: ${base.radius.panel}px;
    background: var(--oc-panel);
    font: 400 14px/1.5 var(--oc-mono);
    color: var(--oc-ink);
    overflow-wrap: anywhere;
    user-select: all;
`;

const ErrorText = styled.p`
    margin: 20px 0 0;
    font-size: 14px;
    color: var(--oc-accent-create);
`;
