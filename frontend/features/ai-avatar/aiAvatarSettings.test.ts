import {
    aiAvatarName,
    hasAiVoice,
    isAiAvatar,
    normalizeAiAvatar,
    normalizeHearingRange,
} from "./aiAvatarSettings";

const PIP = "bot_pip0000000000000";

it("keeps which bot it speaks as and how it behaves, tidied", () => {
    expect(
        normalizeAiAvatar({
            enabled: true,
            botId: PIP,
            // From earlier versions: dropped.
            name: "Romy",
            instructions: "A docent.",
            allowGuests: true,
        })
    ).toEqual({
        enabled: true,
        allowGuests: true,
        botId: PIP,
        hearingRange: 5,
        global: false,
        private: false,
        walkSpeed: 1.4,
        stride: 1,
    });
    expect(normalizeAiAvatar(null)).toEqual({
        enabled: false,
        allowGuests: false,
        botId: "",
        hearingRange: 5,
        global: false,
        private: false,
        walkSpeed: 1.4,
        stride: 1,
    });
    // Not a bot ID: dropped.
    expect(normalizeAiAvatar({ botId: "bot_../x" }).botId).toBe("");
    expect(normalizeAiAvatar({ botId: " " + PIP }).botId).toBe("");
});

it("keeps private only when switched on", () => {
    expect(normalizeAiAvatar({ private: true }).private).toBe(true);
    expect(normalizeAiAvatar({ private: "yes" }).private).toBe(false);
});

it("talks out loud only with AI on and a bot chosen", () => {
    expect(isAiAvatar({ ai: { enabled: true } })).toBe(true);
    expect(hasAiVoice({ ai: { enabled: true, botId: PIP } })).toBe(true);
    expect(hasAiVoice({ ai: { enabled: true } })).toBe(false);
    expect(hasAiVoice({ ai: { enabled: false, botId: PIP } })).toBe(false);
});

it("names the avatar from its file until its bot's name is known", () => {
    expect(aiAvatarName({ name: "sunshine.vrm" })).toBe("sunshine");
    expect(aiAvatarName({})).toBe("Guide");
});

it("keeps the hearing range within limits", () => {
    expect(normalizeHearingRange(12.34)).toBe(12.3);
    expect(normalizeHearingRange(0)).toBe(1);
    expect(normalizeHearingRange(99)).toBe(30);
    expect(normalizeHearingRange("8")).toBe(8);
    expect(normalizeHearingRange("x")).toBe(5);
});

it("keeps walk speed and stride within their limits", () => {
    const { walkSpeed, stride } = normalizeAiAvatar({
        enabled: true,
        walkSpeed: 9,
        stride: "0.73",
    });
    expect(walkSpeed).toBe(3);
    expect(stride).toBe(0.7);
    expect(normalizeAiAvatar({ enabled: true }).walkSpeed).toBe(1.4);
    expect(normalizeAiAvatar({ enabled: true, stride: NaN }).stride).toBe(1);
});
