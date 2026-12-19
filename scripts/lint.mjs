import { readFile, readdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
const roots = ['apps','packages','services','scripts','scenarios','simulators','tests','load-tests'];
const ignored = new Set(['node_modules','dist']);
const supported = new Set(['.ts','.tsx','.mjs']);
const problems = [];
let files = 0;
async function scan(directory) {
  for (const entry of await readdir(directory, { withFileTypes:true })) {
    if (ignored.has(entry.name)) continue;
    const path = join(directory,entry.name);
    if (entry.isDirectory()) { await scan(path); continue; }
    if (!supported.has(extname(path))) continue;
    files++;
    const source = await readFile(path,'utf8');
    source.split(/\r?\n/).forEach((line,index) => {
      if (line.trimEnd() !== line || /^(<<<<<<< |=======|>>>>>>> )/.test(line)) problems.push(path+':'+(index+1));
    });
    if (!source.endsWith('\n')) problems.push(path+': missing final newline');
  }
}
for (const root of roots) await scan(root);
for (const issue of problems) console.error(issue);
console.log('Checked whitespace, final newlines and conflict markers in ' + files + ' source files.');
if (problems.length) process.exitCode = 1;
