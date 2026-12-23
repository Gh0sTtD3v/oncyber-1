import { gestureCue, lineGesture, readGestureTag } from "./gestures";
import { stopOf } from "./guide";

test("the model's tag becomes the gesture and leaves the words", () => {
    expect(readGestureTag("[Laugh] Ha, the wheel never stops!")).toEqual({
        text: "Ha, the wheel never stops!",
        gesture: "laugh",
    });
    expect(readGestureTag("[talk] Lovely evening.")).toEqual({
        text: "Lovely evening.",
        gesture: undefined,
    });
    expect(readGestureTag("[dance] [nod] Yes.").gesture).toBe("nod");
    expect(readGestureTag("No tag at all.").text).toBe("No tag at all.");
});

test("written lines pick a gesture from their words", () => {
    expect(lineGesture("Moin! Lovely to see you.")).toBe("wave");
    expect(lineGesture("I’d be guessing. I know my corner best.")).toBe(
        "shrug"
    );
    expect(
        lineGesture("Walk to the white wheel at the far end of the main path.")
    ).toBe("point");
    expect(lineGesture("Thank you, that’s kind.")).toBe("bow");
    expect(lineGesture("Good luck on the river!")).toBe("thumbs");
    expect(lineGesture("Golden hour suits the paintings.")).toBeUndefined();
});

test("a pointing worker points toward the stop the line names", () => {
    expect(
        gestureCue(
            "Walk to the white wheel at the far end of the main path.",
            undefined,
            stopOf
        )
    ).toEqual({ gesture: "point", toward: "03" });
    expect(
        gestureCue("Look for stop 17 on the left.", undefined, stopOf)
    ).toEqual({ gesture: "point", toward: "17" });
    expect(gestureCue("Thank you!", "laugh", stopOf)).toEqual({
        gesture: "laugh",
    });
});
