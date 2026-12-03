# Windward Fair

## Game

Walk a seaside fairground and choose a station. Ribbon Run ends at the finish or the time limit. Bell Bash and Kite Catch end when their clocks run out. The highest score wins.

## Players

One visitor can practice every game. A party competes on the same course, bell sequence or set of falling kites. The party host starts a shared round.

## Formats

Two visitors can duel. A party of three to eight can play a festival round. Six compete at once. A late arrival or extra visitor can watch until the next start. Anyone in the party may also play solo. If the host leaves, the remaining players resume from the last shared snapshot.

## Arrival

The visitor arrives in a walkable plaza. Three ticket booths face the promenade. Walk to a booth or choose a ticket on screen. Returning from the scoreboard brings the party back to the plaza.

## Devices

Move with WASD, arrow keys, the touch stick or the gamepad's left stick. Space, the Action button and gamepad A jump, strike or dash according to the game. E, Go and gamepad X choose the current ticket. Backspace and gamepad B return. The HUD respects the page's safe areas and leaves the touch controls reachable.

## Kits

The game uses Oncyber's runtime, page, device, audio, party and avatar interfaces. Visitors with an avatar keep it. A procedural sailor stands in for a missing avatar. Fairground scenery, animal rigs and minigame actions are generated from code.

## Sound and pausing

The host controls the game's audio output. A solo session can suspend. Shared rounds keep moving while one player is away. The host page owns loading and the game reports preparation progress.

## Leaving and results

A finished round shows its standings. A player can replay or return to the plaza. Native travel handles departure to Oncyber. Finished matches use the runtime's results service.

## Saved data

Nothing.

## Inspect

The native harness reads `screen`, `position` and `arrival` to observe the visitor's place in the game and how they arrived. It also inspects the game clock, phase and the local score.

## Bot

The scenario drives the declared actions through arrival and into a round. The round bot navigates and uses the game's primary action. Separate deterministic tests run full rounds with multiple inputs.
