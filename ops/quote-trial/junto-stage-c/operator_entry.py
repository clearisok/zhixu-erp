#!/usr/bin/python3 -I
"""Immutable sudo entry. Lock, recover interrupted update, verify, dispatch."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

BASE = Path('/var/lib/weaveops-stagec-20261204')
ACTIONS = ('status', 'freeze-backup-seal', 'proof', 'handoff',
           'rollback-prepare', 'rollback-release', 'revoke')


def main():
    if os.geteuid() != 0 or len(sys.argv) != 2 or sys.argv[1] not in ACTIONS:
        raise RuntimeError('unapproved_identity_action_or_arguments')
    os.umask(0o077)
    os.environ.clear(); os.environ.update({'PATH':'/usr/sbin:/usr/bin:/sbin:/bin','HOME':'/root','LANG':'C.UTF-8'})
    # The updater is immutable and root-owned; never import the upload directory.
    import importlib.util
    verifier = Path('/usr/local/sbin/weaveops-stagec-update')
    for p in (BASE, verifier, BASE/'trust.json', Path(__file__)):
        st=p.lstat()
        if p.is_symlink() or st.st_uid != 0 or st.st_mode & 0o022: raise RuntimeError('unsafe_entry_dependency')
    trust=json.loads((BASE/'trust.json').read_bytes())
    if hashlib.sha256(verifier.read_bytes()).hexdigest()!=trust['verifierSha256']: raise RuntimeError('verifier_changed')
    spec=importlib.util.spec_from_file_location('fixed_verifier',verifier)
    # Extensionless executable: explicit standard-library source loader.
    from importlib.machinery import SourceFileLoader
    spec=importlib.util.spec_from_loader('fixed_verifier',SourceFileLoader('fixed_verifier',str(verifier)))
    updater=importlib.util.module_from_spec(spec);spec.loader.exec_module(updater)
    with (BASE/'operation.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        updater.recover()
        active=updater.loads((BASE/'active.json').read_bytes())
        ident=active['manifestSha256']
        updater.require(isinstance(ident,str) and re.fullmatch('[a-f0-9]{64}',ident),'invalid_generation')
        dest=BASE/'generations'/ident
        for p in (dest,dest/'installed.json',dest/'tools',dest/'runtime'): updater.protected(p)
        conf=updater.loads((dest/'installed.json').read_bytes())
        updater.require(set(conf['files'])==updater.FILES,'generation_allowlist')
        for name,digest in conf['files'].items():
            p=dest/name;updater.protected(p)
            updater.require(updater.sha(p.read_bytes())==digest,'generation_file_changed')
        # Proof stdin must remain attached; never capture user credentials here.
        env={**updater.ENV,'STAGEC_ENTRY_LOCKED':'1'}
        code='import runpy;runpy.run_path('+repr(str(dest/'tools/sudo_operator.py'))+",run_name='__main__')"
        return subprocess.run(['/usr/bin/python3','-I','-B','-c',code,sys.argv[1]],
            env=env,cwd=BASE).returncode


if __name__=='__main__':
    try: raise SystemExit(main())
    except Exception as e:
        print(json.dumps({'state':'DENIED_NO_ACTION','code':str(e) if isinstance(e,RuntimeError) else type(e).__name__}))
        raise SystemExit(64)
