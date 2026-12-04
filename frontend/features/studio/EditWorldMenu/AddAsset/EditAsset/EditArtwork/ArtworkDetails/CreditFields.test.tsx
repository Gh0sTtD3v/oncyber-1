/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { CreditFields, LabelCreditFields } from "./index";
import type { GalleryCredit } from "@3factory/border/galleryFrame";

jest.mock("@components/context/I18nContext", () => ({
    tx: (text: string) => text,
}));

const mockMesh: { current: any } = { current: null };
const mockUpdate = jest.fn();
jest.mock("@features/studio/EditWorldMenu/hooks/worldHooks", () => ({
    useSelectedArtwork: () => mockMesh.current,
}));
jest.mock("@features/studio/EditWorldMenu/context/WorldEditContext", () => ({
    useEditWorld: () => ({ handleUpdateArtworkData: mockUpdate }),
}));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mockUpdate.mockClear();
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

function show(element: React.ReactElement) {
    act(() => root.render(element));
}

function input(label: string) {
    const el = container.querySelector<HTMLInputElement>(
        `[aria-labelledby="${
            [...container.querySelectorAll("label, [id]")].find(
                (node) => node.textContent === label && node.id
            )?.id
        }"]`
    );
    if (!el) throw new Error(`No field ${label}`);
    return el;
}

function type(label: string, value: string) {
    const el = input(label);
    const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
    )!.set!;
    act(() => {
        el.focus();
        setter.call(el, value);
        el.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

function leave(label: string) {
    act(() => {
        input(label).dispatchEvent(
            new FocusEvent("focusout", { bubbles: true })
        );
    });
}

function enter(label: string) {
    act(() => {
        input(label).dispatchEvent(
            new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
        );
    });
}

/** A Studio artwork: setCredit writes its data, as the engine's does. */
function artworkMesh(credit: GalleryCredit | null) {
    const mesh: any = {
        userData: { id: "a1", credit, frame: { label: true } },
        previewCredit: jest.fn(),
        setCredit: jest.fn((next: GalleryCredit | null) => {
            mesh.userData = { ...mesh.userData, credit: next };
        }),
    };
    return mesh;
}

const savedCredit = () => mockUpdate.mock.calls.at(-1)?.[0]?.data?.credit;

describe("Wall label fields in Studio", () => {
    it("saves handles and a website typed after the artist", () => {
        mockMesh.current = artworkMesh({ artist: "Jarlan Perez" });
        show(<LabelCreditFields />);

        type("X handle", "@jarlanperez");
        leave("X handle");
        type("Instagram handle", "@jarlanperez");
        enter("Instagram handle");

        expect(mockMesh.current.previewCredit).toHaveBeenCalled();
        expect(savedCredit()).toEqual(
            expect.objectContaining({
                artist: "Jarlan Perez",
                x: "jarlanperez",
                instagram: "jarlanperez",
            })
        );
    });
});

describe("CreditFields", () => {
    function setup(saved: GalleryCredit | null) {
        const artwork = { credit: saved };
        const onSave = jest.fn((next: GalleryCredit | null) => {
            artwork.credit = next;
        });
        const onPreview = jest.fn();
        show(
            <CreditFields
                credit={saved}
                current={() => artwork.credit}
                onPreview={onPreview}
                onSave={onSave}
            />
        );
        return { onSave, onPreview };
    }

    it("previews while typing without saving", () => {
        const { onSave, onPreview } = setup(null);
        type("Artist name", "Ana");
        expect(onPreview).toHaveBeenLastCalledWith(
            expect.objectContaining({ artist: "Ana" })
        );
        expect(onSave).not.toHaveBeenCalled();
    });

    it("saves the website typed in the details", () => {
        const { onSave } = setup({ artist: "Ana" });
        type("Website link", "jarlanperez.com");
        leave("Website link");
        expect(onSave).toHaveBeenCalledWith(
            expect.objectContaining({
                artist: "Ana",
                website: "jarlanperez.com",
            })
        );
    });

    it("saves what was typed when the panel closes before a blur", () => {
        const { onSave } = setup(null);
        type("Artist name", "Ana");
        act(() => root.render(<div />));
        expect(onSave).toHaveBeenCalledWith(
            expect.objectContaining({ artist: "Ana" })
        );
    });

    it("saves nothing on close when nothing was typed", () => {
        const { onSave } = setup({ artist: "Ana" });
        act(() => root.render(<div />));
        expect(onSave).not.toHaveBeenCalled();
    });
});
