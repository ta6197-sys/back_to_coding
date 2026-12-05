// Keep upstream binary resources in one reproducible source bundle.
// npm restores them before any build; no network request is involved.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const filename = path.join(root, 'source-assets.json');
if (!fs.existsSync(filename)) throw new Error('Missing source-assets.json');
const assets = JSON.parse(fs.readFileSync(filename, 'utf8'));
for (const asset of assets) {
  const target = path.resolve(root, asset.path);
  if (!target.startsWith(`${root}${path.sep}`) || !/^(assets\/|src\/renderer\/assets\/|\.erb\/img\/)/.test(asset.path)) {
    throw new Error('Invalid source asset path');
  }
  const content = Buffer.from(asset.content, 'base64');
  if (crypto.createHash('sha256').update(content).digest('hex') !== asset.sha256) throw new Error('Source asset checksum mismatch');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
}
console.log(`Restored ${assets.length} verified source assets`);
