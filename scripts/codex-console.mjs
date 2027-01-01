import { parseArgs } from 'node:util';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { trustedOrigin } from './git-delivery.mjs';
import { home, moduleAuthority } from './codex-console/github.mjs';
import { openModule, verifyModule } from './codex-console/module.mjs';
import { bind, checkNewModule, record, sync, errorCode } from './codex-console/sync.mjs';
import { check } from './codex-console/model.mjs';

process.umask(0o077);
const strings = ['issue','title','work','reason','pr','version','proof','url','plan'];
try {
  const { values, positionals } = parseArgs({
    allowPositionals:true, options: {
      ...Object.fromEntries(strings.map(key => [key,{type:'string'}])),
      apply:{type:'boolean'}, confirmed:{type:'boolean'},
    },
  });
  const [cmd,action] = positionals;
  const print = result => console.log(JSON.stringify(result));
  if (cmd === 'module') {
    check(positionals.length===2 && ['open','verify'].includes(action) && !values.apply,'module-arguments');
    const {common}=JSON.parse(readFileSync(join(home,'binding.json'),'utf8'));
    const ctx={common,home,cwd:process.cwd(),originCheck:trustedOrigin,parent:join(homedir(),'Documents'),
      authority:moduleAuthority,checkNew:checkNewModule};
    if (action==='verify') print(verifyModule(ctx,values.issue));
    else {
      const result=await openModule({...values,version:values.plan},ctx);
      print(result);
      if (result.created) {
        // Changing this short-lived process's cwd cannot change the calling session.
        process.chdir(result.path);
        const {issue,title,work}=values;
        verifyModule({...ctx,cwd:process.cwd()},issue);
        print(await record({issue,title,action:'start'}));
        print(await record({issue,work,action:'develop'}));
        print(await sync(true));
      }
    }
  } else if (cmd === 'event') {
    check(positionals.length === 2 && !values.apply, 'event-arguments');
    const result = await record({ ...values, action });
    print(result);
    if (result.queued) print(await sync(true));
  } else if (cmd === 'bind' && positionals.length === 1) print(await bind());
  else if (cmd === 'sync' && positionals.length === 1) print(await sync(values.apply === true));
  else throw new Error('console:expected-bind-event-or-sync');
} catch (err) {
  console.error(errorCode(err));
  process.exitCode = 1;
}
