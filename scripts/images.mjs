/**
 * Builds the responsive screenshot set in public/shots.
 *
 * For every source image (assets-src/shots/*.png, else the existing
 * public/shots/*.webp) it writes name.webp at full size plus name-640/1280/1920
 * variants, never upscaling, and a manifest the <Shot> component reads for
 * intrinsic sizes. Run with `npm run images` after replacing a screenshot.
 */
import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const srcDir = join(root, 'assets-src', 'shots')
const outDir = join(root, 'public', 'shots')
const WIDTHS = [640, 1280, 1920]

await mkdir(outDir, { recursive: true })

const sources = new Map()
for (const f of await readdir(outDir)) {
  if (extname(f) === '.webp' && !/-\d+\.webp$/.test(f)) sources.set(basename(f, '.webp'), join(outDir, f))
}
if (existsSync(srcDir)) {
  for (const f of await readdir(srcDir)) {
    if (/\.(png|jpe?g|webp)$/i.test(f)) sources.set(basename(f, extname(f)), join(srcDir, f))
  }
}

const manifest = {}
for (const [name, file] of [...sources].sort()) {
  const input = sharp(file)
  const { width, height } = await input.metadata()
  const fromSource = !file.startsWith(outDir)
  if (fromSource) {
    await sharp(file).webp({ quality: 80, effort: 6 }).toFile(join(outDir, `${name}.webp`))
  }
  const widths = WIDTHS.filter((w) => w < width)
  for (const w of widths) {
    await sharp(file).resize({ width: w }).webp({ quality: 78, effort: 6 }).toFile(join(outDir, `${name}-${w}.webp`))
  }
  manifest[name] = { width, height, widths: [...widths, width] }
  console.log(`${name}: ${width}x${height} -> ${widths.join(', ') || 'no smaller sizes'}`)
}

await writeFile(join(root, 'src', 'data', 'shots.json'), `${JSON.stringify(manifest, null, 2)}\n`)
