# Keeps the largest piece of an exported body and its limb labels:
# prep_body.py <export dir> <bodies dir>
import sys, json, shutil, numpy as np, trimesh
from scipy.spatial import cKDTree
src, dst = sys.argv[1:3]
V=[];F=[]
for l in open(f'{src}/figure.obj'):
    if l.startswith('v '): V.append([float(x) for x in l.split()[1:]])
    elif l.startswith('f '): F.append([int(x)-1 for x in l.split()[1:]])
V=np.array(V);F=np.array(F)
seg=json.load(open(f'{src}/figure_segmentation.json'))
lab=np.empty(len(V),dtype=object)
for k,v in seg.items(): lab[v]=k
big=max(trimesh.Trimesh(V,F,process=True).split(only_watertight=False),key=lambda p:len(p.faces))
_,i=cKDTree(V).query(big.vertices)
newseg={k:[] for k in seg}
for n,o in enumerate(i): newseg[lab[o]].append(int(n))
import os; os.makedirs(dst,exist_ok=True)
big.export(f'{dst}/figure.obj')
json.dump(newseg,open(f'{dst}/ggg_body_segmentation.json','w'))
shutil.copy(f'{src}/figure.yaml',f'{dst}/figure.yaml')
print(big.faces.shape, {k:len(v) for k,v in newseg.items()})
