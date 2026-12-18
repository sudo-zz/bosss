/**
 * 配置驱动的岗位规则打分器。
 *
 * 规则来自 `dashboard/rubric.json`（与历史 461 人评分同一套口径），
 * 因此新导入的简历可以和已有候选人横向比较。
 *
 * 结构：
 *   signals    —— 关键词正则，命中即视为 true
 *   dimensions —— 每个维度 = exclusiveGroups（互斥，只取第一个命中）+ additive（累加）+ caps（封顶）
 *   baseDimension —— 硬性条件分，按 job 参数（学历/年限/城市/薪资）计算
 *   modifiers  —— 总分修正（实习生封顶、非开发岗封顶、非目标城市扣分…）
 *   tiers      —— 分数 → 评级 → 建议阶段
 *
 * 只做可解释、可复现的规则匹配，不做任何 AI 推理。
 */

const TOKEN_RE = /\s*(\(|\)|&&|\|\||!|[A-Za-z_][A-Za-z0-9_]*)/y;

/** 把 "python && (frontend || goNode)" 这类布尔表达式安全地求值（不 eval） */
export function evalExpr(expr, vars) {
  if (!expr || typeof expr !== 'string') return false;
  const tokens = [];
  TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = TOKEN_RE.exec(expr)) !== null) {
    tokens.push(m[1]);
    if (TOKEN_RE.lastIndex >= expr.length) break;
  }
  if (!tokens.length) return false;

  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  function parseOr() {
    let left = parseAnd();
    while (peek() === '||') {
      next();
      left = parseAnd() || left;
    }
    return left;
  }

  function parseAnd() {
    let left = parseNot();
    while (peek() === '&&') {
      next();
      left = parseNot() && left;
    }
    return left;
  }

  function parseNot() {
    if (peek() === '!') {
      next();
      return !parseNot();
    }
    return parsePrimary();
  }

  function parsePrimary() {
    const t = next();
    if (t === '(') {
      const v = parseOr();
      if (peek() === ')') next();
      return v;
    }
    if (t === undefined) return false;
    return Boolean(vars[t]);
  }

  return parseOr();
}

/** 把 rubric.signals 编译成 { key: RegExp } */
export function compileSignals(rubric) {
  const out = {};
  for (const [key, pattern] of Object.entries(rubric?.signals || {})) {
    try {
      out[key] = new RegExp(String(pattern), 'i');
    } catch {
      out[key] = null;
    }
  }
  return out;
}

/**
 * 判断文本是不是「每个字符都被空格拉开」的异常排版。
 *
 * 这类 PDF（黄奕铭那份）里 `LangGraph` 会变成 `L a n g G r a p h`，
 * 关键词全部匹配不上，分数会假性很低。
 *
 * 用「相邻字符被单个空格隔开」的比例判断：实测异常排版约 0.32，
 * 正常简历都在 0.06 以下，阈值取 0.15。
 */
export function spacedRatio(text) {
  const t = String(text || '');
  const chars = t.replace(/\s+/g, '').length;
  if (chars < 200) return 0;
  const pairs = (t.match(/[\u4e00-\u9fa5A-Za-z0-9]\s[\u4e00-\u9fa5A-Za-z0-9]/g) || []).length;
  return pairs / chars;
}

const SPACED_THRESHOLD = 0.15;

/** 把字间空格收拢：`L a n g G r a p h` → `LangGraph` */
export function collapseSpacedText(text) {
  return String(text || '').replace(
    /(?:[\u4e00-\u9fa5A-Za-z0-9]\s+){2,}[\u4e00-\u9fa5A-Za-z0-9]/g,
    (chunk) => chunk.replace(/\s+/g, ''),
  );
}

export function matchSignals(text, compiled) {
  const hits = {};
  const t = String(text || '');
  // 只在确认是异常排版时才收拢字距。
  // 无条件收拢会误伤正常文本（`Function Calling` 会被合并成 `FunctionCalling`，
  // 而规则里有 `function calling` 这类带空格的关键词）。
  const spaced = spacedRatio(t) >= SPACED_THRESHOLD;
  const collapsed = spaced ? collapseSpacedText(t) : '';
  for (const [key, re] of Object.entries(compiled)) {
    if (!re) {
      hits[key] = false;
      continue;
    }
    hits[key] = re.test(t) || (spaced && re.test(collapsed));
  }
  return hits;
}

function norm(v) {
  return String(v ?? '').replace(/\s+/g, ' ').trim();
}

const EDU_WORDS = ['博士', '硕士', '本科', '大专', '高中', '中专'];

/**
 * 抽取学历，按上下文可信度分级：
 *   1. 「学历：本科」这类显式字段
 *   2. 「教育经历 / 教育背景」区块
 *   3. 学校名（大学/学院/学校）后面紧跟的一小段
 *   4. 全文兜底（保持旧行为）
 *
 * 不能一上来就全文找关键词：项目名里的「陶博士金融」会把人判成博士。
 * 同一段里多个学历词并存时取最高学历。
 */
export function extractEducation(text) {
  const t = String(text || '');
  const pickIn = (chunk) => EDU_WORDS.find((w) => chunk.includes(w)) || '';

  const field = /(?:学历|学位)\s*[：:]\s*([^\n，,。|｜]{0,8})/.exec(t)?.[1] || '';
  if (pickIn(field)) return pickIn(field);

  const section = /教育(?:经历|背景|情况)[\s\S]{0,160}/.exec(t)?.[0] || '';
  if (pickIn(section)) return pickIn(section);

  const nearSchool = /[\u4e00-\u9fa5]{2,12}(?:大学|学院|学校)[\s\S]{0,24}/.exec(t)?.[0] || '';
  if (pickIn(nearSchool)) return pickIn(nearSchool);

  return pickIn(t);
}

/** 从文本里粗提硬性条件，够不到就用调用方给的 facts 兜底 */
export function extractHardFacts(text, facts = {}) {
  const t = String(text || '');
  const pick = (re) => re.exec(t)?.[1] ?? '';

  const edu = extractEducation(t) || facts.edu || '';
  // 正文里的「1年以内工作经验」也要按 0 年算，所以先单独识别「N年以内」
  const withinText = /(\d{1,2})\s*年以内/.exec(t);
  const expRaw =
    facts.exp ||
    (withinText ? `${withinText[1]}年以内` : pick(/(\d{1,2})\s*年(?:以上)?(?:工作|开发|经验)/)) ||
    '';
  // 「1年以内」按 0 年算，不能因为文案里带数字就当成整年经验
  const withinYears = /(\d{1,2})\s*年以内/.exec(expRaw);
  const years = withinYears
    ? 0
    : expRaw
      ? Number(String(expRaw).replace(/[^\d]/g, ''))
      : NaN;
  const city = facts.city || pick(/(上海|北京|杭州|深圳|广州|苏州|南京|成都|武汉)/) || '';
  const salary = facts.salary || pick(/(\d{1,2}\s*[-~]\s*\d{1,2}\s*[Kk])/) || '';

  return {
    edu,
    years: Number.isFinite(years) ? years : null,
    // 展示用文案：facts 给了「3年」「应届生」就直接用，纯数字则补成「3年经验」
    expText: expRaw ? (/^\d+$/.test(expRaw) ? `${expRaw}年经验` : expRaw) : '',
    city,
    salary,
    salaryLow: salary ? Number(String(salary).split(/[-~]/)[0].replace(/[^\d]/g, '')) : null,
  };
}

/** base 维度：学历 / 年限 / 城市 / 薪资，按 rubric.job 的参数打分，满分 baseDimension.maxScore */
export function scoreBase(rubric, hard) {
  const job = rubric?.job || {};
  const max = rubric?.baseDimension?.maxScore ?? 10;
  let s = 0;

  // 学历 4
  if (/博士|硕士|本科/.test(hard.edu)) s += 4;
  else if (/大专/.test(hard.edu)) s += job.allowCollege ? 2 : 1;

  // 年限 3
  const [lo, hi] = job.expIdealRange || [1, 4];
  const senior = job.expSeniorCutoff ?? 8;
  if (hard.years === null) s += 1.5;
  else if (hard.years >= lo && hard.years <= hi) s += 3;
  else if (hard.years < lo) s += 1.5;
  else if (hard.years <= senior) s += 2;
  else s += 0.5;

  // 目标城市 2
  const targets = [job.targetCity, ...(job.cityAliases || [])].filter(Boolean);
  if (targets.some((c) => hard.city.includes(c))) s += 2;

  // 薪资 1
  const targetMax = job.salaryTargetMax ?? 19;
  const softMax = job.salarySoftMax ?? 22;
  if (hard.salaryLow === null) s += 0.5;
  else if (hard.salaryLow <= targetMax) s += 1;
  else if (hard.salaryLow <= softMax) s += 0.5;

  return Math.max(0, Math.min(max, Math.round(s)));
}

/** 按 rubric.dimensions 的配置给每个维度打分 */
export function scoreDimensions(rubric, hits) {
  const dimensions = {};
  const highlights = [];
  const risks = [];

  for (const dim of rubric?.dimensions || []) {
    let s = 0;
    let cap = dim.maxScore;

    // 互斥组：按配置顺序取第一个命中的
    for (const group of dim.exclusiveGroups || []) {
      let taken = false;
      for (const rule of group) {
        if (evalExpr(rule.when, hits)) {
          s += rule.points || 0;
          if (rule.highlight) highlights.push(rule.highlight);
          taken = true;
          break;
        }
      }
      if (taken) break;
    }

    // 累加项
    for (const rule of dim.additive || []) {
      if (evalExpr(rule.when, hits)) {
        s += rule.points || 0;
        if (rule.highlight) highlights.push(rule.highlight);
      }
    }

    // 封顶
    for (const rule of dim.caps || []) {
      if (evalExpr(rule.when, hits)) {
        if (typeof rule.maxScore === 'number') cap = Math.min(cap, rule.maxScore);
        if (rule.risk) risks.push(rule.risk);
      }
    }

    dimensions[dim.key] = Math.max(0, Math.min(cap, s));
  }

  return { dimensions, highlights, risks };
}

export function resolveTier(rubric, score) {
  const tiers = rubric?.tiers || {};
  const ordered = Object.entries(tiers)
    .map(([key, v]) => ({ key, ...v }))
    .sort((a, b) => (b.min ?? 0) - (a.min ?? 0));
  const hit = ordered.find((t) => score >= (t.min ?? 0));
  return hit || { key: 'C', label: 'C级 · 暂不匹配', stage: 'new' };
}

/**
 * 用 rubric 给一份简历打分。
 *
 * @param rubric  dashboard/rubric.json 的内容
 * @param input   { text, facts, hasAttachment }
 * @returns { score, dimensions, tier, tierLabel, stage, highlights, risks, reason, summary }
 */
export function scoreWithRubric(rubric, input) {
  const text = norm(input?.text);
  const compiled = compileSignals(rubric);
  const hits = matchSignals(text, compiled);
  const hard = extractHardFacts(text, input?.facts || {});

  const { dimensions, highlights, risks } = scoreDimensions(rubric, hits);
  const baseKey = rubric?.baseDimension?.key || 'base';
  dimensions[baseKey] = scoreBase(rubric, hard);

  let total = Object.values(dimensions).reduce((a, b) => a + b, 0);
  let capTotal = 100;
  const mod = rubric?.modifiers || {};

  // 非目标城市扣分
  const targets = [rubric?.job?.targetCity, ...(rubric?.job?.cityAliases || [])].filter(Boolean);
  const inTargetCity = targets.some((c) => hard.city.includes(c));
  if (!inTargetCity && hard.city) {
    total -= mod.nonTargetCityPenalty ?? 0;
    risks.push(`非目标城市（${hard.city}），需确认能否到岗`);
  }

  // 大专扣分
  if (!rubric?.job?.allowCollege && /大专/.test(hard.edu)) {
    total -= mod.collegePenalty ?? 0;
    risks.push('学历为大专，低于本科要求');
  }

  // 期望薪资达到/超过预算上限（可选开关：需同时配置 job.salaryWarnMin 与 modifiers.salaryOverBudgetPenalty）
  const warnMin = rubric?.job?.salaryWarnMin;
  if (
    typeof warnMin === 'number' &&
    hard.salaryLow !== null &&
    hard.salaryLow >= warnMin &&
    mod.salaryOverBudgetPenalty
  ) {
    total -= mod.salaryOverBudgetPenalty;
    risks.push(
      `期望薪资 ${hard.salary} 已达/超过预算上限 ${rubric?.job?.salaryTargetMax ?? ''}K，需确认`,
    );
  }

  // 实习生封顶
  const intern = new RegExp(mod.internSignal || '$^', 'i').test(text);
  const graduated = new RegExp(mod.graduatedOverride || '$^', 'i').test(text);
  if (intern && !graduated && mod.internCap) {
    capTotal = Math.min(capTotal, mod.internCap);
    risks.push('疑似在校/实习，需确认能否全职到岗');
  }

  // 非开发岗封顶
  const nonDevRole = new RegExp(mod.nonDevRoleRegex || '$^', 'i').test(text);
  const devEvidence = evalExpr(mod.devEvidenceSignals || '', hits);
  if (nonDevRole && !devEvidence && mod.nonDevCap) {
    capTotal = Math.min(capTotal, mod.nonDevCap);
    risks.push('简历未体现开发技术栈');
  }

  // 有附件简历加分
  if (input?.hasAttachment && mod.resumeAttachmentBonus) {
    total += mod.resumeAttachmentBonus;
    highlights.push('已提供完整附件简历');
  }

  const score = Math.max(0, Math.min(capTotal, Math.round(total)));
  const tier = resolveTier(rubric, score);

  const uniq = (arr) => Array.from(new Set(arr.filter(Boolean)));
  const hl = uniq(highlights).slice(0, 6);
  const rk = uniq(risks).slice(0, 4);

  return {
    score,
    dimensions,
    tier: tier.key,
    tierLabel: tier.label,
    stage: tier.stage || 'new',
    highlights: hl,
    risks: rk,
    reason: `${hl.length ? hl.slice(0, 3).join('、') : '基础条件基本符合'}${rk.length ? `。待确认：${rk[0]}` : ''}。`,
    summary: `${[hard.edu, hard.expText || (hard.years !== null ? `${hard.years}年经验` : '经验待确认'), hard.city].filter(Boolean).join(' · ')}`,
    hard,
  };
}
