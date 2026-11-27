/**
 * Builds the two installable packages into dist/:
 *   - InDesign Bridge UXP plugin (.ccx): install by double-clicking (Creative Cloud Desktop)
 *   - MCP server + bridge as a Claude Desktop extension (.mcpb): install by double-clicking
 *
 * Both are plain zip archives. No dependencies: the zip writer below uses node:zlib.
 * Run `npm ci` and `npm ci --prefix bridge` first so node_modules match the lockfiles.
 *
 * Usage: npm run build:packages
 */
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');

// ---------- minimal zip writer (deflate, no zip64; fine for a few MB) ----------
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});
function crc32(buf) {
    let c = 0xffffffff;
    for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}
function writeZip(outPath, entries) {
    const parts = [];
    const central = [];
    let offset = 0;
    // Fixed timestamp (1 Jan 2020) so identical inputs give identical archives.
    const dosTime = 0, dosDate = ((2020 - 1980) << 9) | (1 << 5) | 1;
    for (const { name, data } of entries) {
        const nameBuf = Buffer.from(name, 'utf8');
        const deflated = deflateRawSync(data, { level: 9 });
        const useDeflate = deflated.length < data.length;
        const body = useDeflate ? deflated : data;
        const crc = crc32(data);
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(0x0800, 6); // UTF-8 names
        local.writeUInt16LE(useDeflate ? 8 : 0, 8);
        local.writeUInt16LE(dosTime, 10);
        local.writeUInt16LE(dosDate, 12);
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(body.length, 18);
        local.writeUInt32LE(data.length, 22);
        local.writeUInt16LE(nameBuf.length, 26);
        local.writeUInt16LE(0, 28);
        parts.push(local, nameBuf, body);
        const cen = Buffer.alloc(46);
        cen.writeUInt32LE(0x02014b50, 0);
        cen.writeUInt16LE(20, 4);
        cen.writeUInt16LE(20, 6);
        cen.writeUInt16LE(0x0800, 8);
        cen.writeUInt16LE(useDeflate ? 8 : 0, 10);
        cen.writeUInt16LE(dosTime, 12);
        cen.writeUInt16LE(dosDate, 14);
        cen.writeUInt32LE(crc, 16);
        cen.writeUInt32LE(body.length, 20);
        cen.writeUInt32LE(data.length, 24);
        cen.writeUInt16LE(nameBuf.length, 28);
        cen.writeUInt32LE(offset, 42);
        central.push(cen, nameBuf);
        offset += local.length + nameBuf.length + body.length;
    }
    const cenBuf = Buffer.concat(central);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(cenBuf.length, 12);
    end.writeUInt32LE(offset, 16);
    writeFileSync(outPath, Buffer.concat([...parts, cenBuf, end]));
}

// ---------- file collection ----------
function walk(dir) {
    const out = [];
    for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        const st = statSync(full);
        if (st.isDirectory()) out.push(...walk(full));
        else if (st.isFile()) out.push(full);
    }
    return out;
}
const toEntry = (file, base = root) => ({
    name: relative(base, file).split(sep).join('/'),
    data: readFileSync(file),
});
const readJson = p => JSON.parse(readFileSync(join(root, p), 'utf8'));

// ---------- build ----------
mkdirSync(dist, { recursive: true });

// UXP plugin (.ccx): the plugin folder's files at the archive root.
const plugin = readJson('plugin/manifest.json');
const pluginFiles = ['manifest.json', 'index.html', 'index.js'].map(f => join(root, 'plugin', f));
const ccx = join(dist, `indesign-bridge-plugin-${plugin.version}.ccx`);
writeZip(ccx, pluginFiles.map(f => toEntry(f, join(root, 'plugin'))));

// Claude Desktop extension (.mcpb): manifest + server + bridge with production dependencies.
for (const dir of ['node_modules', join('bridge', 'node_modules')]) {
    if (!existsSync(join(root, dir))) {
        console.error(`Missing ${dir}: run "npm ci" and "npm ci --prefix bridge" first.`);
        process.exit(1);
    }
}
const ext = readJson('packaging/mcpb/manifest.json');
const mcpbFiles = [
    ...walk(join(root, 'src')),
    join(root, 'package.json'),
    join(root, 'LICENSE'),
    join(root, 'bridge', 'server.js'),
    join(root, 'bridge', 'package.json'),
    ...walk(join(root, 'node_modules')),
    ...walk(join(root, 'bridge', 'node_modules')),
].filter(f => !f.endsWith('.md') || f.includes(`${sep}node_modules${sep}`));
const mcpb = join(dist, `indesign-uxp-server-${ext.version}.mcpb`);
writeZip(mcpb, [
    { name: 'manifest.json', data: readFileSync(join(root, 'packaging', 'mcpb', 'manifest.json')) },
    ...mcpbFiles.map(f => toEntry(f)),
]);

for (const f of [ccx, mcpb]) {
    console.log(`${relative(root, f)}  ${(statSync(f).size / 1024).toFixed(0)} KB`);
}
