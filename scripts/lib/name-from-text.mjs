/**
 * 从简历正文推断候选人真名。
 *
 * BOSS 上的文件名有三种情况不能直接当台账 key：
 *   匿名名（王先生 / 李女士）—— 台账里往往已有同名的另一个人，直接写入会覆盖
 *   昵称（月明）—— 正文里根本没有这个名字，反复出现的是真名
 *   字段式版式（姓 名 ： 杨学华 年 龄 ： 22岁）—— 名字和下一个字段挤在同一行
 */

import { isAnonymousName, surnameOf, NOISE_NAME_TOKENS } from './name-from-file.mjs';

/** 区块标题等不是人名的常见词 */
const SECTION_WORDS = new Set([
  '教育背景',
  '教育经历',
  '工作经历',
  '实习经历',
  '项目经历',
  '自我评价',
  '专业技能',
  '基本信息',
  '联系方式',
  '求职意向',
  '荣誉奖项',
  '获奖经历',
  '个人优势',
  '个人简历',
  '个人概述',
  '个人简介',
  '个人技能',
  '技能特长',
  '工作职责',
  '求职岗位',
  '基本资料',
  '项目职责',
  '项目经验',
  '项目介绍',
  '项目描述',
  '负责模块',
  '技术栈',
  '主修课程',
  '荣誉奖项',
  '在校经历',
  '掌握技能',
  '语言能力',
  '证书奖励',
]);

/** 简历里紧跟在姓名后面的其他字段名，用来把名字从同一行里切出来 */
const FIELD_WORDS = ['年龄', '性别', '电话', '邮箱', '籍贯', '现居', '求职', '工作', '期望', '学历'];

/**
 * 正文前若干行里像人名的 2~4 字中文串。
 *
 * 两种版式都要认：
 *   整行就是名字（`万驰成`）
 *   字段式（`姓 名 ： 杨学华` / `姓名：杨学华`，中间可能有空格）
 */
function scanNameCandidates(text) {
  // 窗口取 40 行：有些简历开头是一堆图片占位符或排版碎片，真名会排到很后面
  // （实测「董 鑫 瑞」第 18 行、「石 云 凡」第 35 行）。
  // 误判由 SECTION_WORDS / 噪声词过滤，外加 nameFromText 里「优先选与文件名一致」兜住。
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 40);

  const out = [];
  const push = (v) => {
    if (v && !NOISE_NAME_TOKENS.has(v) && !SECTION_WORDS.has(v) && !out.includes(v)) out.push(v);
  };

  for (const line of lines) {
    const bare = /^([\u4e00-\u9fa5]{2,4})$/.exec(line);
    if (bare) push(bare[1]);

    // 空格分隔的姓名：`董 鑫 瑞` / `冯 云 轩`（PDF 排版常把字距拉开）
    const spaced = /^([\u4e00-\u9fa5](?:\s+[\u4e00-\u9fa5]){1,3})$/.exec(line);
    if (spaced) push(spaced[1].replace(/\s+/g, ''));

    // 中英混排：`高星 Jeffrey Gao` —— 取中文部分
    const mixed = /^([\u4e00-\u9fa5]{2,4})\s+[A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?$/.exec(line);
    if (mixed) push(mixed[1]);

    // 字段式：`姓 名 ： 杨学华 年 龄 ： 22岁` —— 姓名后面可能紧跟下一个字段，
    // 所以不能要求行尾；截到第一个字段词之前，剩下的 2~4 个中文字才是名字
    const field = /^姓\s*名\s*[：:]\s*([\u4e00-\u9fa5]+)/.exec(line);
    if (field) {
      let raw = field[1];
      for (const word of FIELD_WORDS) {
        const at = raw.indexOf(word);
        if (at >= 2) raw = raw.slice(0, at);
      }
      if (/^[\u4e00-\u9fa5]{2,4}$/.test(raw)) push(raw);
    }
  }
  return out;
}

/** 正文里第一个像人名的串（兼容旧调用） */
function scanNameInText(text) {
  return scanNameCandidates(text)[0] || '';
}

/**
 * 「姓名 + 性别 + 年龄/籍贯」同行的强身份版式：`薛橙 女 | 25岁 | 籍贯：西安`。
 *
 * 这类行里的名字只出现一次，但身份信号足够强，昵称场景下可以直接采用
 * （普通的正文候选名仍要求出现 ≥2 次，避免把偶然词当人名）。
 */
function scanIdentityCandidates(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 40);

  const out = [];
  const push = (name) => {
    if (!name) return;
    if (NOISE_NAME_TOKENS.has(name) || SECTION_WORDS.has(name)) return;
    if (!out.includes(name)) out.push(name);
  };
  const GENDER_LINE = /^[|｜/]?\s*(?:男|女)\s*[|｜/，,、·]?\s*(?:\d{2}\s*岁|年龄|籍贯)/;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    // 同一行：薛橙 女 | 25岁 | 籍贯：西安
    const m =
      /^([\u4e00-\u9fa5]{2,4})\s*[|｜/·]?\s*(?:男|女)\s*[|｜/，,、·]?\s*(?:\d{2}\s*岁|年龄|籍贯)/.exec(
        line,
      );
    if (m) {
      push(m[1]);
      continue;
    }
    // 分两行（PDF 排版常见）：第 i 行只有姓名，下一行是「女 | 25岁 | 籍贯：…」
    if (/^[\u4e00-\u9fa5]{2,4}$/.test(line) && lines[i + 1] && GENDER_LINE.test(lines[i + 1])) {
      push(line);
    }
  }
  return out;
}

/**
 * 决定候选人姓名。
 *
 * 文件名有几种情况不能直接当台账 key：
 * 1. 匿名名（王先生）—— 台账里往往已有同名的另一个人，直接写入会覆盖那条记录。
 *    改为从正文取真名，且要求姓氏一致，避免把「王先生」的简历错安到「李先生」头上。
 * 2. BOSS 上只显示名（鑫瑞 → 董鑫瑞）—— 正文候选名包含文件名给的名字，补全为全名。
 * 3. BOSS 昵称（月明）—— 文件名在正文零出现，而另一个真名反复出现。
 *
 * 收集全部候选而不是只看第一个：正文前面常有排版碎片或区块词，
 * 只取第一个候选会被它们带偏（「石云凡」那份第一个候选是「项目职责」）。
 */
function nameFromText(text, fileHint) {
  const candidates = scanNameCandidates(text);
  if (!fileHint) return candidates[0] || '';

  // 文件名给的名字在候选里出现过，说明它就是真名（哪怕正文是「石 云 凡」这种带空格的写法）
  if (candidates.includes(fileHint)) return fileHint;

  if (isAnonymousName(fileHint)) {
    const surname = surnameOf(fileHint);
    const hit = candidates.find((c) => !surname || c.startsWith(surname));
    if (hit) {
      console.log(`  · 文件名是匿名「${fileHint}」，正文真名为「${hit}」，按真名入库`);
      return hit;
    }
    return fileHint;
  }

  // BOSS 上只显示了名：正文候选名包含文件名给的名字，说明是同一个人的全名
  const longer = candidates.find((c) => c.includes(fileHint) && c.length > fileHint.length);
  if (longer) {
    console.log(`  · 文件名「${fileHint}」是名的一部分，正文全名「${longer}」，按全名入库`);
    return longer;
  }

  // 昵称场景：文件名给的名字在正文里一次都没出现，而某个候选名反复出现
  if (!text.includes(fileHint)) {
    for (const c of candidates) {
      const hits = text.split(c).length - 1;
      if (hits >= 2) {
        console.log(
          `  · 文件名「${fileHint}」在正文中未出现，正文真名「${c}」出现 ${hits} 次，按真名入库`,
        );
        return c;
      }
    }
    // 强身份版式（姓名+性别+年龄同行）出现一次即可信
    const strong = scanIdentityCandidates(text).find((c) => c !== fileHint);
    if (strong) {
      console.log(
        `  · 文件名「${fileHint}」在正文中未出现，正文强身份行「${strong}」按真名入库`,
      );
      return strong;
    }
  }

  return fileHint;
}

export { scanNameCandidates, scanIdentityCandidates, scanNameInText, nameFromText };
