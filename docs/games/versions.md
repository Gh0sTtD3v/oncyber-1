# Game versions

This implementation is for a host and CLI running this change together.
It has no dependency on GitHub. It tracks one registered game's source,
checked previews and live version. It doesn't run a public Git server.
Use the CLI in this checkout (`node /path/to/games/cli/bin/oncyber.mjs`)
where the examples say `oncyber`. Choose the same site for all agents.

## Start from a known build

1. Start with a registered game, its source, the game owner's login and the
   original `.oncyber/published.json`. Verify `oncyber versions --json`
   against that release. For a first import with no receipt, pass
   `--base <exact-live-release-hash>` on the first push after comparing your
   source with that build. This checks the live pointer, not source equivalence.
2. Run `oncyber push --dry-run` offline and review the paths, including
   configuration, art and SDK files. Check for credentials yourself. The
   common filename and content checks cannot recognize every secret.
3. Run `oncyber push -m "Initial editable source"` to create main's first
   editable version. The previous live build remains v1, without source.
   The first push opts the game into guarded publishing on this server.
   Work from this editable version before starting concurrent changes.
4. Check the version link and `My games → Versions`. Preview links are
   playable by anyone who can open the link while the build is retained
   and the game is published. Preview sessions skip the live room, remote
   saves, recorded results, live editing and checkout. Source pull and
   history changes are for the authorized owner only.
5. Use `oncyber promote v2` or confirm **Make live** for the reviewed tip.
   New visits follow the live release after the existing short registry
   cache expires. Open visits keep their running build.

For a nested game with shared inputs above its package, add `--root ..` to
dry runs, pushes, merges and syncs. Root selection is explicit each time.
The CLI takes a defined set of game paths and sibling inputs, including
src, art, scripts and tests. See `games/cli/lib/gameSource.mjs` for the list.
Dot files, dependency trees and build output stay out. Additional paths or
an omitted external asset need review before relying on a restore.
A game needs a stable `package.json` value for `oncyber.id`.

## Two agents, one world

Give each agent a separate directory and a common editable starting point.
They operate with the owner's existing authorization. There are no new
collaborator identities or per-agent permissions.

```sh
oncyber pull my-game --branch main --into flowers
oncyber pull my-game --branch main --into music
```

Each agent can work on main or run `oncyber branch flowers` in its copy.
After editing, review the dry run and push a preview. Every push builds,
checks and verifies that the selected source stayed stable. Existing games
without version history still use the ordinary publish path.

-   **Same branch.** The first push advances the branch. A stale writer is
    refused before upload or in the final transaction if another push landed
    in between. Run `oncyber sync --into ../review` in the stale copy to replay
    only its local changes on the new tip. Review and push from the new copy.
-   **Different branches.** In the receiving checkout run
    `oncyber merge flowers --into ../review`. To include the current live
    version use `oncyber merge live`. A promotion requires a branch tip whose
    recorded history includes today's live version. Branches don't move when
    the live version changes. Merge the result back to main to keep it current.
-   **Conflicts.** Three-way comparison handles independent files. Local
    `git merge-file` can combine non-overlapping text edits up to 1 MiB.
    A conflict names the paths and stops before writing a result. Pull the
    other version separately, reconcile by hand, then retry. A missing common
    source, such as an expired base, requires manual reconciliation from
    retained copies. Use `--allow-delete` only after reviewing intended removals.
-   **Recovery.** `oncyber pull my-game --revision v3 --into old` restores a
    new directory without running its scripts. Branch before editing an old
    revision. `oncyber rollback v3` deliberately restores a previous live
    version, including its entry and save declarations. Stored player values
    are unchanged. Review save compatibility first. `republish` is an explicit
    return from takedown to unlisted visibility. Promotion and republication
    require a WebGPU check. If all versions predate that check, push a new
    build on a branch first. The game and its previews stay offline until
    you explicitly republish the checked version.

The checks protect cooperating writers. The server verifies build files
and ancestry but does not run the source to prove a declared merge or SDK
integration is correct. Review the built result before promotion.

## One park across dev and dev-commerce

Use one shared publishing registry and one promoted build for both hosts.
Update every writer first. Older servers can still perform a whole-game
publish and erase version metadata. Choose one canonical publishing site
for CLI state. Separate Firebase projects do not synchronize automatically.

The park's game.json declares `"hostFeatures": ["commerce", "moments"]`.
After migration, both pages load the same registered build. The ordinary
host keeps the free bottle and no N prompt. The commerce host advertises
its catalogue and postcard service. The SDK accepts matching prices from
its own parent and checks the origin. The page retains account, wallet,
gesture, price, recipient, receipt and network checks. A feature declaration
does not grant payment authority. Historical preview links cannot charge.
Promotion refuses the loss of a live feature declaration. A deliberate
rollback can return to the old build. Test both hosts after changing the SDK.

To prepare a clean first import from the existing commerce fixture, run
`node scripts/games/fixtures/luna-moments/shared.mjs <prepared> <original> <new-folder>`.
The two inputs are outer park directories. It verifies the pinned SDK
archive, replaces the branch check with host discovery, restores a fresh
project and compares source hashes. It doesn't install or publish. Compare
the prepared source with the latest common park before seeding history.
Once the shared version is verified on both frontends, a future dev-commerce
build with `LUNA_SHARED_BUILD=1` skips the legacy delta download and its URL
rewrites. Keep the legacy path during the rollback window. Removing the
overlay does not remove account or network checks for the testnet pilot.

## Host operations and limits

-   Firestore holds version metadata on the published game and private
    snapshot descriptors under `gameVersionData`. Restrict these collections
    and pending uploads to the server. Set server-only `GAMES_SOURCE_BUCKET`
    to a separate private Google Cloud Storage bucket. Review public access
    prevention, IAM, quota and retention before enabling the feature. A
    local site uses its private source directory. Pinata mode is unsupported.
-   Existing release checks and daily quotas still apply. A source snapshot
    supports up to 2,400 files, 64 MiB and 192 chunks of at most 384 KiB
    including the manifest. The first limit reached applies. Unchanged chunks
    are reused within a game. Both the host and CLI check SHA-256. A playable
    build still uses the existing release upload and storage path.
-   Keep 20 revision records per game, up to 10 branch names and 5 pins.
    Live, tips and pins survive rotation. Use `pin`, `unpin` and `drop`
    to manage them. Pin long-lived merge bases before they age out.
    Removed records do not clean up underlying objects. Plan a reference-aware
    cleanup job including in-flight uploads before broad rollout. Never delete
    chunks by age alone. Storage, requests and transfer can incur costs.
