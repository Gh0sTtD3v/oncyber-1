# Credits

Paid features on Oncyber are spent in credits. One credit is one US cent.
The first to use them is the play tester ([games/playtest.md](games/playtest.md)):
runs in Oncyber's cloud and the AI reviewer. World scripts' AI calls are
the next ([world-scripts.md](world-scripts.md) counts them in a ledger of
their own today).

The rules are in `frontend/features/credits/ledger.ts` (pure, tested) and
run in Firestore transactions in `creditsServer.ts`, so requests made at
the same moment can't spend the same credits twice.

## How credits arrive: rails

Credits come in on a **rail** and are spent the same way whichever rail
brought them. A feature never asks how its credits were bought.

| Rail    | State   | How                                                                                   |
| ------- | ------- | ------------------------------------------------------------------------------------- |
| `grant` | working | Oncyber gives them: a site admin with the `playtest.grant` call, or `CREDITS_WELCOME` |
| `card`  | planned | A card payment; its payment id is the reference                                       |
| `usdc`  | planned | A USDC transfer; its transaction hash is the reference (below)                        |

Every arrival is one document, `creditArrivals/<rail>:<reference>`, so the
same payment is counted once however many times it is reported.

### USDC, when it comes

1. The site shows the account an address to pay (one per account, or one
   address with a memo).
2. A watcher, or the payer pasting the transaction hash, hands the site
   the hash. The site reads the transfer from the chain: the token is
   USDC, the recipient is ours, and it is confirmed.
3. `addCredits({ rail: "usdc", ref: <hash>, amount: usdcToCredits(units) })`.
   USDC has six decimals; `usdcToCredits` turns them into whole cents,
   rounding down. The hash as the reference makes the step safe to repeat.

Nothing else changes: holds, captures and every feature's prices stay as
they are.

## Spending: hold, then capture

```
credits/<account>     { balance, held }       available = balance - held
creditHolds/<id>      { amount, feature, ref, status: open | captured | released, cost }
```

1. **Hold** the price before the work starts. Refused with "This needs N
   credits; M are available." when there aren't enough.
2. **Capture** what the work cost when it finished, never more than was
   held; the rest is freed.
3. Or **release** the hold when the work couldn't happen.

A hold is settled once. `balance` never goes below zero.
