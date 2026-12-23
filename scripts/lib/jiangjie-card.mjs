/**
 * 把外部 PDF 简历文本转成讲解员预设打分器（scripts/lib/score-presets.mjs）认识的卡片结构。
 *
 * 讲解员岗的 199 位历史候选人是用 scoreJiangjie 按 BOSS 卡片数据打的分，
 * 新导入的附件简历必须走同一个打分器，分数才能横向比较。
 * 区别只在数据来源：卡片来自 BOSS 快照，这里来自 PDF 正文。
 *
 * 卡片字段（scoreJiangjie 用到的）：
 *   baseInfo   「24岁 / 2年 / 本科」这类硬条件串，parseBase 从中抽年龄/年限/学历/求职状态
 *   salary     期望薪资，如「8-13K」
 *   experience 工作/实习/校园/项目经历正文（决定 guide 等维度）
 *   advantage  个人优势/自我评价/技能正文
 *   expect     求职意向
 *   canGreet   外部简历没有「能不能打招呼」这回事，置 true 避免打分器记一条假风险
 */
import { extractEducation } from './rubric-scorer.mjs';
import { expFromFileName } from './exp-from-file.mjs';

/** 常见区块标题：命中即切分 */
const SECTION_TITLES = [
  '工作经历',
  '实习经历',
  '工作与实习经历',
  '工作及实习经历',
  '校园经历',
  '在校经历',
  '项目经历',
  '实践经历',
  '个人优势',
  '自我评价',
  '个人技能',
  '专业技能',
  '核心技能',
  '技能特长',
  '掌握技能',
  '教育背景',
  '教育经历',
  '荣誉奖项',
  '获奖经历',
  '证书',
  '语言能力',
  '求职意向',
  '个人信息',
  '基本信息',
];

const EXPERIENCE_TITLES = /工作经历|实习经历|工作与实习|工作及实习|校园经历|在校经历|项目经历|实践经历/;
const ADVANTAGE_TITLES = /个人优势|自我评价|个人技能|专业技能|核心技能|技能特长|掌握技能/;

const TITLE_RE = new RegExp(`^(${SECTION_TITLES.join('|')})\\s*(?:[：:]\\s*)?(.*)$`);

/** 按区块标题切分正文；标题后面同行剩下的内容归入该区块 */
export function splitSections(text) {
  const out = [];
  let current = { title: '', body: [] };
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = TITLE_RE.exec(line);
    if (m) {
      if (current.title || current.body.length) out.push({ title: current.title, body: current.body.join('\n') });
      current = { title: m[1], body: m[2] ? [m[2]] : [] };
      continue;
    }
    current.body.push(line);
  }
  if (current.title || current.body.length) out.push({ title: current.title, body: current.body.join('\n') });
  return out.filter((s) => s.body.trim());
}

function joinSections(sections, re) {
  return sections
    .filter((s) => re.test(s.title))
    .map((s) => s.body)
    .join('\n');
}

function pickAge(text) {
  return /(\d{2})\s*岁/.exec(text)?.[1] || '';
}

function pickSalary(text) {
  const m = /(?:期望薪资|薪资要求|期望月薪)\s*[：:]\s*([^\n，,。|｜]{2,14})/.exec(text);
  if (!m) return '';
  const range = /(\d{1,2}(?:\.\d+)?\s*[-~]\s*\d{1,2}(?:\.\d+)?\s*[Kk])/.exec(m[1]);
  if (range) return range[1].replace(/\s+/g, '');
  const single = /(\d{1,2}(?:\.\d+)?\s*[Kk])/.exec(m[1]);
  return single ? single[1].replace(/\s+/g, '') : '';
}

function pickExpect(text) {
  const m = /(?:求职意向|求职岗位|应聘岗位)\s*[：:]\s*([^\n|｜]{2,24})/.exec(text);
  return m ? m[1].trim() : '';
}

function pickStatus(text) {
  const m = /(离职-随时到岗|在职-月内到岗|在职-暂不考虑)/.exec(text);
  return m ? m[1] : '';
}

/**
 * @param {{ text: string, file?: string }} input
 * @returns {Record<string, any>} scoreJiangjie 的输入卡片
 */
export function buildJiangjieCard({ text, file = '' }) {
  const raw = String(text || '');
  const sections = splitSections(raw);

  const experience = joinSections(sections, EXPERIENCE_TITLES);
  const advantage = joinSections(sections, ADVANTAGE_TITLES);

  const edu = extractEducation(raw);
  const age = pickAge(raw);
  const status = pickStatus(raw);
  const fresh = /应届生|在校生/.test(file) || /应届生/.test(raw.slice(0, 400));

  // 年限：文件名（BOSS 字段）优先，其次正文「工作时长：3年」「3年工作经验」
  const fromFile = expFromFileName(file);
  let years = fromFile ? fromFile.years : null;
  if (years === null) {
    const m = /(?:工作时长|工作年限)\s*[：:]\s*(\d{1,2})\s*年/.exec(raw) || /(\d{1,2})\s*年(?:以上)?(?:工作|从业)?经验/.exec(raw);
    if (m) years = Number(m[1]);
  }

  const baseInfo = [
    age ? `${age}岁` : '',
    fresh ? '应届生' : years !== null ? `${years}年` : '',
    edu,
    status,
  ]
    .filter(Boolean)
    .join(' / ');

  return {
    baseInfo,
    salary: pickSalary(raw),
    // 一个区块都没识别出来时退回全文，宁可略高也不要漏掉经历
    experience: experience || raw,
    advantage,
    highlights: [],
    expect: pickExpect(raw),
    canGreet: true,
    hasHistoryChat: true,
  };
}

/** 讲解员导入用的阶段：与其它岗位的规则评分保持同一套分数线 */
export function stageForScore(score) {
  if (score >= 66) return 'shortlisted';
  if (score >= 48) return 'screened';
  return 'new';
}

/** 机构/岗位词：抽出来的「公司 岗位」必须像一回事，否则宁可不要这一句 */
const ORG_RE = /公司|集团|学院|大学|学校|剧院|博物院|博物馆|美术馆|科技馆|天文馆|中心|工作室|事务所|协会|委员会|局|台|社|店|院|所|馆|站|队|部|教育|文化|科技|传媒|网络|信息|咨询|服务|管理|发展/;
const BAD_WORK_RE = /[。；]|、|学历|民族|年龄|出生|电话|邮箱|姓名|专业[：:]|课程|主修|经历|背景|评价|优势|技能|荣誉|获奖|参与|负责|担任|组织|协助|完成|开展/;

function plausibleWork(raw) {
  const v = String(raw || "").replace(/[|｜]/g, " ").replace(/\s+/g, " ").trim().slice(0, 28);
  if (v.length < 4) return "";
  if (BAD_WORK_RE.test(v)) return "";
  if (!ORG_RE.test(v)) return "";
  return v;
}

/** 取经历里最像「公司/岗位」的一行，供摘要使用；取不到返回空串 */
export function compactWork(experience) {
  const lines = String(experience || "")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const dateRe = /(?:19|20)\d{2}\s*[.\-/年]/;

  for (let i = 0; i < lines.length; i += 1) {
    if (!dateRe.test(lines[i])) continue;
    // 同一行里日期后面的内容：2025.9-2026.6 上海南栖剧院 艺术教育实习生
    const same = lines[i]
      .replace(
        /^.*?(?:19|20)\d{2}\s*[.\-/年]\s*\d{0,2}\s*(?:[-–~—至]\s*(?:(?:19|20)\d{2}\s*[.\-/年]\s*\d{0,2}|至今))?\s*/,
        "",
      )
      .trim();
    if (same && !dateRe.test(same)) {
      const ok = plausibleWork(same);
      if (ok) return ok;
    }
    const next = lines[i + 1];
    if (next && !dateRe.test(next) && next.length <= 40) {
      const ok = plausibleWork(next);
      if (ok) return ok;
    }
  }
  return "";
}

/**
 * 摘要：沿用讲解员历史口径（年龄·学历·经验，最近在XX），
 * 但把多行正文压成一行——预设原来的 summary 会把整段经历塞进去。
 */
export function summarizeCard(card, scored) {
  const info = String(card?.baseInfo || "");
  const age = /(\d{2})岁/.exec(info)?.[1] || "";
  const edu = extractEducation(info) || /(本科|硕士|博士|大专|高中|中专)/.exec(info)?.[1] || "";
  const fresh = /应届生/.test(info);
  const years = /(\d{1,2})年/.exec(info)?.[1];
  const expText = fresh ? "应届" : years ? `${years}年经验` : "经验待确认";
  const work = compactWork(card?.experience || "");
  const hl = (scored?.highlights || []).slice(0, 2).join("、");
  return `${age ? `${age}岁` : "年龄待确认"}·${edu || "学历待确认"}·${expText}${work ? `，最近在${work}` : ""}${hl ? `，${hl}` : ""}。`;
}
