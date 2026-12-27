/**
 * What AI avatars say, as it's said: the voice layer reports each reply, and
 * their name tags show it in a speech bubble, as players' chat does.
 */
type Listener = (avatarId: string, text: string) => void;

const listeners = new Set<Listener>();

export function onAiSpeech(listener: Listener) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function emitAiSpeech(avatarId: string, text: string) {
    if (!avatarId || !text) return;
    listeners.forEach((listener) => listener(avatarId, text));
}
