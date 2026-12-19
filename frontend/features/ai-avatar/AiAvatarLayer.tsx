import { useWorld } from "@components/_3DExhibit-v2/hooks/useWorld";
import { useMultiplayer } from "@components/_3DExhibit-v2/context/MultiplayerProvider";
import { AiAvatarChat } from "./AiAvatarChat";
import { useAiAvatarChat } from "./useAiAvatarChat";
import { useAiVoice } from "./voice/useAiVoice";

/**
 * AI avatars for visitors: mounted by the in-space panels, loaded only on
 * the client. `active` is false while editing, in menus or not yet playing;
 * voices keep running then (another visitor may be talking to them).
 */
export default function AiAvatarLayer({
    exhibitId,
    active,
}: {
    exhibitId: string | undefined;
    active: boolean;
}) {
    const world = useWorld();
    const multiplayer = useMultiplayer();
    const chat = useAiAvatarChat({ world, exhibitId, active });
    const voice = useAiVoice({ world, exhibitId, multiplayer });
    if (!active) return null;
    const id = chat.nearby?.id;
    return (
        <AiAvatarChat
            nearby={chat.nearby}
            voice={
                id && voice.live[id]
                    ? {
                          gated: voice.live[id].gated,
                          micOn: voice.micOn,
                          caption: voice.captions[id]?.text ?? "",
                      }
                    : null
            }
            open={chat.open}
            messages={chat.messages}
            status={chat.status}
            onOpen={chat.openChat}
            onClose={chat.closeChat}
            onSend={chat.send}
        />
    );
}
