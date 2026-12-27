import {
    animationTool,
    checkToolCall,
    moveTool,
    readActions,
} from "./avatarTools";

const titles = ["Silver Bloom", "Two Eyes"];

it("describes the tools, listing the artworks it can walk to", () => {
    expect(animationTool().parameters.properties.animation.enum).toContain(
        "wave"
    );
    const move: any = moveTool(titles);
    expect(move.parameters.properties.artwork.enum).toEqual(titles);
    expect((moveTool([]) as any).parameters.properties.artwork).toBeUndefined();
});

it("checks what the model asks for", () => {
    expect(checkToolCall("play_animation", { animation: "dance" }, [])).toEqual(
        { action: { type: "animation", animation: "dance" } }
    );
    expect(checkToolCall("play_animation", { animation: "fly" }, [])).toEqual({
        error: "Not an animation you have",
    });
    expect(checkToolCall("move", { to: "home" }, titles)).toEqual({
        action: { type: "move", to: "home" },
    });
    expect(
        checkToolCall("move", { to: "artwork", artwork: "two eyes" }, titles)
    ).toEqual({ action: { type: "move", to: "artwork", artwork: "Two Eyes" } });
    expect(checkToolCall("move", { to: "artwork" }, titles)).toEqual({
        error: "No artwork with that title",
    });
    expect(checkToolCall("move", { to: "moon" }, titles)).toEqual({
        error: "Not a place to walk to",
    });
    expect(checkToolCall("fly", {}, titles)).toEqual({
        error: "Not available",
    });
});

it("reads a reply's actions, dropping anything else", () => {
    expect(
        readActions([
            { type: "move", to: "artwork", artwork: "Two Eyes" },
            { type: "animation", animation: "wave" },
            { type: "animation", animation: "explode" },
            { type: "move", to: "artwork" },
            { type: "teleport" },
        ])
    ).toEqual([
        { type: "move", to: "artwork", artwork: "Two Eyes" },
        { type: "animation", animation: "wave" },
    ]);
    expect(readActions("nope")).toEqual([]);
});
