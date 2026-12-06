"""Pure rule builder shared by the prepared freeze and isolated kernel test.
Importing this module performs no commands. All addresses are pinned IPv4 /32.
"""
import hashlib
import ipaddress
import json
import shlex

CHAIN='WO_C_20261203'


def ipv4(value):
    address=ipaddress.ip_address(value)
    if address.version!=4:raise RuntimeError('ipv6_fence_requires_separate_review')
    return str(address)


def rules(addresses,helper,tls,chain=CHAIN):
    if chain!=CHAIN:raise RuntimeError('unexpected_chain')
    destinations=sorted({ipv4(x) for x in addresses})
    if not destinations:raise RuntimeError('empty_service_addresses')
    result=[['-N',chain],['-A',chain,'-m','conntrack','--ctstate','ESTABLISHED,RELATED','-j','RETURN'],
            ['-A',chain,'-s',ipv4(helper),'-j','RETURN'],['-A',chain,'-s',ipv4(tls),'-j','RETURN']]
    result += [['-A',chain,'-d',ip,'-m','conntrack','--ctstate','NEW','-j','REJECT'] for ip in destinations]
    result += [['-A',chain,'-j','RETURN']]
    result += [['-I',parent,'1','-j',chain] for parent in ['OUTPUT','DOCKER-USER']]
    return result


def digest(commands):
    return hashlib.sha256(json.dumps(commands,separators=(',',':')).encode()).hexdigest()


def canonical(text):
    result=[]
    for line in text.splitlines():
        words=shlex.split(line)
        if not words:continue
        if '--reject-with' in words:
            i=words.index('--reject-with')
            if words[i+1]=='icmp-port-unreachable':del words[i:i+2]
        for flag in ('-s','-d'):
            if flag in words:
                i=words.index(flag)+1
                if words[i].endswith('/32'):words[i]=words[i][:-3]
        if '--ctstate' in words:
            i=words.index('--ctstate')+1;words[i]=','.join(sorted(words[i].split(',')))
        result.append(words)
    return result


def ownership(commands,completed,intent,chain_text,parent_texts):
    """Recognize complete OR journaled partial installation, never foreign rules.
    A timed-out last command may have applied; accept only either exact prefix.
    """
    if not 0<=completed<=len(commands):raise RuntimeError('invalid_firewall_journal')
    if intent is not None and intent!=completed:raise RuntimeError('ambiguous_firewall_intent')
    candidates=[completed]
    if intent is not None and completed<len(commands):candidates.append(completed+1)
    actual=canonical(chain_text)
    for count in candidates:
        applied=commands[:count]
        expected=[c for c in applied if c[0] in ('-N','-A')]
        if canonical('\n'.join(shlex.join(c) for c in expected))!=actual:continue
        hooks=[];ok=True
        for parent,text in parent_texts.items():
            found=[r for r in canonical(text) if '-j' in r and r[r.index('-j')+1]==CHAIN]
            expected_hook=any(c[0]=='-I' and c[1]==parent for c in applied)
            wanted=[['-A',parent,'-j',CHAIN]] if expected_hook else []
            if found!=wanted:ok=False;break
            if expected_hook:hooks.append(parent)
        if ok:return {'appliedCount':count,'chainPresent':count>0,'hooks':hooks}
    raise RuntimeError('foreign_or_unrecognized_firewall_state_do_not_remove')
