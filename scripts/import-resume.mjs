#!/usr/bin/env node
/**
 * 导入外部简历（PDF）到伯乐台。
 *
 * 典型场景：从 51job / 邮件 / 微信收到候选人 PDF 简历，想和 BOSS 上的候选人放到同一块看板里比较。
 *
 * 做的事情：
 *   1. 用 macOS PDFKit 抽取 PDF 文本（文本型 PDF；扫描件会提示改用 OCR）
 *   2. 从文件名 + 正文推断姓名
 *   3. 解析成结构化简历（复用 src/resume/parse_online_resume.ts 的版式解析）
 *   4. 把 PDF 归档到 ~/.boss-cli/resumes/pdf/<姓名>.pdf，结构化存档写到 ~/.boss-cli/resumes/online/<姓名>.json
 *   5. 写入台账（source=external），并按需带上评估结果（分数 / 维度 / 亮点 / 风险）
 *   6. 重建 pipeline，让工作台立刻可见
 *
 * 用法：
 *   node scripts/import-resume.mjs <a.pdf> [b.pdf ...] [--job 新媒体运营] [--assessment eval.json] [--no-build]
 *
 * assessment JSON 形如：
 *   {
 *     "王俐琳": {
 *       "stage": "screened",
 *       "score": 75,
 *       "summary": "3 年新媒体运营…",
 *       "reason": "…",
 *       "facts": { "edu": "本科", "city": "上海", "latestWork": "…" },
 *       "dimensions": { "platform": 26, "content": 22, "ai": 5, "data": 13, "base": 9 },
 *       "highlights": ["…"],
 *       "risks": ["…"]
 *     }
 *   }
 */
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, extname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const HOME = os.homedir();
const BOSS_DIR = join(HOME, '.boss-cli');
const PDF_DIR = join(BOSS_DIR, 'resumes', 'pdf');
const ONLINE_DIR = join(BOSS_DIR, 'resumes', 'online');

const { extractPdfText } = await import(join(REPO, 'dist/media/pdf_text.js'));
const { ocrImages } = await import(join(REPO, 'dist/ocr/vision.js'));
const {
  parseResumeText,
  parseResumeOcrLines,
  structuredToPlainText,
  hasStructuredContent,
} = await import(join(REPO, 'dist/resume/parse_online_resume.js'));
const { upsertTrackedCandidate, findTrackedCandidate, listTrackedCandidates } = await import(
  join(REPO, 'dist/common/tracker.js')
);
const { isLowQualityText, ocrPdf } = await import(join(REPO, 'scripts/lib/pdf-ocr.mjs'));
const { scoreWithRubric, extractEducation } = await import(join(REPO, 'scripts/lib/rubric-scorer.mjs'));
const { expFromFileName } = await import(join(REPO, 'scripts/lib/exp-from-file.mjs'));
const { pickSalaryFromText } = await import(join(REPO, 'scripts/lib/resume-facts.mjs'));
const { archiveBaseFromId, resolveSameName } = await import(join(REPO, 'scripts/lib/same-name.mjs'));

/** 读某条台账记录已归档的简历正文（在线存档优先，其次归档 PDF），读不到返回空串 */
async function readArchivedText(candidate) {
  const jsonPaths = [
    candidate.onlineResumePath,
    join(ONLINE_DIR, `${archiveBaseFromId(candidate.id, candidate.name)}.json`),
  ].filter((p) => p && existsSync(p));
  for (const p of jsonPaths) {
    try {
      const text = String(JSON.parse(readFileSync(p, 'utf8')).text || '').trim();
      if (text) return text;
    } catch {
      // 存档损坏就当读不到，继续尝试下一个来源
    }
  }
  const pdf = candidate.resumePdfPath;
  if (pdf && /\.pdf$/i.test(pdf) && existsSync(pdf)) {
    try {
      const [doc] = await extractPdfText([pdf]);
      const text = String(doc?.text || '').trim();
      if (text.length >= 60) return text;
    } catch {
      // 抽不出文本就当无法核实
    }
  }
  return '';
}

function parseArgs(argv) {
  const files = [];
  const opts = { job: '新媒体运营', assessment: '', build: true, desc: '', tags: '', rubric: '' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--job') opts.job = argv[++i] || opts.job;
    else if (arg === '--assessment') opts.assessment = argv[++i] || '';
    else if (arg === '--desc') opts.desc = argv[++i] || '';
    else if (arg === '--tags') opts.tags = argv[++i] || '';
    else if (arg === '--rubric') opts.rubric = argv[++i] || '';
    else if (arg === '--no-build') opts.build = false;
    else if (arg.startsWith('--')) throw new Error(`未知参数：${arg}`);
    else files.push(arg);
  }
  return { files, opts };
}

const IMAGE_RE = /\.(png|jpe?g|webp|bmp|heic)$/i;
const IMAGE_DIR = join(BOSS_DIR, 'resumes', 'images');
const SCREENSHOT_DIR = join(BOSS_DIR, '.cache', 'resume-screenshots');

/** 图片简历走 OCR：把识别行按 y 顺序拼成文本 */
function ocrLinesToPlain(pages) {
  return pages
    .map((lines) =>
      [...lines]
        .sort((a, b) => a.y - b.y || a.x - b.x)
        .map((l) => String(l.text || '').trim())
        .filter(Boolean)
        .join('\n'),
    )
    .filter(Boolean)
    .join('\n');
}

const { nameFromFile } = await import(join(REPO, 'scripts/lib/name-from-file.mjs'));

const { nameFromText } = await import(join(REPO, 'scripts/lib/name-from-text.mjs'));

function fileHash(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

function pickFirstSection(structured, keys) {
  for (const key of keys) {
    const sec = structured.sections.find((s) => s.key === key && (s.items.length || s.paragraphs?.length));
    if (sec) return sec;
  }
  return null;
}

/** 从结构化简历 + 原文里推导看板需要的 facts */
function deriveFacts(structured, text) {
  const facts = {};
  const work = pickFirstSection(structured, ['work']);
  const edu = pickFirstSection(structured, ['education']);
  const firstWork = work?.items[0];
  if (firstWork) {
    const org = (firstWork.org || firstWork.headline || '').replace(/[｜|]\s*$/, '').trim();
    const role = (firstWork.role || '').trim();
    if (org) facts.latestWork = role ? `${org} · ${role}` : org;
  }
  const firstEdu = edu?.items[0];
  if (firstEdu) {
    const school = (firstEdu.org || firstEdu.headline || '').trim();
    const major = (firstEdu.role || '').trim();
    if (school) facts.school = [school, major].filter(Boolean).join(' · ');
  }
  const age = /(\d{2})\s*岁/.exec(text);
  if (age) facts.age = `${age[1]}岁`;
  // 学历走带上下文的抽取：项目名里的「陶博士金融」不能当成学历
  const eduWord = extractEducation(text);
  if (eduWord) facts.edu = eduWord;
  const cityMatch = /(上海|北京|深圳|杭州|广州|成都|苏州|南京|武汉)/.exec(text);
  if (cityMatch) facts.city = cityMatch[1];
  // 必须带「期望薪资/月薪」这类上下文，否则「2024-2027」年份区间会被当成薪资
  const salary = pickSalaryFromText(text);
  if (salary) facts.salary = salary;
  return facts;
}

function formatSummary(facts, job) {
  const left = [facts.age, facts.exp, facts.edu].filter(Boolean).join(' / ');
  const right = [facts.city, facts.latestWork || job].filter(Boolean).join(' · ');
  return left && right ? `${left}｜${right}` : '';
}

async function main() {
  const { files, opts } = parseArgs(process.argv.slice(2));
  if (!files.length) {
    console.error('用法：node scripts/import-resume.mjs <a.pdf> [b.pdf ...] [--job 新媒体运营] [--assessment eval.json]');
    process.exit(2);
  }

  const assessments = opts.assessment
    ? JSON.parse(readFileSync(opts.assessment, 'utf8'))
    : {};
  const rubric = opts.rubric ? JSON.parse(readFileSync(opts.rubric, 'utf8')) : null;

  mkdirSync(PDF_DIR, { recursive: true });
  mkdirSync(ONLINE_DIR, { recursive: true });
  mkdirSync(IMAGE_DIR, { recursive: true });

  // 已归档文件的哈希：同一份简历重复导入时直接跳过，
  // 否则会重新打分并把已有的 stage / 人工评估覆盖掉
  const archivedHash = new Map();
  for (const dir of [PDF_DIR, IMAGE_DIR]) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) {
      const full = join(dir, f);
      try {
        archivedHash.set(fileHash(full), f);
      } catch {
        // 读不到就当作没归档，不影响本次导入
      }
    }
  }

  // 同一份文件被重复拖入（微信常见 xxx(1).pdf）时只处理一次
  const seenHash = new Map();
  const unique = [];
  for (const file of files) {
    if (!existsSync(file)) {
      console.error(`跳过（文件不存在）：${file}`);
      continue;
    }
    if (!/\.pdf$/i.test(file) && !IMAGE_RE.test(file)) {
      console.error(`跳过（只支持 PDF / 图片）：${file}`);
      continue;
    }
    const hash = fileHash(file);
    if (seenHash.has(hash)) {
      console.log(`跳过重复文件：${basename(file)}（与 ${seenHash.get(hash)} 相同）`);
      continue;
    }
    if (archivedHash.has(hash)) {
      console.log(`跳过已归档：${basename(file)}（内容与已入库的 ${archivedHash.get(hash)} 相同）`);
      continue;
    }
    seenHash.set(hash, basename(file));
    unique.push(file);
  }
  if (!unique.length) return;

  // PDF 一次性批量抽文本；图片逐张走本地 Vision OCR
  const pdfFiles = unique.filter((f) => /\.pdf$/i.test(f));
  const imageFiles = unique.filter((f) => IMAGE_RE.test(f));
  const docs = pdfFiles.length ? await extractPdfText(pdfFiles) : [];

  if (imageFiles.length) {
    console.log(`OCR 识别 ${imageFiles.length} 张图片简历 …`);
    for (const file of imageFiles) {
      try {
        const pages = await ocrImages([file]);
        docs.push({
          file,
          pageCount: 1,
          text: ocrLinesToPlain(pages.map((p) => p.lines || [])),
          ocrPages: pages.map((p) => p.lines || []),
        });
      } catch (error) {
        docs.push({ file, error: `OCR 失败：${error.message}` });
      }
    }
  }

  const imported = [];

  for (const doc of docs) {
    const file = doc.file;
    const label = basename(file);
    const isImageFile = IMAGE_RE.test(file);
    if (doc.error) {
      console.error(`✗ ${label}：${doc.error}`);
      continue;
    }
    let text = String(doc.text || '').replace(/\r\n/g, '\n').trim();
    let method = isImageFile ? 'image-ocr' : 'pdf';
    let ocrPages = isImageFile ? doc.ocrPages || [] : null;

    // 图片版式 PDF：PDFKit 只能抽到水印时，渲染成图片再走本地 OCR
    if (!isImageFile && isLowQualityText(text)) {
      try {
        const r = await ocrPdf(file, ocrImages);
        if ((r.text || '').length > text.length) {
          text = r.text;
          ocrPages = r.pages.map((p) => p.lines || []);
          method = 'pdf-ocr';
          console.log(`  · ${label}：文本层缺失，已改用 OCR（${r.pageCount} 页）`);
        }
      } catch (error) {
        console.error(`  ! ${label}：OCR 兜底失败（${error.message}）`);
      }
    }

    if (text.length < 60) {
      console.error(`✗ ${label}：没有可提取文本（可能是扫描件），请改用 OCR 或人工确认`);
      continue;
    }

    const fileHint = nameFromFile(file);
    const name = nameFromText(text, fileHint) || fileHint;
    if (!name) {
      console.error(`✗ ${label}：无法识别姓名，请把文件名改成「姓名_岗位.pdf」后重试`);
      continue;
    }

    // 台账按「姓名 + 岗位」建 key，同名不同岗位天然是两条记录、不会互相覆盖。
    // 但同名同岗位也可能是两个人（BOSS 上确实有），必须先核对身份再决定覆盖还是并存。
    const sameName = listTrackedCandidates().filter((c) => c.name === name);
    const { explicitId, archiveBase, disambig, target, reason, index, conflictJob } =
      await resolveSameName({
        name,
        job: opts.job,
        text,
        sameName,
        readArchivedText,
      });

    if (target) {
      console.log(`  · ${name}：与已入库记录是同一人（${reason}），更新 ${target.id}`);
    } else if (index > 1) {
      console.log(
        `  · ${name}：与已入库的同名记录都不是同一人，按「${explicitId}」并存导入`,
      );
    } else if (conflictJob) {
      const conflicting = sameName.find((c) => c.job === conflictJob);
      console.log(
        `  · ${name}：台账已有「${conflictJob}」记录（${conflicting?.summary?.slice(0, 24) || '无摘要'}），按不同岗位并存导入`,
      );
    }

    // 外部简历版式差异大（51job / BOSS 导出 / 图片截图 / 自设计模板），不强行套两栏模板；
    // 只做事实抽取，阅读以原始文件为准。图片另外保留 OCR 结构化结果供自有模板渲染。
    const isImage = isImageFile;
    const parsed = ocrPages
      ? parseResumeOcrLines(ocrPages, { candidateName: fileHint })
      : parseResumeText(text);

    const ext = extname(file).toLowerCase();
    const pdfTarget = isImage
      ? join(IMAGE_DIR, `${archiveBase}${ext}`)
      : join(PDF_DIR, `${archiveBase}.pdf`);
    copyFileSync(file, pdfTarget);
    // 图片原文同时放进截图目录，看板「截图」视图可直接看原图
    let screenshotPath = '';
    if (isImage) {
      mkdirSync(SCREENSHOT_DIR, { recursive: true });
      screenshotPath = join(SCREENSHOT_DIR, `${archiveBase}${ext}`);
      copyFileSync(file, screenshotPath);
    }

    const onlinePath = join(ONLINE_DIR, `${archiveBase}.json`);
    writeFileSync(
      onlinePath,
      `${JSON.stringify(
        {
          candidate: name,
          capturedAt: new Date().toISOString(),
          source: isImage ? 'image-import' : 'pdf-import',
          method,
          fileName: label,
          text,
          structured:
            isImage && hasStructuredContent(parsed)
              ? parsed
              : undefined,
          screenshotPath: screenshotPath || undefined,
          note: opts.desc || undefined,
          tags: opts.tags ? opts.tags.split(/[,，\s]+/).filter(Boolean) : undefined,
        },
        null,
        2,
      )}\n`,
      'utf8',
    );

    const autoFacts = deriveFacts(parsed, text);
    // 文件名自带 BOSS 的年限字段，正文没写「X 年工作经验」时用它补齐
    const expFromFile = expFromFileName(file);
    if (expFromFile && !autoFacts.exp) autoFacts.exp = expFromFile.label;
    let assess = assessments[name] || {};

    // 没给人工评估时，用岗位规则打分（口径与历史候选人一致）
    if (rubric && assess.score === undefined) {
      const r = scoreWithRubric(rubric, { text, facts: autoFacts, hasAttachment: false });
      assess = {
        ...assess,
        score: r.score,
        dimensions: r.dimensions,
        stage: r.stage,
        highlights: r.highlights,
        risks: r.risks,
        reason: r.reason,
        summary: r.summary,
      };
    }

    const facts = { ...autoFacts, ...(assess.facts || {}) };
    if (opts.desc) facts.manualNote = opts.desc;
    // 同名并存时在摘要里带上区分标记，否则看板里两条同名记录分不清谁是谁
    const baseSummary = assess.summary || opts.desc || formatSummary(facts, opts.job);
    const tracked = upsertTrackedCandidate({
      id: explicitId,
      name,
      job: opts.job,
      source: 'external',
      stage: assess.stage || 'new',
      score: assess.score,
      summary: disambig ? `${baseSummary} ${disambig}` : baseSummary,
      reason: assess.reason || opts.desc || undefined,
      notes: disambig || undefined,
      facts,
      dimensions: assess.dimensions,
      highlights: assess.highlights,
      risks: assess.risks,
      resumeTextPath: '',
      // 图片简历没有 PDF，原图走 screenshots 目录
      resumePdfPath: isImage ? '' : pdfTarget,
      onlineResumePath: onlinePath,
      hasViewed: true,
      event: 'resume_imported',
      eventDetail: `${isImage ? 'image' : 'pdf'}=${label}`,
    });

    imported.push({ name, tracked });
    console.log(
      `✓ ${name}${disambig ? disambig : ''}：${isImage ? '图片 OCR' : `${doc.pageCount} 页`}，stage=${tracked.stage}${typeof tracked.score === 'number' ? `，score=${tracked.score}` : ''}`,
    );
  }

  if (opts.build && imported.length) {
    console.log('\n重建 pipeline 与静态数据包…');
    execFileSync(process.execPath, [join(REPO, 'web', 'build.mjs')], { cwd: REPO, stdio: 'inherit' });
    execFileSync(process.execPath, [join(REPO, 'scripts', 'build-static.mjs'), '--data-only'], {
      cwd: REPO,
      stdio: 'inherit',
    });
  }

  console.log(`\n完成：导入 ${imported.length} 人（岗位：${opts.job}）`);
}

await main();
