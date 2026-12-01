# Drafts and drapes every garment of an outfit, each on its own:
#
#   GARMENTCODE=<checkout> python outfit.py <outfits.json> <outfit id> <bodies dir> <work dir> [layer ...]
#
# Writes <work dir>/<outfit id>/<layer>/<layer>_sim.obj for each layer (or
# only those named), which `npm run sewn -- wear` makes the outfit from.
# A layer with "body": "nohead" is draped on <bodies dir>nohead.
import json, os, subprocess, sys
from pathlib import Path

here = Path(__file__).resolve().parent
spec, outfit_id, bodies, work = sys.argv[1:5]
only = sys.argv[5:]
outfit = json.load(open(spec))[outfit_id]
patterns = Path(work).resolve() / 'patterns' / outfit_id
drapes = Path(work).resolve() / outfit_id
text = lambda v: 'null' if v is None else json.dumps(v) if isinstance(v, bool) else str(v)
failed = []
for layer in outfit['layers']:
    name = layer['name']
    if only and name not in only:
        continue
    design = [f'{k}={text(v)}' for k, v in layer['design'].items()]
    sim = {'body_collision_thickness': 0.25, **layer.get('sim', {})}
    # A layer may be draped on another form of the body (a hood on the
    # one without a head): its bodies are beside the usual ones, their
    # folder's name ending in the form's.
    on = Path(str(Path(bodies).resolve()) + layer.get('body', ''))
    steps = [
        [sys.executable, str(here / 'gen.py'), str(here / 'design.yaml'),
         str(Path(bodies) / 'figure.yaml'), str(patterns), name, *design],
        [sys.executable, str(here / 'drape.py'), str(patterns / name),
         str(on), str(drapes),
         *[f'{k}={text(v)}' for k, v in sim.items()]],
    ]
    for step in steps:
        run = subprocess.run(step, cwd=os.environ['GARMENTCODE'], capture_output=True, text=True)
        lines = (run.stdout + run.stderr).replace('\r', '\n').split('\n')
        for line in lines:
            if line.startswith('{') or 'self-intersecting' in line or 'Error' in line:
                print(f'{name}: {line[:300]}', flush=True)
        if run.returncode:
            print(f'{name}: failed\n' + '\n'.join(lines[-15:]), flush=True)
            failed.append(name)
            break
print('OUTFIT-DONE', 'failed: ' + ', '.join(failed) if failed else '')
