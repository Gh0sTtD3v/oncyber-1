#!/usr/bin/env python3
"""Drives one rented GPU machine on RunPod, over HTTPS alone.

Needs RUNPOD_API_KEY in the environment (a key with access to
api.runpod.io/graphql). What is rented, and the token its control server
answers to, are kept in ../../out/pod.json (or $POD_STATE).

  pod.py gpus                      prices and stock
  pod.py up [gpu type id]          rent one and start the control server
  pod.py status                    what is rented and what it costs
  pod.py sh '<command>' [timeout]  run a command there
  pod.py put <local> <remote>      send a file
  pod.py get <remote> <local>      fetch a file
  pod.py down                      give the machine back
"""
import base64, json, os, secrets, sys, time, urllib.request, urllib.error
from urllib.parse import quote
HERE = os.path.dirname(os.path.abspath(__file__))
KEY = os.environ.get('RUNPOD_API_KEY', '')
STATE = os.environ.get('POD_STATE') or os.path.join(HERE, '../../out/pod.json')
IMAGE = 'runpod/pytorch:2.1.0-py3.10-cuda11.8.0-devel-ubuntu22.04'

def gql(query):
    if not KEY:
        sys.exit('Set RUNPOD_API_KEY')
    req = urllib.request.Request(
        'https://api.runpod.io/graphql', json.dumps({'query': query}).encode(),
        {'content-type': 'application/json', 'Authorization': 'Bearer ' + KEY,
         'User-Agent': 'curl/8.5.0'})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            d = json.load(r)
    except urllib.error.HTTPError as e:
        sys.exit(f'API answered {e.code}: {e.read()[:300]!r}')
    if d.get('errors'):
        sys.exit('API error: ' + json.dumps(d['errors'])[:800])
    return d['data']

def state():
    return json.load(open(STATE)) if os.path.exists(STATE) else None

def call(method, path, data=None, timeout=100):
    s = state()
    if not s:
        sys.exit('Nothing rented: pod.py up')
    req = urllib.request.Request(
        f"https://{s['id']}-8000.proxy.runpod.net{path}", data,
        {'X-Token': s['token'], 'User-Agent': 'curl/8.5.0'}, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()

def sh(cmd, timeout=80):
    out = json.loads(call('POST', f'/exec?timeout={timeout}', cmd.encode(), timeout + 15))
    return out['code'], out['out']

cmd = sys.argv[1]
if cmd == 'gpus':
    d = gql('{ gpuTypes { id memoryInGb secureCloud communityCloud lowestPrice(input:{gpuCount:1}) { uninterruptablePrice stockStatus } } }')
    rows = [(g['lowestPrice']['uninterruptablePrice'] or 99, g['id'], g['memoryInGb'], g['lowestPrice']['stockStatus']) for g in d['gpuTypes'] if g['lowestPrice']]
    for r in sorted(rows):
        print(f'${r[0]:<6} {r[1]:<34} {r[2]:>3} GB  {r[3]}')
elif cmd == 'up':
    if state():
        sys.exit('already have one: ' + state()['id'])
    gpu = sys.argv[2] if len(sys.argv) > 2 else 'NVIDIA GeForce RTX 4090'
    token = secrets.token_urlsafe(24)
    server = base64.b64encode(open(os.path.join(HERE, 'server.py'), 'rb').read()).decode()
    args = f"bash -c 'echo {server} | base64 -d > /server.py; python3 /server.py'"
    q = '''mutation { podFindAndDeployOnDemand(input: {
        cloudType: ALL, gpuCount: 1, volumeInGb: 0, containerDiskInGb: 40,
        minVcpuCount: 4, minMemoryInGb: 16, gpuTypeId: %s, name: "cloth-drape",
        imageName: %s, dockerArgs: %s, ports: "8000/http",
        env: [{ key: "POD_TOKEN", value: %s }]
    }) { id costPerHr machine { gpuDisplayName } } }''' % tuple(json.dumps(x) for x in (gpu, IMAGE, args, token))
    pod = gql(q)['podFindAndDeployOnDemand']
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    old = os.umask(0o077)
    json.dump({'id': pod['id'], 'token': token, 'cost': pod['costPerHr'], 'started': time.time()}, open(STATE, 'w'))
    os.umask(old)
    print('rented', pod['id'], pod['machine'], '$%s/h' % pod['costPerHr'])
    for i in range(90):
        try:
            if call('GET', '/ping', timeout=15) == b'ok':
                print('up after', i * 10, 's')
                break
        except Exception as e:
            last = e
        time.sleep(10)
    else:
        print('not answering yet:', last)
elif cmd == 'status':
    d = gql('{ myself { clientBalance currentSpendPerHr pods { id name desiredStatus costPerHr runtime { uptimeInSeconds } } } }')['myself']
    print(json.dumps(d, indent=1))
elif cmd == 'sh':
    code, out = sh(sys.argv[2], float(sys.argv[3]) if len(sys.argv) > 3 else 80)
    print(out, end='')
    sys.exit(0 if code == 0 else 1)
elif cmd == 'put':
    print(call('PUT', '/file?path=' + quote(sys.argv[3]), open(sys.argv[2], 'rb').read()).decode(), 'bytes')
elif cmd == 'get':
    data = call('GET', '/file?path=' + quote(sys.argv[2]))
    open(sys.argv[3], 'wb').write(data)
    print(len(data), 'bytes')
elif cmd == 'down':
    s = state()
    gql('mutation { podTerminate(input: { podId: %s }) }' % json.dumps(s['id']))
    os.remove(STATE)
    print('returned', s['id'], 'after %.0f min' % ((time.time() - s['started']) / 60))
