#!/usr/bin/env node
/**
 * 看板排名前 N 名定向触达：未打招呼的先打招呼，然后统一发消息 + 求附件简历。
 *
 * 未打招呼的人不一定还在「推荐牛人」当前批次里，所以按「推荐页多轮换批找人 → 搜索页兜底」顺序定位。
 *
 * 用法：
 *   node scripts/outreach-top.mjs --job 讲解员 --top 10 [--dry-run]
 *   node scripts/outreach-top.mjs --job 讲解员 --top 10 --only 杜鹏
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const REPO = join(import.meta.dirname, '..');
const CLI = join(REPO, 'dist/cli/index.js');
const TRACKER = join(homedir(), '.boss-cli/tracker.json');
const CHAT_URL = 'https://www.zhipin.com/web/chat/index';
const { upsertTrackedCandidate } = await import(join(REPO, 'dist/common/tracker.js'));

function parseArgs(argv) {
  const out = {
    job: '讲解员',
    top: 10,
    only: '',
    gapMs: 10_500,
    rounds: 8,
    dryRun: false,
    message: '',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--job') out.job = argv[++i];
    else if (a === '--top') out.top = Number(argv[++i]);
    else if (a === '--only') out.only = argv[++i] ?? '';
    else if (a === '--gap') out.gapMs = Number(argv[++i]) * 1000;
    else if (a === '--rounds') out.rounds = Number(argv[++i]);
    else if (a === '--message') out.message = argv[++i] ?? '';
    else if (a === '--dry-run') out.dryRun = true;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const DEFAULT_MESSAGE =
  '你好，看到你的经历和我们讲解员岗位比较匹配。公司地点在奉贤区南上海科创中心，想先确认几个信息：\n' +
  '1）你现在是否在上海、方便这个通勤吗？\n' +
  '2）方便发一份最新的附件简历过来吗？\n' +
  '3）面试是一轮线上初面 + 一次现场面试，近期是否方便？\n' +
  '谢谢～';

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

function quota() {
  return parseJson(runCli(['quota', '--json'], 60_000))?.quotas ?? null;
}

function loadTop() {
  const store = JSON.parse(readFileSync(TRACKER, 'utf8'));
  const all = Object.values(store.candidates || {})
    .filter((c) => (c.job || '').includes(args.job))
    .sort((a, b) => (b.score || 0) - (a.score || 0));
  const list = args.only ? all.filter((c) => String(c.name).includes(args.only)) : all.slice(0, args.top);
  return list;
}

const norm = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const isContacted = (c) =>
  c.stage === 'greeted' || c.stage === 'replied' || Boolean(c.askedResumeAt);

const targets = loadTop();
if (!targets.length) {
  console.log('台账里没有符合条件的候选人');
  process.exit(0);
}

console.log(`目标 ${targets.length} 人（${args.job} 按评分排序）：`);
for (const [i, c] of targets.entries()) {
  console.log(
    `  ${String(i + 1).padStart(2)}. ${c.score ?? '-'} ${c.name}` +
      `｜${isContacted(c) ? '已联系' : '待打招呼'}` +
      `｜${c.resumeReceived ? '已收简历' : '无简历'}`,
  );
}
if (args.dryRun) {
  console.log('\n[dry-run] 未执行任何写操作');
  process.exit(0);
}

/** 把 Safari 切到指定页面（currentTab 复用同一标签，避免越开越多） */
async function gotoPage(url) {
  const { openOrReuseBossTab } = await import(join(REPO, 'dist/browser/index.js'));
  const page = await openOrReuseBossTab({ targetUrl: url });
  const cur = await page.url();
  if (!cur.includes(new URL(url).pathname)) {
    await page.goto(url, { timeoutMs: 45_000 });
    await sleep(1_500);
  }
  return page;
}

/** 在推荐页多轮换批里按 geekId 找人，找到即打招呼 */
async function greetViaRecommend(pending) {
  const done = new Map(); // geekId -> ok
  let remaining = [...pending];

  for (let round = 1; round <= args.rounds && remaining.length; round++) {
    const rec = runCli(['recommend', args.job, '--limit', '60', '--json'], 420_000);
    const list = parseJson(rec.out)?.candidates || [];
    if (!list.length) {
      console.log(`  推荐页第 ${round} 轮没读到列表`);
      continue;
    }
    const ids = new Set(list.map((c) => c.geekId));
    const hit = remaining.filter((c) => ids.has(c.geekId));
    console.log(`  推荐页第 ${round} 轮：${list.length} 人，命中 ${hit.length}/${remaining.length}`);

    for (const c of hit) {
      const q = quota()?.greet;
      if (q && q.limit - q.used <= 0) {
        console.log('  今日打招呼配额已用完');
        return done;
      }
      await sleep(args.gapMs);
      let r = runCli(['greet', '--geek-id', c.geekId, '--confirm', '--json'], 200_000);
      let ok = /"executed"\s*:\s*true/.test(r.out);
      if (!ok) {
        await sleep(3_000);
        r = runCli(['greet', '--geek-id', c.geekId, '--confirm', '--json'], 200_000);
        ok = /"executed"\s*:\s*true/.test(r.out);
      }
      console.log(`    ${ok ? '✓' : '✗'} 打招呼 ${c.score} ${c.name}${ok ? '' : `（${(r.out || r.err).trim().slice(0, 50)}）`}`);
      if (ok) {
        upsertTrackedCandidate({
          name: c.name,
          geekId: c.geekId,
          job: args.job,
          stage: 'greeted',
          event: 'top_greet',
          eventDetail: `看板前 ${args.top} 定向打招呼`,
        });
        done.set(c.geekId, true);
      }
    }
    remaining = remaining.filter((c) => !done.has(c.geekId));
  }

  if (remaining.length) {
    console.log(`  推荐页没找到：${remaining.map((c) => c.name).join('、')}（转搜索页兜底）`);
  }
  return { done, remaining };
}

/** 搜索页按姓名找人打招呼（推荐页找不到时的兜底） */
async function greetViaSearch(c) {
  const q = quota()?.greet;
  if (q && q.limit - q.used <= 0) return false;
  await sleep(args.gapMs);
  const r = runCli(['search', c.name, '--limit', '10', '--json'], 300_000);
  const list = parseJson(r.out)?.candidates || [];
  const hit = list.find((x) => x.geekId === c.geekId) || list.find((x) => norm(x.name) === norm(c.name));
  if (!hit) {
    console.log(`    ✗ 搜索也没找到 ${c.name}`);
    return false;
  }
  const g = runCli(['greet', '--geek-id', hit.geekId, '--confirm', '--json'], 200_000);
  const ok = /"executed"\s*:\s*true/.test(g.out);
  console.log(`    ${ok ? '✓' : '✗'} 搜索页打招呼 ${c.name}${ok ? '' : `（${(g.out || g.err).trim().slice(0, 50)}）`}`);
  if (ok) {
    upsertTrackedCandidate({
      name: c.name,
      geekId: c.geekId,
      job: args.job,
      stage: 'greeted',
      event: 'top_greet',
      eventDetail: `看板前 ${args.top} 定向打招呼（搜索页）`,
    });
  }
  return ok;
}

// ── 1. 未联系的人先打招呼 ───────────────────────────────────────────
const needGreet = targets.filter((c) => !isContacted(c));
if (needGreet.length) {
  console.log(`\n【打招呼】${needGreet.length} 人`);
  await gotoPage('https://www.zhipin.com/web/chat/recommend');
  const res = await greetViaRecommend(needGreet);
  const left = res.remaining || [];
  for (const c of left) {
    await gotoPage('https://www.zhipin.com/web/chat/recommend');
    await greetViaSearch(c);
  }
} else {
  console.log('\n【打招呼】前 N 名都已联系过，跳过');
}

// ── 2. 统一发消息 + 求附件简历 ──────────────────────────────────────
console.log(`\n【发消息 + 求附件简历】`);
const text = args.message || DEFAULT_MESSAGE;
let sent = 0;
let skipped = 0;
let failed = 0;

for (const c of targets) {
  const q = quota()?.send;
  if (q && q.limit - q.used <= 0) {
    console.log('  今日消息配额已用完，停止');
    break;
  }
  if (c.resumeReceived) {
    console.log(`  · ${c.name}：已收到简历，跳过`);
    skipped += 1;
    continue;
  }

  await gotoPage(CHAT_URL);
  await sleep(1_000);
  await sleep(args.gapMs);

  const r = runCli(
    ['send', '--to', c.name, '-t', text, '--request-resume', '--confirm', '--json'],
    300_000,
  );
  const ok = /"executed"\s*:\s*true/.test(r.out);
  if (ok) {
    sent += 1;
    upsertTrackedCandidate({
      name: c.name,
      geekId: c.geekId,
      job: args.job,
      askedResumeAt: new Date().toISOString(),
      event: 'asked_resume',
      eventDetail: '看板前 N 定向：发消息 + 求附件简历',
    });
    console.log(`  ✓ ${c.score ?? '-'} ${c.name}：已发消息并要求附件简历`);
  } else {
    failed += 1;
    const msg = (r.out || r.err).trim().split('\n').filter(Boolean).pop() || '未知错误';
    console.log(`  ✗ ${c.score ?? '-'} ${c.name}：${msg.slice(0, 70)}`);
  }
}

console.log(`\n完成：消息 ${sent} 人，跳过 ${skipped} 人，失败 ${failed} 人`);
