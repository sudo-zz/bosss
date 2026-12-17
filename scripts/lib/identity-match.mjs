/**
 * 判断两份简历是不是同一个人。
 *
 * 背景：台账按「姓名 + 岗位」建 key，同名同岗位默认视为同一人并直接覆盖。
 * 但 BOSS 上同名同岗位的候选人确实存在（不同手机号、不同简历版式），
 * 一旦覆盖就会把另一位候选人的评分与阶段悄悄抹掉。
 *
 * 判定优先级：
 *   1. 手机号 —— 两边都有手机号时，命中即同一人，完全不命中即不同人
 *   2. 邮箱   —— 两边都没有可比手机号、但都有邮箱时同理
 *   3. 正文相似度 —— 都没有联系方式时，用字符二元 Jaccard 兜底
 *
 * 设计上刻意「宁可判成同一人也不轻易拆记录」：只有拿到明确的差异证据（手机号/邮箱互不相交，
 * 或正文几乎完全不同）才认定是两个人，避免把同一人的简历改版拆成两条记录。
 */

const PHONE_RE = /1[\s-]?[3-9](?:[\s-]?\d){9}/g;
const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;

/** 去掉所有空白（含全角空格）并转小写，用于相似度比较 */
export function normalizeText(text) {
  return String(text ?? '')
    .replace(/[\s\u3000]+/g, '')
    .toLowerCase();
}

/** 抽取手机号：兼容「185 6700 7635」「185-6700-7635」以及 OCR 逐字拉开 */
export function extractPhones(text) {
  const raw = String(text ?? '').match(PHONE_RE) || [];
  return [...new Set(raw.map((s) => s.replace(/\D/g, '')))];
}

/** 抽取邮箱（要求带顶级域名，避免把「recall@k」这类噪声当成邮箱） */
export function extractEmails(text) {
  const raw = String(text ?? '').match(EMAIL_RE) || [];
  return [...new Set(raw.map((s) => s.toLowerCase()))];
}

function bigrams(text) {
  const t = normalizeText(text);
  const set = new Set();
  for (let i = 0; i < t.length - 1; i += 1) set.add(t.slice(i, i + 2));
  return set;
}

/** 字符二元 Jaccard 相似度（0~1）。同一人的简历改版通常 > 0.6，换人通常 < 0.3 */
export function textSimilarity(a, b) {
  const A = bigrams(a);
  const B = bigrams(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter += 1;
  return inter / (A.size + B.size - inter);
}

function intersects(a, b) {
  const set = new Set(b);
  return a.some((x) => set.has(x));
}

/**
 * @param {string} newText 新导入简历的正文
 * @param {string} oldText 台账里已归档简历的正文
 * @param {{ threshold?: number }} [opts]
 * @returns {{ same: boolean, reason: 'phone'|'email'|'similarity'|'empty', similarity: number }}
 */
export function judgeIdentity(newText, oldText, opts = {}) {
  const threshold = opts.threshold ?? 0.6;
  const similarity = textSimilarity(newText, oldText);

  const newPhones = extractPhones(newText);
  const oldPhones = extractPhones(oldText);
  if (newPhones.length && oldPhones.length) {
    return { same: intersects(newPhones, oldPhones), reason: 'phone', similarity };
  }

  const newEmails = extractEmails(newText);
  const oldEmails = extractEmails(oldText);
  if (newEmails.length && oldEmails.length) {
    return { same: intersects(newEmails, oldEmails), reason: 'email', similarity };
  }

  // 至少一边完全没有可比内容：无法判断，保守当作同一人
  if (!normalizeText(newText) || !normalizeText(oldText)) {
    return { same: true, reason: 'empty', similarity };
  }

  return { same: similarity >= threshold, reason: 'similarity', similarity };
}

export function isSamePerson(newText, oldText, opts = {}) {
  return judgeIdentity(newText, oldText, opts).same;
}

/** 同名并存时给看板用的区分标记：优先手机尾号，否则用序号 */
export function disambigNote(text, index) {
  const phone = extractPhones(text)[0];
  const tail = phone ? `尾号${phone.slice(-4)}` : '';
  return `（同名第${index}人${tail ? `·${tail}` : ''}）`;
}
