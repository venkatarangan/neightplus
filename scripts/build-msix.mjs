// Create an unsigned MSIX from the standalone Windows build.
// Partner Center supplies the three identity values for the reserved app.
import { constants, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, copyFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = new Map();
for (let index = 2; index < process.argv.length; index += 2) {
  const key = process.argv[index];
  const value = process.argv[index + 1];
  if (!key?.startsWith('--') || !value || value.startsWith('--') || args.has(key)) {
    throw new Error('Pass each option once as --name value.');
  }
  args.set(key, value);
}
const allowed = new Set(['--name', '--publisher', '--publisher-display-name', '--exe', '--packer', '--output']);
for (const key of args.keys()) {
  if (!allowed.has(key)) throw new Error(`Unknown option ${key}.`);
}
const identity = args.get('--name')?.trim();
const publisher = args.get('--publisher')?.trim();
const publisherDisplay = args.get('--publisher-display-name')?.trim();
if (!identity || !publisher || !publisherDisplay) {
  throw new Error('Provide --name, --publisher and --publisher-display-name from Partner Center Product identity.');
}
if (!/^[A-Za-z0-9.-]{3,50}$/.test(identity) || !/^CN=.+/.test(publisher)) {
  throw new Error('Check the package identity name and publisher against Partner Center.');
}
const metadata = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
if (!/^\d+\.\d+\.\d+$/.test(metadata.version) || metadata.version.split('.').some(part => Number(part) > 65535)) {
  throw new Error('The app version must contain three numeric components no larger than 65535.');
}
const packageVersion = `${metadata.version}.0`;
const executable = resolve(args.get('--exe') ?? join(root, 'NeightPlus-Windows-preview', `NeightPlus_${metadata.version}_x64.exe`));
if (!existsSync(executable)) throw new Error(`Windows executable not found: ${executable}`);
const image = readFileSync(executable);
const peOffset = image.length >= 64 ? image.readUInt32LE(60) : 0;
if (peOffset < 64 || peOffset + 6 > image.length || image.toString('ascii', 0, 2) !== 'MZ'
    || image.toString('ascii', peOffset, peOffset + 4) !== 'PE\0\0' || image.readUInt16LE(peOffset + 4) !== 0x8664) {
  throw new Error('The executable must be a Windows x64 PE image.');
}
const output = resolve(args.get('--output') ?? join(root, 'NeightPlus-Windows-preview', `NeightPlus_${metadata.version}_x64.msix`));
if (existsSync(output)) throw new Error(`Output already exists: ${output}`);

function findPacker() {
  if (args.has('--packer')) return args.get('--packer');
  if (process.platform !== 'win32') return 'makemsix';
  const kits = join(process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Windows Kits', '10', 'bin');
  if (existsSync(kits)) {
    const versions = readdirSync(kits).sort((left, right) => right.localeCompare(left, undefined, { numeric: true }));
    for (const version of versions) {
      const candidate = join(kits, version, 'x64', 'makeappx.exe');
      if (existsSync(candidate)) return candidate;
    }
  }
  return 'makeappx.exe';
}

function escapeXml(value) {
  return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character]);
}

const work = mkdtempSync(join(tmpdir(), 'neightplus-msix-'));
const stage = join(work, 'input');
try {
  mkdirSync(stage);
  mkdirSync(join(stage, 'Assets'));
  mkdirSync(join(stage, 'licenses'));
  for (const filename of ['Square44x44Logo.png', 'Square150x150Logo.png', 'StoreLogo.png']) {
    copyFileSync(join(root, 'packaging', 'msix', 'Assets', filename), join(stage, 'Assets', filename));
  }
  copyFileSync(executable, join(stage, 'NeightPlus.exe'));
  copyFileSync(join(root, 'LICENSE'), join(stage, 'licenses', 'NeightPlus-MIT.txt'));
  for (const filename of readdirSync(join(root, 'public', 'licenses'))) {
    copyFileSync(join(root, 'public', 'licenses', filename), join(stage, 'licenses', filename));
  }
  let manifest = readFileSync(join(root, 'packaging', 'msix', 'AppxManifest.xml.template'), 'utf8');
  manifest = manifest.replace('Name="PLACEHOLDER"', `Name="${escapeXml(identity)}"`)
    .replace('Publisher="CN=PLACEHOLDER"', `Publisher="${escapeXml(publisher)}"`)
    .replace('Version="0.0.0.0"', `Version="${packageVersion}"`)
    .replace('<PublisherDisplayName>PLACEHOLDER</PublisherDisplayName>', `<PublisherDisplayName>${escapeXml(publisherDisplay)}</PublisherDisplayName>`);
  writeFileSync(join(stage, 'AppxManifest.xml'), manifest, 'utf8');
  mkdirSync(dirname(output), { recursive: true });
  const command = findPacker();
  const builtPackage = join(work, 'package.msix');
  const arguments_ = process.platform === 'win32'
    ? ['pack', '/d', stage, '/p', builtPackage]
    : ['pack', '-d', stage, '-p', builtPackage];
  const result = spawnSync(command, arguments_, { stdio: 'inherit' });
  if (result.error) throw new Error(`Could not run ${command}: ${result.error.message}`);
  if (result.status !== 0 || !existsSync(builtPackage)) {
    throw new Error(`${basename(command)} could not create the MSIX.`);
  }
  copyFileSync(builtPackage, output, constants.COPYFILE_EXCL);
  console.log(`Created unsigned MSIX ${output}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
