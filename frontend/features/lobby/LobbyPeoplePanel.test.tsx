/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { LOBBY_GUEST_PORTRAIT } from "./lobbyIdentity";
import LobbyPeoplePanel from "./LobbyPeoplePanel";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let opener: HTMLButtonElement;
let onClose: jest.Mock;
const players = [
    { id: "self", name: "You Name", isLocal: true },
    { id: "nearby", name: "Nearby Visitor" },
];
const render = () =>
    act(() =>
        root.render(
            <LobbyPeoplePanel
                players={players}
                population={12}
                status="connected"
                onClose={onClose}
                returnFocusRef={{ current: opener }}
            >
                <label>
                    Invite a friend
                    <input aria-label="Invite a friend" />
                </label>
            </LobbyPeoplePanel>
        )
    );

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    opener = document.createElement("button");
    opener.textContent = "People";
    document.body.append(opener);
    opener.focus();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    onClose = jest.fn();
    render();
});
afterEach(() => {
    act(() => root.unmount());
    container.remove();
    opener.remove();
});

it("opens with a labelled dialog, nearby status, and focus on Close", () => {
    const dialog = container.querySelector('[role="dialog"]');
    expect(dialog.getAttribute("aria-labelledby")).toBe("lobby-people-title");
    expect(container.querySelector('[role="status"]').textContent).toBe(
        "12 in this lobby · showing people near you"
    );
    expect(
        container.querySelectorAll('ul[aria-label="People"] li')
    ).toHaveLength(2);
    expect(document.activeElement.getAttribute("aria-label")).toBe(
        "Close people"
    );
    expect(container.querySelector("small").textContent).toBe("You");
});

it("handles Escape from party fields locally while respecting composition", () => {
    const input = container.querySelector("input");
    const outside = jest.fn();
    window.addEventListener("keydown", outside);
    act(() => input.focus());
    const composing = new KeyboardEvent("keydown", {
        key: "Escape",
        isComposing: true,
        bubbles: true,
        cancelable: true,
    });
    act(() => input.dispatchEvent(composing));
    expect(onClose).not.toHaveBeenCalled();
    outside.mockClear();
    const escape = new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
    });
    act(() => input.dispatchEvent(escape));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(escape.defaultPrevented).toBe(true);
    expect(outside).not.toHaveBeenCalled();
    window.removeEventListener("keydown", outside);
});

it("returns focus on dismissal without taking it from another panel", async () => {
    act(() => root.render(null));
    await act(async () => await Promise.resolve());
    expect(document.activeElement).toBe(opener);
    render();
    const nextPanel = document.createElement("button");
    document.body.append(nextPanel);
    act(() => nextPanel.focus());
    act(() => root.render(null));
    await act(async () => await Promise.resolve());
    expect(document.activeElement).toBe(nextPanel);
    nextPanel.remove();
});

it("someone an admin muted is told that, not to turn their microphone on", () => {
    const voice = (muted: boolean) => ({
        stage: {
            speakers: [{ sessionId: "self", name: "You Name", avatar: "" }],
            limit: 5,
            role: null,
            muted,
            requested: false,
            requests: [],
            mutedPeople: [],
            spatial: false,
        },
        voiceState: "muted" as const,
        onListen: jest.fn(),
        onRequest: jest.fn(),
        onLeave: jest.fn(),
        onAdmin: jest.fn(),
    });
    const notes = (muted: boolean) => {
        act(() =>
            root.render(
                <LobbyPeoplePanel
                    players={players}
                    population={12}
                    status="connected"
                    onClose={onClose}
                    voice={voice(muted)}
                />
            )
        );
        return [...container.querySelectorAll(".voice-note")].map(
            (note) => note.textContent
        );
    };
    expect(notes(false)).toEqual([
        "You’re on voice. Turn on your microphone to be heard.",
    ]);
    // Turning the microphone on would do nothing, so only the reason shows.
    expect(notes(true)).toEqual(["An admin muted you. You can still listen."]);
});

it("matches the people list in spaces: go to anyone, admins also manage", () => {
    const onGoTo = jest.fn();
    const onSummonAll = jest.fn();
    const onAdmin = jest.fn().mockResolvedValue("");
    const voice = (role: "owner" | null) => ({
        stage: {
            speakers: [],
            limit: 8,
            role,
            muted: false,
            requested: false,
            requests: [],
            mutedPeople: [],
            spatial: true,
        },
        voiceState: "off" as const,
        onListen: jest.fn(),
        onRequest: jest.fn(),
        onLeave: jest.fn(),
        onAdmin,
    });
    const show = (role: "owner" | null) =>
        act(() =>
            root.render(
                <LobbyPeoplePanel
                    players={players}
                    population={2}
                    status="connected"
                    onClose={onClose}
                    voice={voice(role)}
                    onGoTo={onGoTo}
                    onSummonAll={onSummonAll}
                />
            )
        );
    const menu = (name: string) => {
        act(() =>
            (
                container.querySelector(
                    `[aria-label="Manage ${name}"]`
                ) as HTMLButtonElement
            ).click()
        );
        return Array.from(
            container.querySelectorAll(".person-actions button")
        ).map((b) => b.textContent);
    };
    show(null);
    expect(container.querySelector('[aria-label="Manage You Name"]')).toBe(
        null
    );
    expect(menu("Nearby Visitor")).toEqual(["Go to them"]);
    act(() =>
        (
            container.querySelector(".person-actions button") as HTMLElement
        ).click()
    );
    expect(onGoTo).toHaveBeenCalledWith("nearby");
    show("owner");
    expect(menu("Nearby Visitor")).toEqual([
        "Go to them",
        "Add to voice",
        "Mute",
        "Make admin",
        "Remove from lobby",
    ]);
    menu("Nearby Visitor");
    expect(menu("You Name")).toEqual(["Bring everyone here", "Add to voice"]);
    act(() =>
        (
            container.querySelector(".person-actions button") as HTMLElement
        ).click()
    );
    expect(onSummonAll).toHaveBeenCalled();
});

it("gives a moderator outside the lobby the same menu: mute, remove, take everyone", () => {
    const onMute = jest.fn(),
        onRemove = jest.fn(),
        onTravelAll = jest.fn();
    act(() =>
        root.render(
            <LobbyPeoplePanel
                place="world"
                players={[
                    { id: "self", name: "Me", isLocal: true, role: "admin" },
                    { id: "ada", name: "Ada" },
                    { id: "mod", name: "Grace", role: "admin" },
                ]}
                population={3}
                status="connected"
                onClose={onClose}
                talking={["ada"]}
                moderation={{ onMute, onRemove }}
                onTravelAll={onTravelAll}
            />
        )
    );
    const press = (label: string) =>
        act(() =>
            container
                .querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)
                .click()
        );
    const items = () =>
        [
            ...container.querySelectorAll<HTMLButtonElement>(
                '[role="menuitem"]'
            ),
        ].map((item) => item.textContent);
    expect(
        container.querySelector('[aria-label="Speaking"]').closest("li")
            .textContent
    ).toContain("Ada");
    // Moderators don't manage each other.
    expect(container.querySelector('[aria-label="Manage Grace"]')).toBeNull();
    press("Manage Ada");
    expect(items()).toEqual(["Mute", "Remove from world"]);
    act(() =>
        container
            .querySelector<HTMLButtonElement>('[role="menuitem"].danger')
            .click()
    );
    expect(onRemove).toHaveBeenCalledWith("ada");
    expect(container.querySelector('[role="menu"]')).toBeNull();
    press("Manage Me");
    expect(items()).toEqual(["Take everyone to another world"]);
    act(() =>
        container.querySelector<HTMLButtonElement>('[role="menuitem"]').click()
    );
    expect(onTravelAll).toHaveBeenCalledTimes(1);
});

it("offers no menu where there is nothing to do for that person", () => {
    act(() =>
        root.render(
            <LobbyPeoplePanel
                place="world"
                players={[
                    { id: "self", name: "Me", isLocal: true },
                    { id: "ada", name: "Ada" },
                ]}
                population={2}
                status="connected"
                onClose={onClose}
            />
        )
    );
    expect(container.querySelector(".person-more")).toBeNull();
});

it("shows who you hear as faces, rings whoever is speaking, and counts the rest", () => {
    const many = Array.from({ length: 11 }, (_, i) => ({
        id: `p${i}`,
        name: `Person ${i}`,
        avatar: i === 0 ? "https://example.test/p0.png" : undefined,
    }));
    act(() =>
        root.render(
            <LobbyPeoplePanel
                players={[players[0], ...many]}
                population={12}
                status="connected"
                onClose={onClose}
                talking={["p1"]}
                hearing={{
                    people: many.map((p) => p.id),
                    area: "Chess bench",
                }}
            />
        )
    );
    const section = container.querySelector('[aria-label="Who you hear"]');
    expect(section.querySelector("h3").textContent).toBe(
        "You hear 11 people · Chess bench"
    );
    const faces = section.querySelectorAll("li");
    expect(faces).toHaveLength(9);
    expect(faces[0].querySelector("img")).not.toBeNull();
    expect(faces[1].className).toBe("speaking");
    expect(faces[1].textContent).toContain("Person 1, speaking");
    expect(faces[8].textContent).toBe("+3");
});

it("says how to be heard when nobody is close enough", () => {
    act(() =>
        root.render(
            <LobbyPeoplePanel
                players={players}
                population={2}
                status="connected"
                onClose={onClose}
                hearing={{ people: [] }}
            />
        )
    );
    expect(
        container.querySelector('[aria-label="Who you hear"]').textContent
    ).toContain("Nobody is close enough to hear");
});

it("keeps the roster and hearing portraits in step through errors and a changed photo", () => {
    const show = (avatar: string) =>
        act(() =>
            root.render(
                <LobbyPeoplePanel
                    players={[players[0], { ...players[1], avatar }]}
                    population={2}
                    status="connected"
                    onClose={onClose}
                    hearing={{ people: ["nearby"] }}
                    talking={["nearby"]}
                />
            )
        );
    const photos = () => [
        ...container.querySelectorAll<HTMLImageElement>(
            '.hearing-faces img, [data-person="nearby"] img'
        ),
    ];
    const saved = "https://example.org/photo.webp";
    show(saved);
    const originals = photos();
    expect(originals).toHaveLength(2);
    for (const img of originals) {
        expect(img.getAttribute("src")).toBe(saved);
        expect(img.alt).toBe("");
        act(() => img.dispatchEvent(new Event("error")));
        expect(img.getAttribute("src")).toBe(LOBBY_GUEST_PORTRAIT);
        act(() => img.dispatchEvent(new Event("error")));
        expect(img.style.display).toBe("none");
        expect(img.parentElement.textContent).toBe("N");
        expect(img.parentElement.getAttribute("aria-hidden")).toBe("true");
        expect(img.parentElement.style.width).toMatch(/^(26|28)px$/);
    }
    show(saved);
    expect(photos()[0]).toBe(originals[0]);
    expect(photos()[1]).toBe(originals[1]);
    show("/photos/new.png");
    for (const img of photos()) {
        expect(img.getAttribute("src")).toBe("/photos/new.png");
        expect(img.style.display).toBe("");
        act(() => img.dispatchEvent(new Event("load")));
        expect(img.style.opacity).toBe("1");
    }
    expect(container.querySelector(".hearing-faces .speaking")).not.toBeNull();
    expect(container.querySelector(".hearing-name").textContent).toBe(
        "Nearby Visitor, speaking"
    );
});

it("uses the local guest image for missing, retired, unsafe or non-photo references", () => {
    const avatars = [
        undefined,
        "",
        "/favicon.ico",
        "https://res.cloudinary.com/oncyber-io/image/upload/old.jpg",
        "//example.org/portrait.jpg",
        "/\\example.org/portrait.jpg",
        "data:text/plain,no",
        "https://user@example.org/portrait.jpg",
        "/models/regulars/summer.vrm?version=1",
    ];
    act(() =>
        root.render(
            <LobbyPeoplePanel
                players={avatars.map((avatar, i) => ({
                    avatar,
                    name: "Guest",
                    id: String(i),
                }))}
                population={avatars.length}
                status="connected"
                onClose={onClose}
            />
        )
    );
    const photos = container.querySelectorAll(".people-list img");
    expect(photos).toHaveLength(avatars.length);
    for (const img of photos)
        expect(img.getAttribute("src")).toBe(LOBBY_GUEST_PORTRAIT);
});
