// node scripts/city/encode.mjs <in.png> <out.webp> [quality] [alphaQuality]
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../site/package.json', import.meta.url));
const sharp = require('sharp');
const [, , src, dst, q = '80', aq = '90'] = process.argv;
const info = await sharp(src).webp({ quality: +q, alphaQuality: +aq, effort: 6, smartSubsample: true }).toFile(dst);
console.log(dst, info.width, info.height, (info.size / 1024).toFixed(0) + ' KiB');
