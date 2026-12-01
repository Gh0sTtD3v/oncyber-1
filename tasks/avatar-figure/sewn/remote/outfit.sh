#!/bin/bash
# Makes a sewn outfit on the rented machine, start to finish:
#
#   RUNPOD_API_KEY=... sewn/remote/outfit.sh <outfit id> [layer ...]
#
# Rent a machine first (pod.py up) and give it back after (pod.py down).
# Builds the simulator there if it is not built, sends the figure's body
# with its arms lowered as the outfit says, drafts and drapes each garment
# (or only the layers named), fetches the drapes into out/sewn/ and writes
# frontend/public/models/clothes/<outfit id>.glb.
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
TOOL=$(cd "$HERE/../.." && pwd)
OUT=$TOOL/out/sewn
pod() { python3 "$HERE/pod.py" "$@"; }
# Runs a command there in the background and waits for the word that ends its log.
wait_for() { # <log> <word> <command>
    pod sh "(cd /work && nohup bash -c '$3' > $1 2>&1 < /dev/null &); echo -n" > /dev/null
    for _ in $(seq 1 150); do
        sleep 6
        pod sh "grep -q '$2' $1 && echo done" 2> /dev/null | grep -q done && return 0
    done
    echo "Timed out waiting for $1" >&2
    return 1
}
id=$1
shift
# An outfit that is another's cut in other colours has nothing to drape:
# it is made from that outfit's drapes, fetched when that one was made.
from=$(python3 -c "
import json
print(json.load(open('$TOOL/sewn/outfits.json'))['$id'].get('drapes', ''))")
if [ -n "$from" ]; then
    cd "$TOOL"
    npm run -s sewn -- wear "$id" "$OUT/$from" "$TOOL/../../frontend/public/models/clothes/$id.glb"
    exit
fi
read -r arms layers < <(python3 -c "
import json, sys
o = json.load(open('$TOOL/sewn/outfits.json'))['$id']
print(o['arms'], ' '.join(l['name'] for l in o['layers']))")

if ! pod sh 'test -f /work/.ready' > /dev/null 2>&1; then
    echo "Building the simulator (a few minutes, once per machine)"
    pod put "$HERE/setup.sh" /work/setup.sh > /dev/null
    wait_for /work/setup.log 'cuda:0\|rror' 'bash /work/setup.sh'
    pod sh 'test -f /work/.ready' || { pod sh 'tail -20 /work/setup.log'; exit 1; }
fi
for f in outfits.json gc/outfit.py gc/gen.py gc/drape.py gc/prep_body.py gc/design.yaml; do
    pod put "$TOOL/sewn/$f" "/work/gc/$(basename $f)" > /dev/null
done
# The body, and the one with no head that hoods are draped on.
for form in "" nohead; do
    body="body$arms$form"
    if ! pod sh "test -f /work/bodies$arms$form/figure.obj" > /dev/null 2>&1; then
        echo "Sending the body, arms lowered $arms degrees $form"
        [ -f "$OUT/$body/figure.obj" ] ||
            (cd "$TOOL" && npm run -s sewn -- body "$OUT/$body" 0.006 "$arms" $form > /dev/null)
        tar czf "$OUT/$body.tgz" -C "$OUT" "$body"
        pod put "$OUT/$body.tgz" "/work/$body.tgz" > /dev/null
        pod sh "cd /work && tar xzf $body.tgz && python3 gc/prep_body.py $body bodies$arms$form" 90
    fi
done
echo "Draping $id: $layers"
wait_for "/work/$id.log" OUTFIT-DONE \
    "GARMENTCODE=/work/GarmentCode python3 gc/outfit.py gc/outfits.json $id /work/bodies$arms /work/out $*"
pod sh "cut -c1-300 /work/$id.log"
for layer in $layers; do
    mkdir -p "$OUT/$id/$layer"
    for file in sim.obj sim_segmentation.txt; do
        pod get "/work/out/$id/$layer/${layer}_$file" "$OUT/$id/$layer/${layer}_$file" > /dev/null
    done
done
cd "$TOOL"
npm run -s sewn -- wear "$id" "$OUT/$id" "$TOOL/../../frontend/public/models/clothes/$id.glb"
