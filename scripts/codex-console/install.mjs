// User-level macOS installation. The running copy is independent of any one worktree.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, realpathSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { check } from './model.mjs';
import { home } from './github.mjs';
import { bind, errorCode } from './sync.mjs';

process.umask(0o077);
const service = 'com.weaveops.codex-console';
const agents = join(homedir(), 'Library/LaunchAgents');
const plist = join(agents, service + '.plist');
const domain = 'gui/' + process.getuid();
const ctl = (...args) => execFileSync('/bin/launchctl', args, {stdio:'ignore',timeout:15000});
const esc = text => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const scripts = dirname(dirname(fileURLToPath(import.meta.url)));
const files = ['codex-console.mjs','git-delivery.mjs','git-delivery-state.mjs',
  ...['model','github','local','sync','discovery','module'].map(n => 'codex-console/' + n + '.mjs')];

try {
  check(process.platform === 'darwin' && process.getuid() !== 0, 'requires-mac-user');
  const action = process.argv[2];
  check(['install','stop'].includes(action), 'expected-install-or-stop');
  let loaded = false;
  try { ctl('print',domain + '/' + service); loaded = true; } catch { /* not loaded */ }
  if (action === 'stop') {
    if (loaded) ctl('bootout',domain,plist);
    if (existsSync(plist)) renameSync(plist, join(home,service + '.stopped-' + Date.now() + '.plist'));
    console.log('Stopped. Project, history and credentials retained.');
  } else {
    check(!loaded && !existsSync(plist), 'already-installed');
    check(existsSync(join(home,'bin/gh')), 'missing-gh');
    check(realpathSync(process.cwd()) === dirname(scripts), 'run-from-repo-root');
    const verified = await bind();
    const runtime = join(home,'scripts');
    mkdirSync(join(runtime,'codex-console'),{recursive:true,mode:0o700});
    mkdirSync(agents,{recursive:true});
    for (const f of files) {
      const to = join(runtime,f);
      const temp = to + '.' + randomUUID();
      copyFileSync(join(scripts,f),temp);
      renameSync(temp,to);
    }
    const args = [process.execPath, join(runtime,'codex-console.mjs'), 'sync', '--apply'];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>Label</key><string>${service}</string>
  <key>ProgramArguments</key><array>${args.map(v => '<string>' + esc(v) + '</string>').join('')}</array>
  <key>WorkingDirectory</key><string>${esc(home)}</string>
  <key>RunAtLoad</key><true/>
  <key>StartInterval</key><integer>60</integer>
  <key>WatchPaths</key><array><string>${esc(join(home,'events'))}</string></array>
  <key>ProcessType</key><string>Background</string>
  <key>Umask</key><integer>63</integer>
</dict></plist>\n`;
    writeFileSync(plist,xml,{flag:'wx',mode:0o600});
    execFileSync('/usr/bin/plutil',['-lint',plist]);
    ctl('bootstrap',domain,plist);
    ctl('print',domain + '/' + service);
    console.log({service,...verified});
  }
} catch (err) { console.error(errorCode(err)); process.exitCode = 1; }
