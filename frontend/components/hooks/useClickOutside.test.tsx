/** @jest-environment jsdom */
import React, { act, useCallback } from "react";
import { createRoot } from "react-dom/client";
import { createPortal } from "react-dom";
import { useOnClickOutside } from "./useClickOutside";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let onOutside: jest.Mock;

/**
 * A studio tool as a phone sees it: the tool's button, its panel, and a
 * dropdown the panel draws in a portal. The button and the dropdown both
 * register under the tool's name, the button first.
 */
function Tool({ menu = true }: { menu?: boolean }) {
    const { clickRef, addTogglerRef } = useOnClickOutside({
        handler: onOutside,
    });
    // The dropdown keeps one ref callback for its whole life, so it
    // registers once, after the button already has.
    const menuRef = useCallback((el) => addTogglerRef("nft", el), []);
    return (
        <>
            <button id="tool" ref={(el) => addTogglerRef("nft", el)}>
                NFTs
            </button>
            <div id="panel" ref={clickRef}>
                <button id="inside">Wallet</button>
            </div>
            <canvas id="world" />
            {menu &&
                createPortal(
                    <div id="menu" ref={menuRef}>
                        <button id="chain">Polygon</button>
                    </div>,
                    document.body
                )}
        </>
    );
}

const press = (id: string, type = "touchstart") =>
    act(() => {
        document
            .getElementById(id)
            .dispatchEvent(new Event(type, { bubbles: true }));
    });

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    onOutside = jest.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

test("a tap on the panel's own dropdown is not a tap outside", () => {
    act(() => root.render(<Tool />));

    press("chain");
    press("chain", "mousedown");
    expect(onOutside).not.toHaveBeenCalled();

    // Still true after the tool's button renders again.
    act(() => root.render(<Tool />));
    press("chain");
    expect(onOutside).not.toHaveBeenCalled();
});

test("taps on the tool's button and inside the panel are not outside", () => {
    act(() => root.render(<Tool />));

    press("tool");
    press("inside");
    expect(onOutside).not.toHaveBeenCalled();
});

test("a tap elsewhere is outside", () => {
    act(() => root.render(<Tool />));

    press("world");
    expect(onOutside).toHaveBeenCalledTimes(1);
});

test("the button stays registered after the dropdown goes away", () => {
    act(() => root.render(<Tool />));
    act(() => root.render(<Tool menu={false} />));

    press("tool");
    expect(onOutside).not.toHaveBeenCalled();

    press("world");
    expect(onOutside).toHaveBeenCalledTimes(1);
});
