import dynamic from "next/dynamic";
import Head from "next/head";
import { AuthServerSideProps } from "@utils/authServerSideProps";

const AiBotsDashboard = dynamic(
    () =>
        import("@features/ai-dashboard/AiBotsDashboard").then(
            (m) => m.AiBotsDashboard
        ),
    { ssr: false }
);

export default function AiBotsPage() {
    return (
        <>
            <Head>
                <title>AI bots · Oncyber</title>
                <meta name="robots" content="noindex" />
            </Head>
            <AiBotsDashboard />
        </>
    );
}

// The app's own session, as on every signed-in page: whoever is signed in to
// Oncyber is signed in here too.
export const getServerSideProps = AuthServerSideProps(async () => ({}));
