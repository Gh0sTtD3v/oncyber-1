# Drapes a drafted pattern on a body with GarmentCode's cloth simulator:
#
#   GARMENTCODE=<checkout> python drape.py <pattern dir> <bodies dir> <out dir> [key=value ...]
#
# <pattern dir> is what gen.py wrote (<name>_specification.json inside a
# folder called <name>); <bodies dir> is what prep_body.py wrote. Settings
# start from GarmentCode's default_sim_props.yaml; key=value pairs replace
# any of its sim settings by name wherever it sits (config, material or
# options), for example body_collision_thickness=0.4 max_sim_time=900;
# fall_back=60 fall_back_frames=200 are this script's own (see below).
# Writes <out dir>/<name>/<name>_sim.obj, in the simulator's centimetres.
#
# The simulator's own pictures are skipped: they need a display driver the
# machines this runs on don't have, and the drape is looked at in the app's
# own renderer.
import json, os, sys, time, types
from pathlib import Path

GC = Path(os.environ['GARMENTCODE']).resolve()
pattern, bodies, out = (Path(p).resolve() for p in sys.argv[1:4])
overrides = dict(a.split('=', 1) for a in sys.argv[4:])
name = pattern.name
# Two settings of this script's own, not the simulator's: for the first
# `fall_back_frames` frames, gravity leans `fall_back` degrees toward the
# figure's back. A hood draped with no head under it otherwise drops
# straight down into where the head will be; leaned back it slides off
# behind, and stays on the back when gravity is upright again.
fall_back = float(overrides.pop('fall_back', 0))
fall_back_frames = int(overrides.pop('fall_back_frames', 0))

# The simulator finds its bodies and settings through ./system.json.
os.chdir(GC)
sys.path.insert(0, str(GC))
Path('system.json').write_text(json.dumps({
    'output': str(out), 'datasets_path': '', 'datasets_sim': '',
    'sim_configs_path': './assets/Sim_props',
    'bodies_default_path': str(bodies), 'body_samples_path': '',
}))

stub = types.ModuleType('pygarment.meshgen.render.pythonrender')
stub.render_images = lambda *a, **k: None
sys.modules['pygarment.meshgen.render.pythonrender'] = stub

import numpy as np
import yaml
import warp as wp
import pygarment.data_config as data_config
from pygarment.meshgen.boxmeshgen import BoxMesh
from pygarment.meshgen.garment import Cloth
from pygarment.meshgen.simulation import run_sim
from pygarment.meshgen.sim_config import PathCofig

# On a CPU the simulator hands back its own buffer as "this frame's
# vertices", so last frame's are the same array and nothing ever seems to
# move: keep a copy.
_run = Cloth.run_frame
def run_frame(self):
    _run(self)
    self.current_verts = np.array(self.current_verts)
    # The simulator turns gravity on (straight down) at one frame; from
    # then on it is ours to lean, and to stand up again.
    if fall_back and self.frame > self.zero_gravity_steps:
        lean = np.radians(fall_back if self.frame < fall_back_frames else 0)
        self.model.gravity = np.array(
            (0.0, -9.81 * np.cos(lean), -9.81 * np.sin(lean)))
Cloth.run_frame = run_frame

props = data_config.Properties('./assets/Sim_props/default_sim_props.yaml')
sim = props['sim']['config']
def put(key, text):
    value = yaml.safe_load(text)
    for section in (sim, sim['material'], sim['options']):
        if key in section:
            section[key] = value
            return
    sim[key] = value
for key, text in overrides.items():
    put(key, text)
props.set_section_stats(
    'sim', fails={}, sim_time={}, spf={}, fin_frame={},
    body_collisions={}, self_collisions={})
props.set_section_stats('render', render_time={})

paths = PathCofig(
    in_element_path=pattern, out_path=str(out), in_name=name,
    body_name='figure', smpl_body=False, add_timestamp=False)
start = time.time()
mesh = BoxMesh(paths.in_g_spec, sim['resolution_scale'])
mesh.load()
mesh.serialize(paths, store_panels=False,
               uv_config=props['render']['config']['uv_texture'])
print(f'meshed {name}: {len(mesh.vertices)} vertices in '
      f'{time.time() - start:.1f} s, on {wp.get_device()}', flush=True)
props.serialize(paths.element_sim_props)
run_sim(mesh.name, props, paths, save_v_norms=False, store_usd=False,
        optimize_storage=False, verbose=False)
props.serialize(paths.element_sim_props)
stats = props['sim']['stats']
print(json.dumps({
    'device': str(wp.get_device()),
    'frames': stats['fin_frame'].get(name),
    'seconds': round(stats['sim_time'].get(name, 0), 1),
    'body_collisions': stats['body_collisions'].get(name),
    'self_collisions': stats['self_collisions'].get(name),
    'fails': {k: v for k, v in stats['fails'].items() if v},
    'out': str(paths.g_sim),
}))
