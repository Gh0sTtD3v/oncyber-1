/**
 * A game's own settings, as the page shows them under "Settings" at the
 * top of More (docs/games/contract.md, "Game settings in More"). The game
 * says what can be set; the page draws every control in the site's own
 * interface and tells the game each change.
 */
export type GameSetting =
    | { id: string; label: string; kind: "toggle"; value: boolean }
    | {
          id: string;
          label: string;
          kind: "choice";
          value: string;
          options: { id: string; label: string }[];
      }
    | {
          id: string;
          label: string;
          kind: "range";
          value: number;
          min: number;
          max: number;
          step: number;
          unit?: string;
      };
export type GameSettingValue = boolean | string | number;

export const GAME_SETTINGS_MAX = 12;
export const GAME_SETTING_OPTIONS_MAX = 6;
/** Stops on a range, so a slider is never a thousand keypresses long. */
const RANGE_STEPS_MAX = 400;

const ID = /^[a-z][a-z0-9-]{0,31}$/;
const UNSAFE =
    /[<>\x00-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/;

/** Plain text of 1 to `max` characters, trimmed; null for anything else. */
function plain(value: unknown, max: number) {
    if (typeof value !== "string" || UNSAFE.test(value)) return null;
    const text = value.trim();
    return text && text.length <= max * 2 && Array.from(text).length <= max
        ? text
        : null;
}
const finite = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value);

// Reject the whole list on a malformed entry, as the menu does: the
// acknowledgement must never retire a control the page did not take.
export function readGameSettings(raw: unknown): GameSetting[] | null {
    if (!Array.isArray(raw) || raw.length > GAME_SETTINGS_MAX) return null;
    const settings: GameSetting[] = [];
    for (const entry of raw) {
        if (!entry || typeof entry !== "object" || Array.isArray(entry))
            return null;
        const { id, kind, value } = entry;
        const label = plain(entry.label, 32);
        if (
            typeof id !== "string" ||
            !ID.test(id) ||
            settings.some((setting) => setting.id === id) ||
            !label
        )
            return null;
        if (kind === "toggle") {
            if (typeof value !== "boolean") return null;
            settings.push({ id, label, kind, value });
        } else if (kind === "choice") {
            const list = entry.options;
            if (
                !Array.isArray(list) ||
                list.length < 2 ||
                list.length > GAME_SETTING_OPTIONS_MAX
            )
                return null;
            const options: { id: string; label: string }[] = [];
            for (const option of list) {
                const text = plain(option?.label, 24);
                if (
                    typeof option?.id !== "string" ||
                    !ID.test(option.id) ||
                    options.some((known) => known.id === option.id) ||
                    !text
                )
                    return null;
                options.push({ id: option.id, label: text });
            }
            if (!options.some((option) => option.id === value)) return null;
            settings.push({ id, label, kind, value, options });
        } else if (kind === "range") {
            const { min, max, step } = entry;
            if (
                !finite(min) ||
                !finite(max) ||
                !finite(step) ||
                !finite(value) ||
                step <= 0 ||
                max <= min ||
                (max - min) / step > RANGE_STEPS_MAX ||
                value < min ||
                value > max
            )
                return null;
            const unit =
                entry.unit === undefined ? undefined : plain(entry.unit, 6);
            if (unit === null) return null;
            settings.push({
                id,
                label,
                kind,
                value,
                min,
                max,
                step,
                ...(unit ? { unit } : {}),
            });
        } else return null;
    }
    return settings;
}

/** A range value as text: as many decimals as its step has. */
export function rangeText(setting: Extract<GameSetting, { kind: "range" }>) {
    const decimals = Math.min(
        4,
        (String(setting.step).split(".")[1] || "").length
    );
    const text = setting.value.toFixed(decimals);
    return setting.unit ? `${text} ${setting.unit}` : text;
}
