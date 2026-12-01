# Drafts a garment's sewing pattern for a body:
#
#   GARMENTCODE=<checkout> python gen.py <design.yaml> <body.yaml> <out dir> <name> [path=value ...]
#
# path=value pairs change the design without editing it, by the path of a
# parameter in the file: pants.length=0.68 collar.component.style=Turtle
import os, sys, yaml, shutil
from pathlib import Path
# GARMENTCODE: a checkout of github.com/maria-korosteleva/GarmentCode
sys.path.insert(0, os.environ['GARMENTCODE'])
from assets.garment_programs.meta_garment import MetaGarment
from assets.bodies.body_params import BodyParameters
design, body_yaml, out, name = sys.argv[1:5]
body = BodyParameters(body_yaml)
d = yaml.safe_load(open(design))['design']
for change in sys.argv[5:]:
    at, value = change.split('=', 1)
    node = d
    for key in at.split('.'):
        node = node[key]
    node['v'] = yaml.safe_load(value)
g = MetaGarment(name, body, d)
pattern = g.assembly()
if g.is_self_intersecting(): print('self-intersecting!')
folder = pattern.serialize(Path(out), tag='', to_subfolder=True, with_3d=False, with_text=False, view_ids=False, with_printable=True)
body.save(folder)
yaml.safe_dump({'design': d}, open(Path(folder) / 'design.yaml', 'w'))
print(folder)
