# Drafts a garment's sewing pattern for a body: gen.py <design.yaml> <body.yaml> <out dir> <name>
import sys, yaml, shutil
from pathlib import Path
import os; sys.path.insert(0, os.environ.get('GARMENTCODE', '/tmp/claude-0/gc/GarmentCode'))
from assets.garment_programs.meta_garment import MetaGarment
from assets.bodies.body_params import BodyParameters
design, body_yaml, out, name = sys.argv[1:5]
body = BodyParameters(body_yaml)
d = yaml.safe_load(open(design))['design']
g = MetaGarment(name, body, d)
pattern = g.assembly()
if g.is_self_intersecting(): print('self-intersecting!')
folder = pattern.serialize(Path(out), tag='', to_subfolder=True, with_3d=False, with_text=False, view_ids=False, with_printable=True)
body.save(folder)
shutil.copy(design, folder)
print(folder)
