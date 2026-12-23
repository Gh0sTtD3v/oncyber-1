import Head from "next/head";
import dynamic from "next/dynamic";

// The world needs a GPU: it only ever renders in the browser.
const CafeTerrace = dynamic(() => import("@features/cafeTerrace/CafeTerrace"), {
    ssr: false,
});

export default function CafeTerracePage() {
    return (
        <>
            <Head>
                <title>Café Terrace at Night · Oncyber</title>
                <meta
                    name="description"
                    content="Walk into Van Gogh's Café Terrace at Night: the real Place du Forum in Arles, rebuilt from map data and painted in his hand."
                />
            </Head>
            <CafeTerrace />
        </>
    );
}

// `lobbyWorld` tells the app shell this page prepares itself for lobby travel.
export function getStaticProps() {
    return { props: { lobbyWorld: true } };
}
