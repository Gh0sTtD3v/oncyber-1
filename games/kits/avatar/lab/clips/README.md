# Generated clips for the ateliers

`/ateliers.html` reads `manifest.json` from this folder when it is there.
The clips themselves are not committed; put Kimodo `.npz` files here (the
raw output: `posed_joints`, `global_rot_mats`, `foot_contacts`).

```json
{
    "clips": [
        {
            "id": "delivA2_00",
            "file": "delivA2_00.npz",
            "atelier": "bowling",
            "role": "delivery"
        },
        {
            "id": "serve_00",
            "file": "serve_00.npz",
            "atelier": "tennis",
            "role": "shot"
        },
        { "id": "celebrate_00", "file": "celebrate_00.npz" }
    ]
}
```

-   `atelier: "bowling"`, `role: "delivery"`: a delivery from a standing
    start. It appears in the Bowling atelier's "Move" list.
-   `atelier: "tennis"`, `role: "shot"`: a serve or a ground stroke, for the
    Racket shots atelier.
-   Every clip, with or without an atelier, stands in the Made moves
    atelier with what the kit's checks say about it.

The page finds each move's moments itself: the top of the wind-up is the
right hand furthest behind the hips, the release (or impact) is the hand at
its fastest after that, and a serve's toss leaves the left hand at its
highest before that.

When the maker knows a moment (a stroke made from footage has its contact
frame), say it in seconds and the page uses it instead:
`"moments": { "top": 1.1, "release": 1.57 }`. A clip that fails the shake
check as made is played through `smoothKimodo`, and its report is the
cleaned clip's.
