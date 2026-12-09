#!/usr/bin/env node
/**
 * 人才档案 CLI：综合多角度评分 / 面试出题 / 腾讯会议面试分析。
 *
 * 设计约定：脚本不做 AI 推理，只负责
 *   1) context  —— 把「简历 + JD + 现有档案 + 维度预设」打包成 JSON，交给 Agent 分析
 *   2) save-*   —— 校验 Agent 给出的结果并落库（校验失败一律不写盘）
 *   3) meeting-* —— 通过 tmeet 找录制、读逐字稿/纪要，落盘到本地隐私目录
 *
 * 用法：
 *   node scripts/talent.mjs context --name 杜鹏 [--job 讲解员]
 *   node scripts/talent.mjs save-assessment --name 杜鹏 --file /tmp/a.json
 *   node scripts/talent.mjs save-questions  --name 杜鹏 --file /tmp/q.json
 *   node scripts/talent.mjs save-meeting    --name 杜鹏 --file /tmp/m.json
 *   node scripts/talent.mjs list [--job 讲解员]
 *   node scripts/talent.mjs show --name 杜鹏
 *   node scripts/talent.mjs meeting-search --query 杜鹏 [--start ISO] [--end ISO]
 *   node scripts/talent.mjs meeting-fetch --name 杜鹏 --record-file-id <id> [--action transcript|minutes]
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const REPO = join(import.meta.dirname, '..');
const HOME = homedir();
const BOSS_DIR = join(HOME, '.boss-cli');
const ONLINE_DIR = join(BOSS_DIR, 'resumes', 'online');
const PDF_DIR = join(BOSS_DIR, 'resumes', 'pdf');
const JD_DIR = join(BOSS_DIR, 'jd');

const talent = await import(join(REPO, 'dist/talent/index.js'));
const { findTrackedCandidate } = await import(join(REPO, 'dist/common/tracker.js'));
const { extractPdfText } = await import(join(REPO, 'dist/media/pdf_text.js'));

const {
  presetForJob,
  INTERVIEW_DIMENSIONS,
  buildAssessment,
  buildQuestionSet,
  buildMeeting,
  mergeProfile,
  summarizeProfile,
  readProfile,
  writeProfile,
  listProfiles,
  writeTranscript,
  TalentValidationError,
} = talent;

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const opts = {};
  const positional = [];
  for (let i = 0; i < rest.length; i += 1) {
    const a = rest[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = rest[i + 1];
      if (next === undefined || next.startsWith('--')) opts[key] = true;
      else {
        opts[key] = next;
        i += 1;
      }
    } else positional.push(a);
  }
  return { cmd, opts, positional };
}

function die(msg, code = 2) {
  console.error(msg);
  process.exit(code);
}

function safeBase(raw) {
  return (
    String(raw || '')
      .replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60) || 'candidate'
  );
}

/** 读 JD：文件名匹配岗位名，否则返回空 */
function readJd(job) {
  if (!job || !existsSync(JD_DIR)) return '';
  const want = safeBase(job).toLowerCase();
  for (const f of readdirSync(JD_DIR)) {
    if (!f.toLowerCase().endsWith('.md')) continue;
    const base = f.replace(/\.md$/i, '').toLowerCase();
    if (base === want || want.includes(base) || base.includes(want)) {
      try {
        return readFileSync(join(JD_DIR, f), 'utf8').trim();
      } catch {
        return '';
      }
    }
  }
  return '';
}

/** 简历文本：优先在线简历存档，其次本地 PDF */
async function readResumeText(name) {
  const base = safeBase(name);
  const onlineFile = join(ONLINE_DIR, `${base}.json`);
  if (existsSync(onlineFile)) {
    try {
      const raw = JSON.parse(readFileSync(onlineFile, 'utf8'));
      const text = String(raw.text || '').trim();
      if (text) {
        return { source: 'online-resume', text, structured: raw.structured || null };
      }
    } catch {
      /* 落到 PDF */
    }
  }

  const pdfFile = join(PDF_DIR, `${base}.pdf`);
  if (existsSync(pdfFile)) {
    try {
      const [doc] = await extractPdfText([pdfFile]);
      const text = String(doc?.text || '').trim();
      if (text) return { source: 'pdf', text, structured: null };
    } catch {
      /* ignore */
    }
  }

  // 兜底：文件名带后缀的 PDF（如 姓名-1730000000000.pdf）
  if (existsSync(PDF_DIR)) {
    const hit = readdirSync(PDF_DIR).find(
      (f) => f.toLowerCase().endsWith('.pdf') && f.replace(/\.pdf$/i, '').replace(/-\d{10,}$/, '') === name,
    );
    if (hit) {
      try {
        const [doc] = await extractPdfText([join(PDF_DIR, hit)]);
        const text = String(doc?.text || '').trim();
        if (text) return { source: 'pdf', text, structured: null };
      } catch {
        /* ignore */
      }
    }
  }

  return { source: 'none', text: '', structured: null };
}

function readJsonFile(file, label) {
  if (!file || !existsSync(file)) die(`✗ 找不到 ${label || '输入'} 文件：${file || '(未传 --file)'}`);
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    die(`✗ ${file} 不是合法 JSON：${error.message}`);
  }
}

/* ── context ─────────────────────────────────────────────────── */

async function cmdContext(opts) {
  const name = String(opts.name || '').trim();
  if (!name) die('✗ 请用 --name 指定候选人姓名');

  const tracked = findTrackedCandidate({ name });
  const job = String(opts.job || tracked?.job || '').trim();
  const resume = await readResumeText(name);
  const profile = readProfile(name);

  const payload = {
    name,
    job,
    tracker: tracked
      ? {
          stage: tracked.stage,
          score: tracked.score,
          summary: tracked.summary,
          reason: tracked.reason,
          facts: tracked.facts,
          dimensions: tracked.dimensions,
          highlights: tracked.highlights,
          risks: tracked.risks,
        }
      : null,
    resume: {
      source: resume.source,
      text: resume.text,
      structured: resume.structured,
    },
    jd: readJd(job),
    dimensionPreset: presetForJob(job),
    interviewDimensions: INTERVIEW_DIMENSIONS,
    existing: profile
      ? {
          assessment: profile.assessment || null,
          questionCount: profile.questions?.items?.length || 0,
          meetingCount: profile.meetings?.length || 0,
        }
      : null,
  };

  if (opts.json || true) {
    console.log(JSON.stringify(payload, null, 2));
  }
}

/* ── save-assessment ─────────────────────────────────────────── */

function requireName(opts) {
  const name = String(opts.name || '').trim();
  if (!name) die('✗ 请用 --name 指定候选人姓名');
  return name;
}

function requireJob(opts, name) {
  if (opts.job) return String(opts.job).trim();
  const tracked = findTrackedCandidate({ name });
  return String(tracked?.job || '').trim();
}

function saveWith(name, job, patch, label) {
  const existing = readProfile(name);
  const merged = mergeProfile(existing, name, { job: job || undefined, ...patch });
  const file = writeProfile(merged);
  const summary = summarizeProfile(merged);
  console.log(
    `✓ ${name}：${label}已保存 → ${file}\n` +
      `  综合分 ${summary.assessmentTotal ?? '—'}｜面试题 ${summary.questionCount} 道｜会议分析 ${summary.meetingCount} 场`,
  );
}

function cmdSaveAssessment(opts) {
  const name = requireName(opts);
  const input = readJsonFile(opts.file, '评分');
  const job = requireJob(opts, name);
  try {
    const assessment = buildAssessment(input, { specs: presetForJob(job) });
    saveWith(name, job, { assessment }, '综合评分');
  } catch (error) {
    if (error instanceof TalentValidationError) die(`✗ 评分数据不合法，未落库 —— ${error.message}`);
    throw error;
  }
}

function cmdSaveQuestions(opts) {
  const name = requireName(opts);
  const input = readJsonFile(opts.file, '面试题');
  const job = requireJob(opts, name);
  try {
    const questions = buildQuestionSet(input);
    saveWith(name, job, { questions }, '面试题');
  } catch (error) {
    if (error instanceof TalentValidationError) die(`✗ 面试题数据不合法，未落库 —— ${error.message}`);
    throw error;
  }
}

function cmdSaveMeeting(opts) {
  const name = requireName(opts);
  const input = readJsonFile(opts.file, '会议分析');
  const job = requireJob(opts, name);
  try {
    const meeting = buildMeeting(input, { specs: INTERVIEW_DIMENSIONS });
    // 逐字稿正文可选：--transcript-file 落盘到本地隐私目录
    if (opts.transcript) {
      const raw = readFileSync(String(opts.transcript), 'utf8');
      meeting.transcriptFile = writeTranscript(name, meeting.date, raw);
    }
    saveWith(name, job, { meeting }, '会议分析');
  } catch (error) {
    if (error instanceof TalentValidationError) die(`✗ 会议分析数据不合法，未落库 —— ${error.message}`);
    throw error;
  }
}

/* ── list / show ─────────────────────────────────────────────── */

function cmdList(opts) {
  const job = opts.job ? String(opts.job) : '';
  const profiles = listProfiles().filter((p) => (job ? String(p.job || '').includes(job) : true));
  if (!profiles.length) {
    console.log('还没有人才档案');
    return;
  }
  const rows = profiles.map(summarizeProfile);
  console.table(
    rows.map((r) => ({
      姓名: r.name,
      岗位: r.job || '',
      综合分: r.assessmentTotal ?? '',
      档: r.assessmentBand || '',
      面试题: r.questionCount,
      会议: r.meetingCount,
      最近面试分: r.latestMeetingScore ?? '',
      更新: String(r.updatedAt).slice(0, 16).replace('T', ' '),
    })),
  );
}

function cmdShow(opts) {
  const name = requireName(opts);
  const profile = readProfile(name);
  if (!profile) die(`✗ 没有 ${name} 的档案`);
  console.log(JSON.stringify(profile, null, 2));
}

/* ── meeting-search / meeting-fetch ──────────────────────────── */

function runTmeet(args, timeout = 180_000) {
  const r = spawnSync('tmeet', args, { encoding: 'utf8', timeout, maxBuffer: 32 * 1024 * 1024 });
  if (r.error) die(`✗ 无法执行 tmeet：${r.error.message}`);
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
}

function parseJsonLoose(text) {
  const s = String(text || '').trim();
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(s.slice(start, end + 1));
  } catch {
    return null;
  }
}

function cmdMeetingSearch(opts) {
  const query = String(opts.query || '').trim();
  const args = ['record', 'search'];
  if (query) args.push('--query', query, '--query-field', String(opts.field || 'all'));
  if (opts.start) args.push('--start', String(opts.start));
  if (opts.end) args.push('--end', String(opts.end));
  if (opts['page-size']) args.push('--page-size', String(opts['page-size']));

  const r = runTmeet(args);
  if (r.code !== 0) die(`✗ tmeet record search 失败（${r.code}）：${(r.err || r.out).trim().slice(0, 300)}`);

  const data = parseJsonLoose(r.out);
  const records = data?.data?.records || data?.records || [];
  if (!records.length) {
    console.log('没有匹配的录制（默认只查最近 30 天，可用 --start/--end 扩大范围）');
    return;
  }

  const fmtTime = (v) => String(v || '').replace('T', ' ').slice(0, 16);
  const fmtDur = (sec) => {
    const n = Number(sec);
    if (!Number.isFinite(n) || n <= 0) return '';
    return `${Math.round(n / 60)} 分钟`;
  };

  console.table(
    records.map((rec) => ({
      候选人: rec.file_name || '',
      主题: rec.subject || '',
      开始时间: fmtTime(rec.meeting_start_time || rec.record_start_time),
      时长: fmtDur(rec.duration_seconds),
      会议号: rec.meeting_code || '',
      逐字稿: rec.has_transcript_content ? '有' : '无',
      纪要: rec.has_smart_minutes ? '有' : '无',
      文件ID: rec.record_file_id || '',
    })),
  );
  console.log('用 meeting-fetch --name <候选人> --record-file-id <文件ID> 拉取逐字稿或纪要。');
}

function cmdMeetingFetch(opts) {
  const name = requireName(opts);
  const fileId = String(opts['record-file-id'] || '').trim();
  if (!fileId) die('✗ 请用 --record-file-id 指定录制文件 ID（先跑 meeting-search 拿到）');
  const action = String(opts.action || 'transcript');
  if (!['transcript', 'minutes', 'paragraphs', 'timeline', 'todos'].includes(action)) {
    die(`✗ 不支持的 --action：${action}`);
  }

  const args = ['record', 'content', '--action', action, '--record-file-id', fileId];
  if (opts.lang) args.push('--lang', String(opts.lang));
  const r = runTmeet(args);
  if (r.code !== 0) {
    const detail = `${r.err || r.out}`.trim();
    if (/500249|无该文件的观看权限|无权限/.test(detail)) {
      die(
        `✗ 当前账号没有这份录制的观看权限（文件 ${fileId}）。\n` +
          '  这不是代码问题：请在腾讯会议里向录制所有者申请权限，或让对方把录制共享给你。\n' +
          '  申请命令：tmeet record permission-apply --record-file-id <id> --action prepare（先看预览，确认后再 commit）',
      );
    }
    die(`✗ tmeet record content 失败（${r.code}）：${detail.slice(0, 300)}`);
  }

  const date = String(opts.date || new Date().toISOString().slice(0, 10));
  const file = writeTranscript(name, date, r.out.trim() || '(空内容)');
  console.log(`✓ ${name} 的${action}已落盘 → ${file}`);
  console.log('接下来用 save-meeting 提交分析结果（--transcript 指向该文件即可关联）。');
}

/* ── 入口 ────────────────────────────────────────────────────── */

const { cmd, opts } = parseArgs(process.argv.slice(2));

switch (cmd) {
  case 'context':
    await cmdContext(opts);
    break;
  case 'save-assessment':
    cmdSaveAssessment(opts);
    break;
  case 'save-questions':
    cmdSaveQuestions(opts);
    break;
  case 'save-meeting':
    cmdSaveMeeting(opts);
    break;
  case 'list':
    cmdList(opts);
    break;
  case 'show':
    cmdShow(opts);
    break;
  case 'meeting-search':
    cmdMeetingSearch(opts);
    break;
  case 'meeting-fetch':
    cmdMeetingFetch(opts);
    break;
  default:
    die(
      '用法：node scripts/talent.mjs <command> [options]\n' +
        '  context | save-assessment | save-questions | save-meeting | list | show\n' +
        '  meeting-search | meeting-fetch',
    );
}
