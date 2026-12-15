import { createHash } from "node:crypto"
import { mkdir, readFile, readdir, unlink, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import sharp from "sharp"

const webappDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const assetsDir = path.join(webappDir, "public", "assets")
const manifestPath = path.join(webappDir, "src", "generated", "thumbnail-manifest.json")
const statePath = path.join(webappDir, "scripts", "thumbnail-state.json")
const checkOnly = process.argv.includes("--check")
const categories = ["agents", "w-engines", "drive-discs"]
const AGENT_MIN_EDGE = 200
const AGENT_MAX_ASPECT_RATIO = 1.1
const recipe = {
  sharp: sharp.versions.sharp,
  format: "webp",
  quality: 72,
  agents: { width: 256, height: 256, fit: "cover", position: "top" },
  icons: { width: 96, height: 96, fit: "contain" },
}
const manifest = {}
const state = { recipe, sources: {} }
const failures = []
let sourceBytes = 0
let thumbnailBytes = 0

function validateSourceMetadata(category, sourceUrl, metadata) {
  if (category !== "agents") return
  const width = metadata.width ?? 0
  const height = metadata.height ?? 0
  if (Math.min(width, height) < AGENT_MIN_EDGE) {
    failures.push(`Agent portrait too small (< ${AGENT_MIN_EDGE}px): ${sourceUrl} (${width}x${height})`)
    return
  }
  const aspectRatio = Math.max(width / height, height / width)
  if (aspectRatio > AGENT_MAX_ASPECT_RATIO) {
    failures.push(`Agent portrait must be approximately 1:1 (<= ${AGENT_MAX_ASPECT_RATIO}): ${sourceUrl} (${width}x${height})`)
  }
}

async function readJson(filePath) {
  try {
    return JSON.parse(await readFile(filePath, "utf8"))
  } catch (error) {
    if (error.code !== "ENOENT") throw error
    failures.push(`Missing generated file: ${path.relative(webappDir, filePath)}`)
    return {}
  }
}

const storedManifest = checkOnly ? await readJson(manifestPath) : {}
const storedState = checkOnly ? await readJson(statePath) : {}
if (checkOnly && JSON.stringify(storedState.recipe) !== JSON.stringify(recipe)) failures.push("Thumbnail generation settings changed")

const expectedFilesByCategory = Object.fromEntries(categories.map(category => [category, new Set()]))
const pendingWrites = []

for (const category of categories) {
  const sourceDir = path.join(assetsDir, category)
  const entries = (await readdir(sourceDir, { withFileTypes: true }))
    .filter(entry => entry.isFile())
    .sort((left, right) => left.name.localeCompare(right.name, "en"))
  for (const entry of entries) {
    // The shared SVG placeholder is already tiny and retains its original URL.
    if (entry.name.endsWith(".svg")) continue
    if (!/\.(?:png|jpe?g|webp|avif)$/i.test(entry.name)) {
      throw new Error(`Unsupported thumbnail source: ${category}/${entry.name}`)
    }
    const source = await readFile(path.join(sourceDir, entry.name))
    const sourceUrl = `/assets/${category}/${entry.name}`
    const sourceHash = createHash("sha256").update(source).digest("hex")
    const sourceMetadata = await sharp(source).metadata()
    validateSourceMetadata(category, sourceUrl, sourceMetadata)
    sourceBytes += source.length

    if (checkOnly) {
      const recorded = storedState.sources?.[sourceUrl]
      if (!recorded || recorded.sourceHash !== sourceHash) {
        failures.push(`Missing or outdated thumbnail source: ${sourceUrl}`)
        continue
      }
      manifest[sourceUrl] = recorded.thumbnailUrl
      state.sources[sourceUrl] = recorded
      if (storedManifest[sourceUrl] !== recorded.thumbnailUrl) failures.push(`Thumbnail mapping differs: ${sourceUrl}`)
      const prefix = `/assets/thumbs/${category}/`
      if (!recorded.thumbnailUrl.startsWith(prefix) || recorded.thumbnailUrl.slice(prefix.length).includes("/")) {
        failures.push(`Invalid thumbnail path: ${sourceUrl}`)
        continue
      }
      expectedFilesByCategory[category].add(recorded.thumbnailUrl.slice(prefix.length))
      const thumbnailPath = path.join(assetsDir, recorded.thumbnailUrl.slice("/assets/".length))
      try {
        const existing = await readFile(thumbnailPath)
        const hash = createHash("sha256").update(existing).digest("hex").slice(0, 16)
        const expectedName = `${path.parse(entry.name).name}.${hash}.webp`
        if (path.basename(thumbnailPath) !== expectedName) failures.push(`Thumbnail content hash differs: ${sourceUrl}`)
        const metadata = await sharp(existing).metadata()
        const width = category === "agents" ? recipe.agents.width : recipe.icons.width
        const height = category === "agents" ? recipe.agents.height : recipe.icons.height
        if (metadata.format !== "webp" || metadata.width !== width || metadata.height !== height) {
          failures.push(`Thumbnail format or dimensions differ: ${sourceUrl}`)
        }
        thumbnailBytes += existing.length
      } catch (error) {
        if (error.code !== "ENOENT") throw error
        failures.push(`Missing thumbnail: ${recorded.thumbnailUrl}`)
      }
    } else {
      // Standardize agent portraits to 1:1 headshots while keeping equipment icons contained.
      const resize = category === "agents"
        ? recipe.agents
        : { ...recipe.icons, background: { r: 0, g: 0, b: 0, alpha: 0 } }
      const thumbnail = await sharp(source).resize(resize).webp({ quality: recipe.quality }).toBuffer()
      const hash = createHash("sha256").update(thumbnail).digest("hex").slice(0, 16)
      const thumbnailName = `${path.parse(entry.name).name}.${hash}.webp`
      const thumbnailDir = path.join(assetsDir, "thumbs", category)
      manifest[sourceUrl] = `/assets/thumbs/${category}/${thumbnailName}`
      state.sources[sourceUrl] = { sourceHash, thumbnailUrl: manifest[sourceUrl] }
      expectedFilesByCategory[category].add(thumbnailName)
      pendingWrites.push({ thumbnailDir, thumbnailName, thumbnail })
      thumbnailBytes += thumbnail.length
    }
  }
}

if (checkOnly) {
  for (const category of categories) {
    const thumbnailDir = path.join(assetsDir, "thumbs", category)
    try {
      const onDisk = (await readdir(thumbnailDir, { withFileTypes: true })).filter(entry => entry.isFile())
      for (const file of onDisk) {
        if (!expectedFilesByCategory[category].has(file.name)) {
          failures.push(`Orphaned thumbnail file: /assets/thumbs/${category}/${file.name}`)
        }
      }
    } catch (error) {
      if (error.code !== "ENOENT") throw error
    }
  }
  if (JSON.stringify(Object.keys(storedManifest).sort()) !== JSON.stringify(Object.keys(manifest).sort())) failures.push("Thumbnail manifest source list is outdated")
  if (JSON.stringify(Object.keys(storedState.sources ?? {}).sort()) !== JSON.stringify(Object.keys(state.sources).sort())) failures.push("Thumbnail build state source list is outdated")
  if (failures.length) {
    throw new Error(`${failures.join("\n")}\nRun npm --prefix webapp run assets:thumbnails and commit the generated assets and manifest.`)
  }
} else {
  if (failures.length) {
    throw new Error(`Thumbnail source quality check failed:\n${failures.join("\n")}`)
  }
  for (const category of categories) {
    const thumbnailDir = path.join(assetsDir, "thumbs", category)
    await mkdir(thumbnailDir, { recursive: true })
  }
  for (const { thumbnailDir, thumbnailName, thumbnail } of pendingWrites) {
    await writeFile(path.join(thumbnailDir, thumbnailName), thumbnail)
  }
  for (const category of categories) {
    const thumbnailDir = path.join(assetsDir, "thumbs", category)
    const onDisk = (await readdir(thumbnailDir, { withFileTypes: true })).filter(entry => entry.isFile())
    for (const file of onDisk) {
      if (!expectedFilesByCategory[category].has(file.name)) {
        await unlink(path.join(thumbnailDir, file.name))
      }
    }
  }
  await mkdir(path.dirname(manifestPath), { recursive: true })
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8")
  await writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`, "utf8")
}

console.log(`Thumbnails ${checkOnly ? "verified" : "generated"}: ${Object.keys(manifest).length}; ${sourceBytes} source bytes -> ${thumbnailBytes} thumbnail bytes`)
