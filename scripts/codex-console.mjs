import { parseArgs } from 'node:util';
import { bind, record, sync, errorCode } from './codex-console/sync.mjs';
import { check } from './codex-console/model.mjs';

process.umask(0o077);
const strings = ['issue','title','work','reason','pr','version','proof','url'];
try {
  const { values, positionals } = parseArgs({
    allowPositionals:true, options: {
      ...Object.fromEntries(strings.map(key => [key,{type:'string'}])),
      apply:{type:'boolean'}, confirmed:{type:'boolean'},
    },
  });
  const [cmd,action] = positionals;
  const print = result => console.log(JSON.stringify(result));
  if (cmd === 'event') {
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
