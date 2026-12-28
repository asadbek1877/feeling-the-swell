// Packs dist/ into release/FeelingTheSwell.exe: npm run app
// Needs nothing but Windows: the C# compiler of the .NET Framework puts the files into the program.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../../', import.meta.url)));
const compiler = join(process.env.SystemRoot ?? 'C:/Windows', 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
if (!existsSync(compiler)) throw new Error('The C# compiler of the .NET Framework is missing');
const dist = join(root, 'dist'), out = join(root, 'release');
if (!existsSync(join(dist, 'index.html'))) throw new Error('Run "npm run build" first');
mkdirSync(out, { recursive: true });

const files = readdirSync(dist, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name));
const slash = (p) => p.replaceAll('\\', '/');
// Relative paths: the compiler reads its list in the code page of Windows, and folders may have any name.
const list = files.map((f) => `/resource:"${relative(root, f)}","${slash(relative(dist, f))}"`);
const response = join(out, 'files.rsp');
writeFileSync(response, list.join('\r\n'));
execFileSync(compiler, ['/nologo', '/noconfig', '/target:winexe', '/optimize+', '/platform:x64', '/win32icon:tools\\app\\icon.ico', '/out:release\\FeelingTheSwell.exe', '/r:System.dll', '/r:System.Core.dll', '/r:System.Windows.Forms.dll', '@release\\files.rsp', 'tools\\app\\FeelingTheSwell.cs'], { cwd: root, stdio: 'inherit' });
writeFileSync(response, '');
console.log(`release/FeelingTheSwell.exe ${(statSync(join(out, 'FeelingTheSwell.exe')).size / 1e6).toFixed(1)} MB, ${files.length} files`);
