/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import MadeAvatarPanel from "./MadeAvatarPanel";

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let onMake: jest.Mock;
const slider = (label: string) =>
    Array.from(container.querySelectorAll("label")).find((element) =>
        element.textContent.startsWith(label)
    ).nextElementSibling as HTMLInputElement;
const radio = (name: string) =>
    Array.from(
        container.querySelectorAll<HTMLButtonElement>('[role="radio"]')
    ).find((element) => element.textContent === name);
/** Move a range input as a person would, so React hears it. */
const slide = (input: HTMLInputElement, value: number) =>
    act(() => {
        Object.getOwnPropertyDescriptor(
            HTMLInputElement.prototype,
            "value"
        ).set.call(input, String(value));
        input.dispatchEvent(new Event("input", { bubbles: true }));
    });
const render = (selectedId?: string) =>
    act(() =>
        root.render(<MadeAvatarPanel selectedId={selectedId} onMake={onMake} />)
    );

beforeEach(() => {
    jest.useFakeTimers();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    onMake = jest.fn();
});
afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
});

test("starts from the avatar worn, if it was made here", () => {
    render("/avatars/procedural/usher?made=1.-4.7.6.8.1.0.2");
    expect(radio("Usher").getAttribute("aria-checked")).toBe("true");
    expect(slider("Skin").value).toBe("-4");
    expect(slider("Hair").value).toBe("7");
    expect(slider("Hair").previousElementSibling.textContent).toBe(
        "HairBlonde"
    );
    expect(slider("Height").value).toBe("2");
});

test("starts from the Stagehand as drawn otherwise", () => {
    render("summer");
    expect(radio("Stagehand").getAttribute("aria-checked")).toBe("true");
    expect(slider("Build").value).toBe("0");
    expect(slider("Build").previousElementSibling.textContent).toBe(
        "BuildAs drawn"
    );
});

test("wears what the sliders make once they rest", () => {
    render("summer");
    slide(slider("Skin"), 3);
    slide(slider("Skin"), 5);
    slide(slider("Weight"), 2);
    expect(onMake).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(300));
    expect(onMake).toHaveBeenCalledTimes(1);
    expect(onMake).toHaveBeenCalledWith(
        "/avatars/procedural/figure?made=1.5.1.0.0.0.2.0"
    );
});

test("choosing the other character wears it at once, on its own colours", () => {
    render("summer");
    act(() =>
        radio("Usher").dispatchEvent(new MouseEvent("click", { bubbles: true }))
    );
    expect(onMake).toHaveBeenCalledWith(
        "/avatars/procedural/usher?made=1.0.3.1.0.0.0.0"
    );
});

test("keys on the sliders don't reach the world behind the picker", () => {
    render("summer");
    const heard = jest.fn();
    document.addEventListener("keydown", heard);
    for (const key of ["ArrowLeft", "ArrowRight", "w", "Home"])
        act(() =>
            slider("Height").dispatchEvent(
                new KeyboardEvent("keydown", { key, bubbles: true })
            )
        );
    expect(heard).not.toHaveBeenCalled();
    // Escape still closes the picker.
    act(() =>
        slider("Height").dispatchEvent(
            new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
        )
    );
    expect(heard).toHaveBeenCalledTimes(1);
    document.removeEventListener("keydown", heard);
});
