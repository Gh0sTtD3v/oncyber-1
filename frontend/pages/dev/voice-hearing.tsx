import { useRouter } from "next/router";
import styled from "styled-components";
import { brandFoundation } from "@styles/brand";
import LobbyPeoplePanel from "@features/lobby/LobbyPeoplePanel";

const NAMES = [
    "Ada",
    "Kenji",
    "Mira Okafor",
    "Sol",
    "Théo",
    "Yara",
    "Luca",
    "Imani",
    "Noor",
    "Rafa",
    "June",
];
const PEOPLE = [
    { id: "self", name: "You", isLocal: true },
    ...NAMES.map((name, i) => ({
        id: `p${i}`,
        name,
        avatar: i % 3 === 0 ? "/images/avatar.png" : "",
    })),
];

/**
 * The People panel with "who you hear", as a game or gallery shows it
 * while the room plans voice. ?heard=N people heard, ?area=Chess+bench.
 */
export default function VoiceHearingPreview() {
    const { query } = useRouter();
    const heard = Math.min(
        NAMES.length,
        Math.max(0, Number(query.heard ?? 5) || 0)
    );
    const area = typeof query.area === "string" ? query.area : "";
    const ids = PEOPLE.slice(1, heard + 1).map((p) => p.id);
    return (
        <Preview>
            <LobbyPeoplePanel
                place="world"
                players={PEOPLE}
                population={PEOPLE.length}
                status="connected"
                onClose={() => {}}
                onGoTo={() => {}}
                talking={ids.slice(1, 2)}
                hearing={{ people: ids, area }}
            />
        </Preview>
    );
}

const Preview = styled.main`
    ${brandFoundation}
    position: fixed;
    inset: 0;
    /* tokens-ok: a stand-in for the 3D scene behind the panel */
    background: radial-gradient(circle at 50% 30%, #3a3f48, #0b0c0f 70%);
`;

// Internal test page: not found outside development, like the other
// pages in pages/dev.
export function getServerSideProps() {
    return process.env.NODE_ENV === "development"
        ? { props: {} }
        : { notFound: true };
}
