#!/usr/bin/env node
/**
 * 静态化构建：把台账/流水线 + 在线简历 + 媒体索引打包成 desk/dist/data.js，
 * 再把本地媒体目录软链到 dist/media，最后双击 dist/index.html 即可查看。
 *
 * 用法：
 *   node scripts/build-static.mjs            # 全量：生成 data.js + 构建前端 + 挂媒体
 *   node scripts/build-static.mjs --data-only  # 只重建 data.js（前端没改时更快）
 */
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

const ROOT = path.join(import.meta.dirname, '..')
const DESK = path.join(ROOT, 'desk')
const DIST = path.join(DESK, 'dist')
const BOSS_HOME = path.join(homedir(), '.boss-cli')

const RESUME_PDF_DIR = path.join(BOSS_HOME, 'resumes', 'pdf')
const RESUME_ONLINE_DIR = path.join(BOSS_HOME, 'resumes', 'online')
const RESUME_SCREENSHOT_DIR = path.join(BOSS_HOME, '.cache', 'resume-screenshots')
const AVATAR_DIR = path.join(BOSS_HOME, 'avatars')
const EVAL_ASSET_DIR = path.join(BOSS_HOME, 'eval', 'assets')

const dataOnly = process.argv.includes('--data-only')

function safeFileBase(raw) {
  return (
    String(raw || '')
      .replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60) || 'candidate'
  )
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/* ── 1. 候选人流水线 ─────────────────────────────────────────────── */

function scanLocalResumeMaps() {
  const pdfByName = new Map()
  const onlineByName = new Map()

  if (existsSync(RESUME_PDF_DIR)) {
    const files = readdirSync(RESUME_PDF_DIR)
      .filter((f) => f.toLowerCase().endsWith('.pdf'))
      .map((f) => ({ f, mtime: statSync(path.join(RESUME_PDF_DIR, f)).mtimeMs }))
      .sort((a, b) => a.mtime - b.mtime)
    for (const { f } of files) {
      const key = f.replace(/\.pdf$/i, '').replace(/-\d{10,}$/, '').trim()
      if (key) {
        pdfByName.set(key, f)
        pdfByName.set(safeFileBase(key), f)
      }
    }
  }

  if (existsSync(RESUME_ONLINE_DIR)) {
    for (const f of readdirSync(RESUME_ONLINE_DIR)) {
      if (!f.toLowerCase().endsWith('.json')) continue
      const key = f.replace(/\.json$/i, '').trim()
      if (key) {
        onlineByName.set(key, f)
        onlineByName.set(safeFileBase(key), f)
      }
    }
  }

  return { pdfByName, onlineByName }
}

function loadPipeline() {
  const file = path.join(ROOT, 'web', 'pipeline.json')
  const parsed = readJson(file)
  if (!parsed || !Array.isArray(parsed.candidates)) {
    throw new Error(`读不到 ${file}，先跑 node web/build.mjs 生成流水线数据`)
  }
  const { pdfByName, onlineByName } = scanLocalResumeMaps()
  for (const c of parsed.candidates) {
    if (!c.resumePdfFile) {
      c.resumePdfFile = pdfByName.get(c.name) || pdfByName.get(safeFileBase(c.name)) || ''
    }
    if (!c.onlineResumeFile) {
      c.onlineResumeFile = onlineByName.get(c.name) || onlineByName.get(safeFileBase(c.name)) || ''
    }
  }
  return parsed
}

function loadEvalData() {
  const userEval = readJson(path.join(BOSS_HOME, 'eval', 'data.json'))
  if (userEval && Array.isArray(userEval.candidates)) {
    return {
      meta: userEval.meta || { total: userEval.candidates.length },
      positions: Array.isArray(userEval.positions) ? userEval.positions : [],
      statusMeta: userEval.statusMeta,
      candidates: userEval.candidates,
    }
  }
  const repoEval = path.join(ROOT, 'web', 'data.js')
  if (existsSync(repoEval)) {
    try {
      const text = readFileSync(repoEval, 'utf8')
      const parsed = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))
      if (parsed && Array.isArray(parsed.candidates)) return parsed
    } catch {
      /* ignore */
    }
  }
  return { meta: { total: 0 }, positions: [], candidates: [] }
}

function loadQuota() {
  const raw = readJson(path.join(BOSS_HOME, 'quota.json'))
  if (!raw) return null
  return raw
}

/* ── 2. 在线简历合并（静态页直接读，不再请求接口） ──────────────── */

function collectOnlineResumes() {
  const out = {}
  if (!existsSync(RESUME_ONLINE_DIR)) return out

  for (const f of readdirSync(RESUME_ONLINE_DIR)) {
    if (!f.toLowerCase().endsWith('.json')) continue
    const full = path.join(RESUME_ONLINE_DIR, f)
    const data = readJson(full)
    if (!data) continue

    const shotList = Array.isArray(data.screenshotPaths) ? data.screenshotPaths : []
    const shotFiles = shotList
      .map((p) => path.basename(String(p)))
      .filter((name) => name && existsSync(path.join(RESUME_SCREENSHOT_DIR, name)))
    const single = data.screenshotPath ? path.basename(data.screenshotPath) : ''
    const hasSingle = single && existsSync(path.join(RESUME_SCREENSHOT_DIR, single))

    const record = {
      found: true,
      candidate: data.candidate || f.replace(/\.json$/i, ''),
      capturedAt: data.capturedAt || statSync(full).mtime.toISOString(),
      method: data.method || 'local',
      text: String(data.text || ''),
      structured: data.structured || null,
      screenshotFile: hasSingle ? single : undefined,
      screenshotUrl: hasSingle ? `./media/resumes/screenshots/${encodeURIComponent(single)}` : undefined,
      screenshotUrls:
        shotFiles.length > 0
          ? shotFiles.map((name) => `./media/resumes/screenshots/${encodeURIComponent(name)}`)
          : undefined,
      fileName: f,
    }

    const key = f.replace(/\.json$/i, '')
    out[key] = record
    out[safeFileBase(key)] = record
    if (record.candidate) out[record.candidate] = record
  }
  return out
}

/* ── 3. 本地 PDF 索引 ───────────────────────────────────────────── */

function listLocalPdfs() {
  if (!existsSync(RESUME_PDF_DIR)) return []
  return readdirSync(RESUME_PDF_DIR)
    .filter((f) => f.toLowerCase().endsWith('.pdf'))
    .map((filename) => {
      const st = statSync(path.join(RESUME_PDF_DIR, filename))
      return {
        filename,
        candidateHint: filename.replace(/\.pdf$/i, '').replace(/-\d{10,}$/, ''),
        size: st.size,
        updatedAt: st.mtime.toISOString(),
        url: `./media/resumes/pdf/${encodeURIComponent(filename)}`,
      }
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

/* ── 4. 人才档案（综合评分 / 面试题 / 会议分析） ────────────────── */

function collectTalent() {
  const dir = path.join(BOSS_HOME, 'talent')
  if (!existsSync(dir)) return []
  const out = []
  for (const f of readdirSync(dir)) {
    if (!f.toLowerCase().endsWith('.json')) continue
    const raw = readJson(path.join(dir, f))
    if (!raw || typeof raw !== 'object') continue
    const profile = {
      ...raw,
      name: raw.name || f.replace(/\.json$/i, ''),
      meetings: Array.isArray(raw.meetings) ? raw.meetings : [],
    }
    // 空档案不进数据包
    if (!profile.assessment && !profile.questions && !profile.meetings.length) continue
    out.push(profile)
  }
  return out.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
}

/* ── 4. 写 data.js ─────────────────────────────────────────────── */

/**
 * 把 dist/index.html 里的 data.js 引用改成带版本号的 href。
 * 静态页的数据是外挂的 data.js，浏览器按 URL 缓存脚本：不换 URL 时会继续跑旧数据
 * （表现为新岗位/新简历"没更新到看板里"）。每次重建都换一个 ?v=，强制重新拉取。
 */
function stampDataVersion(version) {
  const htmlPath = path.join(DIST, 'index.html')
  if (!existsSync(htmlPath)) return
  const html = readFileSync(htmlPath, 'utf8')
  const next = html.replace(
    /<script src="\.\/data\.js(\?v=[^"]*)?"><\/script>/,
    `<script src="./data.js?v=${version}"></script>`,
  )
  if (next !== html) writeFileSync(htmlPath, next, 'utf8')
}

function writeDataJs() {
  const pipeline = loadPipeline()
  const evalData = loadEvalData()
  const quota = loadQuota()
  const onlineResumes = collectOnlineResumes()
  const pdfIndex = listLocalPdfs()
  const talent = collectTalent()

  const payload = {
    builtAt: new Date().toISOString(),
    pipeline,
    evalData,
    quota,
    onlineResumes,
    pdfIndex,
    talent,
  }

  // 写到 public/：vite 构建时会自动复制到 dist，避免 index.html 引用不到
  const publicDir = path.join(DESK, 'public')
  mkdirSync(publicDir, { recursive: true })
  const js = `/* 由 scripts/build-static.mjs 生成，请勿手改 */\nwindow.__BOSS_DATA__ = ${JSON.stringify(payload)};\n`
  writeFileSync(path.join(publicDir, 'data.js'), js, 'utf8')
  mkdirSync(DIST, { recursive: true })
  writeFileSync(path.join(DIST, 'data.js'), js, 'utf8')
  // 给 index.html 里的 data.js 引用换一个版本号：浏览器（含预览面板）就不会一直吃旧数据包
  stampDataVersion(Date.now().toString(36))

  const mb = (js.length / 1024 / 1024).toFixed(2)
  const onlineCount = new Set(Object.values(onlineResumes).map((r) => r.fileName)).size
  console.log(
    `data.js 已生成：${mb}MB｜候选人 ${pipeline.candidates.length}｜在线简历 ${onlineCount}｜本地 PDF ${pdfIndex.length}｜人才档案 ${talent.length}`,
  )
}

/* ── 5. 重写 index.html：JS/CSS 内联，data.js 前置 ──────────────── */

function finalizeHtml() {
  const htmlPath = path.join(DIST, 'index.html')
  if (!existsSync(htmlPath)) return
  const html = readFileSync(htmlPath, 'utf8')
  const jsRel =
    (html.match(/<script[^>]+src="([^"]+\.js)"[^>]*><\/script>/) || [])[1] || './assets/app.js'
  const cssRel = (html.match(/<link[^>]+href="([^"]+\.css)"[^>]*>/) || [])[1] || './assets/index.css'

  const readAsset = (rel) => {
    const p = path.join(DIST, String(rel).replace(/^\.\//, ''))
    return existsSync(p) ? readFileSync(p, 'utf8') : ''
  }

  // CSS 内联到根目录后，字体等相对 url 需要补 assets/ 前缀
  const css = readAsset(cssRel).replace(/url\((['"]?)\.\//g, 'url($1./assets/')
  // 内联脚本里出现 </script 会提前闭合标签
  const js = readAsset(jsRel).replace(/<\/script/gi, '<\\/script')

  const out = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/svg+xml" href="./favicon.svg" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#fafafa" />
    <title>招聘助手 · 候选人筛选与面试评估</title>
    <style>
${css}
    </style>
  </head>
  <body>
    <div id="root"></div>
    <!-- 数据包先于应用脚本加载；JS/CSS 已内联，双击本文件即可离线使用 -->
    <script src="./data.js"></script>
    <script type="module">
${js}
    </script>
  </body>
</html>
`
  writeFileSync(htmlPath, out, 'utf8')
  const kb = (Buffer.byteLength(out, 'utf8') / 1024).toFixed(0)
  console.log(`index.html 已内联 JS/CSS：${kb}KB（单文件 + data.js）`)
}

/* ── 6. 媒体目录软链 ───────────────────────────────────────────── */
function linkMedia() {
  const mediaRoot = path.join(DIST, 'media')
  mkdirSync(mediaRoot, { recursive: true })

  const links = [
    [path.join(mediaRoot, 'resumes', 'pdf'), RESUME_PDF_DIR],
    [path.join(mediaRoot, 'resumes', 'screenshots'), RESUME_SCREENSHOT_DIR],
    [path.join(mediaRoot, 'avatars'), AVATAR_DIR],
    [path.join(mediaRoot, 'eval'), EVAL_ASSET_DIR],
  ]

  for (const [linkPath, target] of links) {
    if (!existsSync(target)) continue
    mkdirSync(path.dirname(linkPath), { recursive: true })
    try {
      const st = lstatSync(linkPath)
      if (st.isSymbolicLink() || st.isDirectory()) {
        if (st.isSymbolicLink()) unlinkSync(linkPath)
      }
    } catch {
      /* 不存在，直接建 */
    }
    if (!existsSync(linkPath)) symlinkSync(target, linkPath, 'dir')
  }
  console.log('媒体目录已挂载：media/resumes/pdf、media/resumes/screenshots、media/avatars、media/eval')
}

/* ── 主流程 ───────────────────────────────────────────────────── */

writeDataJs()

if (!dataOnly) {
  console.log('构建前端 …')
  const build = spawnSync('npm', ['--prefix', 'desk', 'run', 'build'], {
    cwd: ROOT,
    stdio: 'inherit',
    env: process.env,
  })
  if (build.status !== 0) {
    console.error('前端构建失败')
    process.exit(build.status ?? 1)
  }
  // vite 会清空 dist，构建完再补一次数据包，确保与 public 中一致
  writeDataJs()
  finalizeHtml()
  // finalizeHtml 重写了 index.html（引用变回裸 ./data.js），补一次版本戳
  stampDataVersion(Date.now().toString(36))
}

linkMedia()

const indexFile = path.join(DIST, 'index.html')
console.log(`\n静态工作台就绪：${indexFile}`)
console.log('直接双击 index.html，或用任意静态服务器打开该目录。')
