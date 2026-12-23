import { GAME_MESSAGE_PREFIX } from "./contract.ts";
import { pageOrigin } from "./pageOrigin.ts";

/**
 * A game's own settings, shown by the page: "Settings" at the top of More,
 * drawn in the site's interface like every other world's. The game says
 * what can be set and hears each change; the page draws the controls.
 */
export type GameSetting =
    | { id: string; label: string; kind: "toggle"; value: boolean }
    | {
          id: string;
          label: string;
          kind: "choice";
          value: string;
          options: readonly { id: string; label: string }[];
      }
    | {
          id: string;
          label: string;
          kind: "range";
          value: number;
          min: number;
          max: number;
          step: number;
          /** Shown after the number: "EV", "%". */
          unit?: string;
      };
export type GameSettingValue = boolean | string | number;

/** The value as this setting can hold it, or undefined when it cannot. */
export function settingValue(
    setting: GameSetting,
    value: unknown
): GameSettingValue | undefined {
    if (setting.kind === "toggle")
        return typeof value === "boolean" ? value : undefined;
    if (setting.kind === "choice")
        return typeof value === "string" &&
            setting.options.some((option) => option.id === value)
            ? value
            : undefined;
    if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
    const { min, max, step } = setting;
    if (value < min - step / 2 || value > max + step / 2) return undefined;
    // On the setting's own steps, without the float dust of adding them up.
    const snapped = min + Math.round((value - min) / step) * step;
    return Math.min(max, Math.max(min, Number(snapped.toFixed(6))));
}

/** Offer settings after the page handshake. Keep the game's own settings
 * panel until the page confirms the complete list (old pages never reply). */
export function connectGameSettings(options: {
    settings: readonly GameSetting[];
    /** The visitor changed one in the page's panel. Apply it. */
    onChange(id: string, value: GameSettingValue): void;
    onReady?(ids: string[]): void;
    window?: Window;
}) {
    const win = options.window ?? window;
    const origin = pageOrigin(win.location);
    const copy = (setting: GameSetting): GameSetting =>
        setting.kind === "choice"
            ? {
                  ...setting,
                  options: setting.options.map(({ id, label }) => ({
                      id,
                      label,
                  })),
              }
            : { ...setting };
    let settings = options.settings.map(copy);
    const ids = () => settings.map(({ id }) => id);
    let active = false;
    let disposed = false;
    const post = (list: GameSetting[]) =>
        win.parent.postMessage(
            { type: GAME_MESSAGE_PREFIX + "settings", settings: list },
            origin
        );
    const receive = (event: MessageEvent) => {
        if (disposed || event.source !== win.parent || event.origin !== origin)
            return;
        const data = event.data;
        if (data?.type === GAME_MESSAGE_PREFIX + "settings-ready") {
            const own = ids();
            if (
                active ||
                !Array.isArray(data.ids) ||
                data.ids.length !== own.length ||
                !own.every((id, i) => id === data.ids[i])
            )
                return;
            active = true;
            options.onReady?.(own);
        } else if (
            active &&
            data?.type === GAME_MESSAGE_PREFIX + "setting-change"
        ) {
            const setting = settings.find(({ id }) => id === data.id);
            if (!setting) return;
            const value = settingValue(setting, data.value);
            if (value === undefined || value === setting.value) return;
            (setting as { value: GameSettingValue }).value = value;
            options.onChange(setting.id, value);
        }
    };
    const embedded = win.parent !== win;
    if (embedded) {
        win.addEventListener("message", receive);
        post(settings);
    }
    return {
        /** The game changed a value itself (a key, its own logic): the
         * page's panel follows. False when the value does not fit. */
        set(id: string, value: GameSettingValue) {
            const setting = settings.find((entry) => entry.id === id);
            const next = setting && settingValue(setting, value);
            if (!setting || next === undefined) return false;
            (setting as { value: GameSettingValue }).value = next;
            if (embedded && !disposed) post(settings);
            return true;
        },
        /** Replace the list: a label that follows a value, an entry that
         * comes or goes. Same ids in the same order need no new `onReady`. */
        update(next: readonly GameSetting[]) {
            const before = ids().join();
            settings = next.map(copy);
            if (before !== ids().join()) active = false;
            if (embedded && !disposed) post(settings);
        },
        /** Every value as it stands, by id. */
        values() {
            return Object.fromEntries(
                settings.map(({ id, value }) => [id, value])
            ) as Record<string, GameSettingValue>;
        },
        dispose() {
            if (disposed || !embedded) return;
            disposed = true;
            win.removeEventListener("message", receive);
            post([]);
        },
    };
}
