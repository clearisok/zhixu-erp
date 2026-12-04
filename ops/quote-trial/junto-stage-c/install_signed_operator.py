"""One authenticated, hash-pinned upgrade of the existing restricted operator.

No service stops, backups, HBA/ACL changes or maintenance operations. All upload
bytes are read and checked before writing root files. Keeps old install evidence.
"""
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import types

BASE=Path('/var/lib/weaveops-stagec-20261204')
UPLOAD=Path('/home/jackson/weaveops-stagec-20261204/signed-install')
ENTRY=Path('/usr/local/sbin/weaveops-stagec-operator')
UPDATER=Path('/usr/local/sbin/weaveops-stagec-update')
SUDOERS=Path('/etc/sudoers.d/weaveops-stagec-20261204')
ENV={'PATH':'/usr/sbin:/usr/bin:/sbin:/bin','HOME':'/root','LANG':'C.UTF-8'}


def require(ok,code):
    if not ok: raise RuntimeError(code)


def sha(data): return hashlib.sha256(data).hexdigest()


def read(path):
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW)
    try:
        st=os.fstat(fd);require(stat.S_ISREG(st.st_mode) and st.st_size<=4_000_000,'invalid_file')
        with os.fdopen(fd,'rb',closefd=False) as f:return f.read()
    finally:os.close(fd)


def replace(path,data,mode=0o600):
    temp=path.with_name(path.name+'.install-next')
    with temp.open('xb') as f:
        os.chmod(temp,mode);f.write(data);f.flush();os.fsync(f.fileno())
    os.replace(temp,path)


def sudoers_text():
    actions=('status','freeze-backup-seal','proof','handoff','rollback-prepare','rollback-release','revoke')
    return '# Temporary signed WeaveOps Stage C operator; exact actions, no argument wildcards.\n'+\
        'jackson weaveops-server=(root) NOPASSWD: NOSETENV: '+', '.join(ENTRY.as_posix()+' '+a for a in actions)+', '+UPDATER.as_posix()+' apply\n'


def install(expected):
    require(os.geteuid()==0,'root_required')
    os.umask(0o077);os.environ.clear();os.environ.update(ENV)
    require(subprocess.check_output(['/usr/bin/hostname'],env=ENV).strip()==b'weaveops-server','wrong_host')
    raw=read(UPLOAD/'install-manifest.json');require(sha(raw)==expected,'install_manifest_changed')
    m=json.loads(raw);require(set(m['files'])=={'signed_update.py','operator_entry.py','signing-public.pem','update.json'},'install_allowlist')
    data={n:read(UPLOAD/n) for n in m['files']}
    require(all(sha(d)==m['files'][n] for n,d in data.items()),'install_payload_changed')
    for p in (Path('/var'),Path('/var/lib'),BASE,ENTRY,ENTRY.parent,SUDOERS,SUDOERS.parent):
        st=p.lstat();require(st.st_uid==0 and not p.is_symlink() and not st.st_mode&0o022,'unsafe_existing_install')
    require(not any((BASE/n).exists() for n in ('trust.json','active.json','generations'))
            and not UPDATER.exists(),'signed_install_already_present')
    old=json.loads(read(BASE/'installed.json'))
    require(sha(read(ENTRY))==old['wrapperSha256'] and SUDOERS.read_text()==old['sudoers'],'existing_receipt_changed')
    require(all(sha(read(BASE/n))==d for n,d in old['files'].items()),'existing_files_changed')
    require(json.loads(read(Path('/data/weaveops-stagec-20261203/hold.json')))['phase']==
            'ABORTED_OLD_ENTRY_RESTORED_VERIFY_EXTERNAL','source_not_restored')
    require(dt.datetime.now(dt.timezone.utc)<dt.datetime.fromisoformat(old['expiresAt']),'existing_grant_expired')
    rule=sudoers_text();candidate=BASE/'signed-sudoers.candidate'
    candidate.write_text(rule);os.chmod(candidate,0o600)
    require(subprocess.run(['/usr/sbin/visudo','-cf',str(candidate)],capture_output=True,env=ENV).returncode==0,'visudo_candidate')
    # Freeze the complete trusted code in memory; never import user-writable code.
    verifier=types.ModuleType('fixed_update');verifier.__file__=str(UPDATER)
    exec(compile(data['signed_update.py'],str(UPDATER),'exec'),verifier.__dict__)
    trust={'expiresAt':old['expiresAt'],'planSha256':old['planSha256'],
        'wrapperSha256':sha(data['operator_entry.py']),'sudoers':rule,
        'verifierSha256':sha(data['signed_update.py']),'publicKeySha256':sha(data['signing-public.pem']),
        'immutableFiles':{n:d for n,d in old['files'].items() if n=='tools/plan.private.json' or n.startswith('runtime/')}}
    saved=BASE/('before-signed-install-'+str(__import__('time').time_ns()));saved.mkdir(mode=0o700)
    for name,path in (('entry',ENTRY),('installed.json',BASE/'installed.json'),('sudoers',SUDOERS)):
        verifier.write(saved/name,read(path))
    import fcntl
    with (BASE/'operation.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        verifier.write(BASE/'signing-public.pem',data['signing-public.pem'])
        verifier.write(BASE/'trust.json',json.dumps(trust,sort_keys=True).encode())
        (BASE/'generations').mkdir(mode=0o700)
        current={'sequence':0,'manifestSha256':m['previous']}
        # Verify detached signature, immutable plan/runtime, complete dependencies
        # BEFORE replacing the original operator or granting the updater.
        verifier.decode(data['update.json'],trust,current)
        replace(ENTRY,data['operator_entry.py'],0o700)
        replace(UPDATER,data['signed_update.py'],0o700)
        try:
            active=verifier.activate(data['update.json'],trust,current,verifier.check_generation)
            replace(SUDOERS,rule.encode(),0o440)
            require(subprocess.run(['/usr/sbin/visudo','-c'],capture_output=True,env=ENV).returncode==0,'visudo_global')
            installed=read(BASE/'generations'/active['manifestSha256']/'installed.json')
            replace(BASE/'installed.json',installed)
        except BaseException:
            replace(ENTRY,read(saved/'entry'),0o700)
            replace(SUDOERS,read(saved/'sudoers'),0o440)
            replace(BASE/'installed.json',read(saved/'installed.json'))
            require(subprocess.run(['/usr/sbin/visudo','-c'],capture_output=True,env=ENV).returncode==0,'rollback_visudo')
            raise
    p=subprocess.run([str(ENTRY),'status'],capture_output=True,env=ENV,timeout=150)
    require(p.returncode==0,'installed_entry_status_failed')
    result={'state':'SIGNED_OPERATOR_INSTALLED','visudo':'PASS','expiresAt':trust['expiresAt'],
        'active':active,'protectedFiles':12,'status':json.loads(p.stdout)}
    receipt=Path('/home/jackson/weaveops-stagec-20261204/signed-install-result.json')
    # Root writes a new root-owned inode then hands off this sanitized result.
    require(not receipt.exists() and not receipt.is_symlink(),'result_already_exists')
    verifier.write(receipt,json.dumps(result,indent=2).encode());os.chown(receipt,1000,1000)
    print(json.dumps(result))


if __name__=='__main__':
    try:
        require(len(sys.argv)==2,'manifest_argument');install(sys.argv[1])
    except Exception as e:
        print(json.dumps({'state':'INSTALL_STOP_NO_MAINTENANCE','code':str(e) if isinstance(e,RuntimeError) else type(e).__name__}))
        raise SystemExit(1)
