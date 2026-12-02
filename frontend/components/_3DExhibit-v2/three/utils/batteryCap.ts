/**
 * Whether the browser may be holding frames to 30 fps to save battery:
 * Chrome's battery saver turns on when unplugged at 20% or less. Read from
 * the Battery Status API where there is one (Chromium); elsewhere false.
 */
let battery: { charging: boolean; level: number } | null = null;

if (typeof navigator !== "undefined") {
    const nav = navigator as Navigator & {
        getBattery?: () => Promise<{
            charging: boolean;
            level: number;
        }>;
    };
    nav.getBattery?.()
        .then((status) => {
            battery = status;
        })
        .catch(() => {});
}

export const LOW_BATTERY_LEVEL = 0.2;

export function isLowBatteryCap(
    status: { charging: boolean; level: number } | null
) {
    return !!status && !status.charging && status.level <= LOW_BATTERY_LEVEL;
}

export function lowBatteryCapped() {
    return isLowBatteryCap(battery);
}
