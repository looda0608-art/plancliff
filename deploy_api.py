#!/usr/bin/env python3
"""Publish the PlanCliff folder to GitHub over the REST API.

    GITHUB_PAT=... python3 deploy_api.py "commit message"

Used because the sandbox's git-over-HTTPS credential path is refused for this
repository while the REST API accepts the same token. Pushes a full snapshot:
every file under this folder (except .git, __pycache__) becomes a blob, one tree
is built with base_tree = the current head (or empty on the first push), and the
main ref is fast-forwarded to the new commit.
"""
import base64
import json
import os
import sys
import urllib.error
import urllib.request

OWNER, REPO, BR = 'looda0608-art', 'plancliff', 'main'
API = f'https://api.github.com/repos/{OWNER}/{REPO}'
H = {
    'Authorization': f"Bearer {os.environ['GITHUB_PAT']}",
    'Accept': 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'User-Agent': 'pickle-deploy',
}
ROOT = os.path.dirname(os.path.abspath(__file__))
SKIP_DIRS = {'.git', '__pycache__', '.idea'}
SKIP_FILES = {'.DS_Store'}


def call(method, url, payload=None):
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers=H)
    try:
        with urllib.request.urlopen(req) as r:
            body = r.read()
            return r.status, (json.loads(body) if body else {})
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()[:400]


def files():
    for dirpath, dirs, names in os.walk(ROOT):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
        for n in names:
            if n in SKIP_FILES:
                continue
            full = os.path.join(dirpath, n)
            yield full, os.path.relpath(full, ROOT).replace(os.sep, '/')


message = sys.argv[1] if len(sys.argv) > 1 else 'deploy: PlanCliff'

st, head = call('GET', f'{API}/git/ref/heads/{BR}')
base = head['object']['sha'] if st == 200 else None
print('base ref:', base[:8] if base else '(new branch)')

entries = []
for full, rel in sorted(files(), key=lambda x: x[1]):
    with open(full, 'rb') as f:
        content = base64.b64encode(f.read()).decode()
    st, blob = call('POST', f'{API}/git/blobs', {'content': content, 'encoding': 'base64'})
    if st not in (200, 201):
        print('BLOB ERR', rel, st, blob)
        sys.exit(1)
    mode = '100755' if full.endswith('.py') or full.endswith('.sh') else '100644'
    entries.append({'path': rel, 'mode': mode, 'type': 'blob', 'sha': blob['sha']})
    print('  blob', rel)

tree_payload = {'tree': entries}
if base:
    tree_payload['base_tree'] = base
st, tree = call('POST', f'{API}/git/trees', tree_payload)
if st not in (200, 201):
    print('TREE ERR', st, tree)
    sys.exit(1)

commit_payload = {'message': message, 'tree': tree['sha']}
if base:
    commit_payload['parents'] = [base]
st, commit = call('POST', f'{API}/git/commits', commit_payload)
if st not in (200, 201):
    print('COMMIT ERR', st, commit)
    sys.exit(1)

if base:
    st, ref = call('PATCH', f'{API}/git/refs/heads/{BR}', {'sha': commit['sha'], 'force': False})
else:
    st, ref = call('POST', f'{API}/git/refs', {'ref': f'refs/heads/{BR}', 'sha': commit['sha']})
print('pushed', commit['sha'][:8], 'files:', len(entries), '->', st)
