#!/usr/bin/env node
/**
 * 定向打招呼：在「推荐牛人」里按岗位 + 城市 + 专业偏好挑人，打招呼后跟进问身高/到岗/简历。
 *
 * 推荐页每次加载都会换一批人，所以只能边扫边打。脚本按优先级分档填充：
 *   A 档：期望城市符合 + 广播/语言类专业（播音、主持、广播、配音、汉语言、外语…）
 *   B 档：期望城市符合 + 传播/表演类专业（新闻、传播、编导、影视、表演…）
 *   C 档：期望城市符合 + 有讲解/导览/展厅/接待经历
 *
 * 用法：
 *   node scripts/greet-targeted.mjs --job 讲解员 --count 30 [--city 上海] [--dry-run]
 *   node scripts/greet-targeted.mjs --job 讲解员 --count 1 --only 杜怡熹   # 单点验证
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { PRESETS } from './lib/score-presets.mjs';

const REPO = join(import.meta.dirname, '..');
const CLI = join(REPO, 'dist/cli/index.js');
const TRACKER = join(homedir(), '.boss-cli/tracker.json');
const { upsertTrackedCandidate, findTrackedCandidate } = await import(
  join(REPO, 'dist/common/tracker.js')
);

/** 广播类 / 语言类 —— 用户首要偏好 */
const BROADCAST_WORDS = [
  '播音',
  '主持',
  '广播',
  '配音',
  '电台',
  '语言艺术',
  '朗诵',
  '解说',
];
const LANGUAGE_WORDS = [
  '汉语言',
  '汉语国际教育',
  '对外汉语',
  '英语',
  '日语',
  '韩语',
  '朝鲜语',
  '法语',
  '德语',
  '俄语',
  '西班牙语',
  '翻译',
  '语言学',
  '商务英语',
  '旅游英语',
  '小语种',
];
/** 传播 / 表演类 —— 次一级偏好 */
const MEDIA_WORDS = [
  '新闻',
  '传播',
  '传媒',
  '编导',
  '影视',
  '表演',
  '戏剧',
  '广告学',
  '文化产业',
  '艺术',
];
const GUIDE_WORDS = ['讲解', '导览', '展厅', '博物馆', '展馆', '接待', '导游', '研学', '主持'];

function parseArgs(argv) {
  const out = {
    job: '讲解员',
    preset: 'jiangjie',
    city: '上海',
    count: 30,
    limit: 60,
    rounds: 6,
    only: '',
    dryRun: false,
    greetMessage: '',
    noFollow: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--job') out.job = argv[++i];
    else if (a === '--preset') out.preset = argv[++i];
    else if (a === '--city') out.city = argv[++i];
    else if (a === '--count') out.count = Number(argv[++i]);
    else if (a === '--limit') out.limit = Number(argv[++i]);
    else if (a === '--rounds') out.rounds = Number(argv[++i]);
    else if (a === '--only') out.only = argv[++i] ?? '';
    else if (a === '--message') out.greetMessage = argv[++i] ?? '';
    else if (a === '--no-follow') out.noFollow = true;
    else if (a === '--dry-run') out.dryRun = true;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const scorer = PRESETS[args.preset] || PRESETS.jiangjie;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function runCli(argv, timeout = 300_000) {
  const r = spawnSync(process.execPath, [CLI, ...argv], {
    cwd: REPO,
    encoding: 'utf8',
    timeout,
    maxBuffer: 32 * 1024 * 1024,
  });
  return { code: r.status, out: r.stdout || '', err: r.stderr || '' };
}

function parseJson(text) {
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

function greetQuota() {
  const j = parseJson(runCli(['quota', '--json'], 60_000).out);
  return j?.quotas?.greet ?? null;
}

function sendQuota() {
  const j = parseJson(runCli(['quota', '--json'], 60_000).out);
  return j?.quotas?.send ?? null;
}

const norm = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const haystack = (c) => [c.advantage, (c.highlights || []).join(' '), c.experience].map(norm).join(' ');

function countHits(text, words) {
  let n = 0;
  for (const w of words) if (text.includes(w)) n += 1;
  return n;
}

/** 分档：A=广播/语言类专业，B=传播/表演类，C=仅讲解经验 */
function classify(c) {
  const text = haystack(c);
  const broadcast = countHits(text, BROADCAST_WORDS);
  const language = countHits(text, LANGUAGE_WORDS);
  const media = countHits(text, MEDIA_WORDS);
  const guide = countHits(text, GUIDE_WORDS);
  const majorHits = broadcast + language;
  let tier = 'C';
  if (majorHits > 0) tier = 'A';
  else if (media > 0) tier = 'B';
  return { tier, broadcast, language, media, guide, majorHits, text };
}

function cityOk(c) {
  const expect = norm(c.expect);
  if (!expect) return false;
  return expect.startsWith(args.city) || expect.includes(` ${args.city}`);
}

function targetedScore(c, cls, baseScore) {
  let s = baseScore;
  if (cls.broadcast > 0) s += 12 + Math.min(4, cls.broadcast - 1) * 2;
  if (cls.language > 0) s += 9 + Math.min(4, cls.language - 1) * 2;
  if (cls.tier === 'B' && cls.media > 0) s += 5;
  if (cls.guide > 0) s += 4 + Math.min(4, cls.guide - 1);
  return Math.min(100, s);
}

function tierLabel(level) {
  return level === 'A' ? '广播/语言类' : level === 'B' ? '传播/表演类' : '讲解经验';
}

function defaultMessage(c, cls) {
  const major = cls.broadcast > 0 ? '播音主持相关专业' : cls.language > 0 ? '语言类专业' : '';
  return [
    `你好，看到你的经历和我们的讲解员岗位比较匹配${major ? `（${major}）` : ''}。`,
    '岗位工作地点在上海市奉贤区南上海科创中心，想先确认几个信息：',
    '1）你现在是否在上海、能否接受这个通勤？',
    '2）方便告知一下身高吗（岗位有 165cm 的形象要求）？',
    '3）如果合适，能否发一份附件简历过来？面试是一轮线上初面 + 一次现场面试。',
  ].join('\n');
}

const seen = new Set();
const pool = []; // { c, cls, score, tier } 先多轮累积，最后统一排序截取
let scanned = 0;

for (let round = 1; round <= args.rounds && pool.length < args.count * 3; round++) {
  const rec = runCli(['recommend', args.job, '--limit', String(args.limit), '--json'], 420_000);
  const data = parseJson(rec.out);
  const list = data?.candidates || [];
  if (!list.length) {
    console.log(`第 ${round} 轮：没读到推荐列表（${(rec.out || rec.err).trim().slice(0, 80)}）`);
    break;
  }

  const fresh = [];
  for (const c of list) {
    if (!c?.geekId || !c.name) continue;
    const key = c.geekId;
    if (seen.has(key)) continue;
    seen.add(key);
    scanned += 1;

    if (args.only && !norm(c.name).includes(args.only)) continue;
    if (c.canGreet === false) continue;
    if (!cityOk(c)) continue;

    const tracked = findTrackedCandidate({ geekId: c.geekId, name: c.name, job: args.job });
    if (tracked && (tracked.stage === 'greeted' || tracked.stage === 'replied' || tracked.askedResumeAt)) {
      continue; // 已经联系过，不重复打扰
    }
    if (tracked && tracked.job && !String(tracked.job).includes(args.job)) continue;

    const cls = classify(c);
    const base = tracked?.score ?? scorer(c).score;
    fresh.push({ c, cls, score: targetedScore(c, cls, base), tier: cls.tier, tracked });
  }

  // C 档（无专业信息）只收有明确讲解/导览经验且分数过得去的，避免凑数
  for (const f of fresh) {
    if (f.tier === 'C' && (f.cls.guide === 0 || f.score < 55)) continue;
    pool.push(f);
  }

  console.log(
    `第 ${round} 轮：列表 ${list.length} 人，符合城市 ${fresh.length} 人，候选池 ${pool.length} 人`,
  );
  if (!args.only) await sleep(2_000);
}

if (!pool.length) {
  console.log('没有找到符合条件的候选人（可能城市或专业不匹配）');
  process.exit(0);
}

// A（广播/语言类）→ B（传播/表演类）→ C（讲解经验），同档按分数降序
const order = { A: 0, B: 1, C: 2 };
pool.sort((a, b) => order[a.tier] - order[b.tier] || b.score - a.score);
const picked = pool.slice(0, args.count);

const stat = { A: 0, B: 0, C: 0 };
for (const p of picked) stat[p.tier] += 1;
console.log(
  `\n候选池 ${picked.length} 人：广播/语言类 ${stat.A}、传播/表演类 ${stat.B}、讲解经验 ${stat.C}\n`,
);
for (const p of picked) {
  console.log(
    `  [${p.tier}] ${p.score} ${p.c.name}｜${norm(p.c.expect)}｜${tierLabel(p.tier)}` +
      `｜专业命中 ${p.cls.broadcast}广播+${p.cls.language}语言+${p.cls.media}传播`,
  );
}

if (args.dryRun) {
  console.log('\n[dry-run] 未执行打招呼');
  process.exit(0);
}

let ok = 0;
let sentMsg = 0;
let failed = 0;
for (const p of picked) {
  const q = greetQuota();
  if (q && q.limit - q.used <= 0) {
    console.log('\n今日打招呼配额已用完，停止');
    break;
  }

  await sleep(10_500);
  let r = runCli(['greet', '--geek-id', p.c.geekId, '--confirm', '--json'], 200_000);
  let good = /"executed"\s*:\s*true/.test(r.out);
  if (!good) {
    await sleep(3_000);
    r = runCli(['greet', '--geek-id', p.c.geekId, '--confirm', '--json'], 200_000);
    good = /"executed"\s*:\s*true/.test(r.out);
  }
  if (!good) {
    console.log(`  ✗ ${p.score} ${p.c.name}：打招呼失败（${(r.out || r.err).trim().slice(0, 60)}）`);
    failed += 1;
    continue;
  }
  ok += 1;

  // 入库：保留评分与偏好标注
  const s = scorer(p.c);
  upsertTrackedCandidate({
    geekId: p.c.geekId,
    name: p.c.name,
    job: args.job,
    source: 'recommend',
    activeStatus: p.c.activeStatus,
    canGreet: p.c.canGreet,
    hasViewed: p.c.hasViewed,
    hasHistoryChat: p.c.hasHistoryChat,
    stage: 'greeted',
    score: p.score,
    summary: s.summary,
    reason: `${tierLabel(p.tier)}优先｜${s.reason}`,
    facts: { ...s.facts, majorTier: p.tier },
    dimensions: s.dimensions,
    highlights: [...(s.highlights || []), tierLabel(p.tier)],
    risks: s.risks,
    event: 'targeted_greet',
    eventDetail: `定向打招呼：${tierLabel(p.tier)} · ${norm(p.c.expect)}`,
  });

  // 跟进消息：问身高 / 确认上海 / 要简历
  if (!args.noFollow) {
    const sq = sendQuota();
    if (sq && sq.limit - sq.used > 0) {
      await sleep(10_500);
      const text = args.greetMessage || defaultMessage(p.c, p.cls);
      const m = runCli(['send', '--to', p.c.name, '-t', text, '--confirm', '--json'], 200_000);
      const mOk = /"executed"\s*:\s*true/.test(m.out) || /已发送|发送成功/.test(m.out);
      if (mOk) {
        sentMsg += 1;
        upsertTrackedCandidate({
          name: p.c.name,
          geekId: p.c.geekId,
          job: args.job,
          askedResumeAt: new Date().toISOString(),
          event: 'asked_resume',
          eventDetail: '定向跟进：确认是否在上海 / 身高 165 / 附件简历',
        });
      }
      console.log(
        `  ✓ ${p.score} ${p.c.name}${mOk ? '，已跟进问身高+简历' : '，打招呼成功但消息未发出'}`,
      );
    } else {
      console.log(`  ✓ ${p.score} ${p.c.name}，打招呼成功（今日消息配额已满，未跟进）`);
    }
  } else {
    console.log(`  ✓ ${p.score} ${p.c.name}`);
  }
}

console.log(`\n完成：打招呼 ${ok} 人，跟进消息 ${sentMsg} 条，失败 ${failed} 人（扫描 ${scanned} 人）`);
