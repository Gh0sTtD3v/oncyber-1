# State machines

Where a feature moves through a fixed set of states, the states and the legal
moves between them live in one place. This page says how that is written here
and lists the machines that already follow it.

## The pattern

No state library. Each machine is three small things beside its feature:

1. **One named state**: a union or a snapshot type, exported.
2. **A pure transition function**, `transition(state, event)`, in its own
   file. It imports no React, starts no timers and does no I/O. When an event
   does not apply in the current state it returns the same object, so callers
   can skip the update.
3. **A table-driven test** next to it.

The hook, context or class that already owns the feature keeps its public API
and keeps everything that touches the outside world (timers, sockets, frames,
`postMessage`). It builds an event, calls the transition and applies the
result. `useLobbyJourney.ts` is the worked example.

Where the same vocabulary is needed on two sides of a boundary (lobby and
destination frame, browser and realtime server), declare it once in the shared
protocol module and import it on both sides instead of retyping the strings.

A machine that renders UI puts its state on its root element as
`data-machine="<name>" data-state="<state>"` (for example
`[data-machine="space-connection"][data-state="connected"]`), so browser
tests and agents wait on the state instead of guessing from text and timing.
Today: `lobby-journey` (the lobby surface), `space-connection`, `space-panel` (`none` when no panel is open),
`purchase`, `upload` and `frame-editor`.

## Index

| Machine                     | Definition                                                                                                      | States                                                                                                             | Owner of side effects                                                                                                           |
| --------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| Lobby travel journey        | `frontend/features/lobby/lobbyJourneyMachine.ts`                                                                | idle, loading, ready, entering, revealing, entered, returning, error                                               | `frontend/features/lobby/useLobbyJourney.ts`                                                                                    |
| Enter key owner             | `frontend/features/lobby/lobbyEnterKey.ts`                                                                      | lobby-chat, enter-world, party-chat, space-chat, none (while travelling)                                           | `frontend/features/lobby/Lobby.tsx`; the space's own chat: `frontend/components/_3DExhibit-v2/displyUI/DisplayScene.tsx`        |
| Lobby/destination handshake | `frontend/features/lobby/lobbyJourneyProtocol.ts`                                                               | host commands: enter, stage-reveal, reveal, dispose; destination messages: `LobbyDestinationMessage`               | host: `useLobbyJourney.ts`; destination: `frontend/utils/lobbyDestinationBridge.ts`                                             |
| Group trip status           | `multiplayer/protocol/lobby-groups.js` (types in `lobby-groups.d.ts`)                                           | inviting, preparing, gathering, travelling, complete, cancelled                                                    | server: `multiplayer/src/world/groups.ts`; client: `frontend/features/lobby/useLobbyGroupJourney.ts`                            |
| Lobby connection            | `frontend/features/lobby/LobbyConnection.ts`                                                                    | status: connecting, connected, offline; stop reason: replaced, removed; plus a typed connection phase              | the same class                                                                                                                  |
| Space panel                 | `frontend/components/_3DExhibit-v2/ui/ControlPanel/context/spacePanelMachine.ts`                                | one open panel, `""` for none: a control-panel tab (`PanelTab`) or the dock's emotes, more, search                 | `PanelProvider.tsx` beside it holds the value; focus and dismissal: `frontend/features/content-host/NativeExperienceChrome.tsx` |
| Space connection            | `frontend/components/_3DExhibit-v2/context/multiplayerConnection.ts`                                            | idle, connecting, connected, failed, lost; endings: removed, password-changed, inactive                            | `MultiplayerProvider.tsx` beside it; `lost` is reported by `hooks/useRoom.tsx`                                                  |
| VR menu                     | `frontend/components/_3DExhibit-v2/three/camera/controls/vrcontrols/vrMenuMachine.js`                           | hidden (counting a steady look down, head aiming only), icon, open, exit; plus what is pointed at and for how long | `vrcontrols/index.js` beside it, which aims, places the menu (`vrMenu.js`) and ends the session                                 |
| Artwork purchase            | `frontend/components/modals/ArtworkInfo/C/components/purchaseMachine.ts`                                        | idle, confirming, waiting (overlay closed, order still going), succeeded, failed                                   | `ArtworkContext.tsx` beside it (wallet, marketplace, analytics)                                                                 |
| Space upload deploy         | `frontend/features/spaces/create/components/DestinationSelector/Uploader/Modals/Loader/uploadMachine.ts`        | deploying, deployed, failed; each of three steps todo, progress, success, error                                    | the upload window, `Modals/Loader/index.tsx` beside it, which keeps what finished steps produced                                |
| World voice                 | `frontend/components/_3DExhibit-v2/context/hooks/voiceMachine.ts`                                               | disabled (remembering a request that expired or was withdrawn), pending, enabled                                   | `hooks/useVoice.tsx` beside it, which owns the provider and the request's two-minute timer                                      |
| Game loading                | `frontend/features/games/loading/gameLoading.ts`                                                                | loading (progress rises), drawn (first frame on the canvas, redraws update its size), failed                       | `GameLoadingCover.tsx` beside it, which owns the frame's messages and the cover                                                 |
| Editable game versions | `frontend/features/games/publish/gameVersions.ts` | Checked previews, branch heads, pinned history, promotion, rollback and explicit republication | `publishedGamesServer.ts` commits the change and snapshot together |
| Published game record       | `frontend/features/games/publish/publishedGames.ts` (`planBegin`, `planPublish`, `planUnpublish`)               | none, unlisted, listed (set by a person at Oncyber, never by a publish), unpublished                               | `publishedGamesServer.ts` beside it, which owns Firestore and the releases folder; called by `pages/api/_v2/gamePublish/`       |
| Starry Night house door     | `frontend/features/worldMods/worlds/thestarrynight_skydome/house/door.ts`                                       | closed, opening, open, closing (with how far it has swung)                                                         | `house/openHouse.ts` beside it, which owns the frames, measures the visitor's distance and turns the door                       |
| World script trial          | `frontend/features/world-scripts/trial.ts`                                                                      | opening, starting, running, passed, failed (the script's fault or the world's; closed is quiet)                    | `host.ts` beside it, which owns the sandboxed frame (`version.ts`), the silence watch and the swap                              |
| Studio frame editor         | `frontend/features/studio/EditWorldMenu/AddAsset/EditAsset/EditArtwork/ArtworkFrameColor/frameEditorMachine.ts` | none, classic (the old flat border, shown as Flat), framed, dragging (a slider held, saved on release)             | `ArtworkFramePicker.tsx` beside it, which applies the save, preview and border effects                                          |
| AI voice host | `frontend/features/ai-avatar/voice/voiceRules.ts` (`pickVoiceHost`) | no host, or one visitor: of the recent heartbeats, the one already running voices keeps the job, else the smallest session id with a mic on, else any | `voice/useAiVoice.ts` beside it, which sends the heartbeats, runs the voice sessions on the host and routes moves through it |

The group trip and the lobby connection have their vocabulary in one place but
not yet a single transition function.

A group trip always starts from the lobby: the server refuses a proposal from
someone inside a world. A visitor in a party who picks another world from inside
a hosted one is therefore brought back to the lobby first, where the trip is
proposed to the party as usual (`requestLobbyPartyTravel` in
`frontend/utils/lobbyDestinationBridge.ts`, received in `useLobbyJourney.ts`).
Travellers gather side by side facing the same way, one row up to six and two
rows beyond (`multiplayer/src/world/formation.ts`), so nobody stands behind
another in the travel animation.

What a visitor is told about a connection is one of three states everywhere:
`ConnectionState` in `frontend/ui/components/ConnectionStatus.tsx` (connecting,
connected, offline). The lobby, spaces and embedded worlds each map their own state
onto it and show it with that component.

## Adding one

-   Extract first with behaviour unchanged: the existing tests for the hook or
    class must pass untouched. Fix defects the extraction exposes in a separate
    change.
-   Keep per-frame code allocation-free: in the 3D engine a derived mode should
    be a number or a string, not a new object.
-   Add a row to the index above.
-   If it renders UI, put `data-machine` and `data-state` on its root element.
