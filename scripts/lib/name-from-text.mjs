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
function scanNameInText(text) {
  // 窗口取 24 行：有些简历开头是一堆图片占位符，真名会排到很后面
  // （实测「董 鑫 瑞」在第 18 行）。误判由下面的 SECTION_WORDS / 噪声词 / 姓氏校验兜住。
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 24);
  for (const line of lines) {
    const bare = /^([\u4e00-\u9fa5]{2,4})$/.exec(line);
    if (bare && !NOISE_NAME_TOKENS.has(bare[1]) && !SECTION_WORDS.has(bare[1])) return bare[1];

    // 空格分隔的姓名：`董 鑫 瑞` / `冯 云 轩`（PDF 排版常把字距拉开）
    const spaced = /^([\u4e00-\u9fa5](?:\s+[\u4e00-\u9fa5]){1,3})$/.exec(line);
    if (spaced) {
      const joined = spaced[1].replace(/\s+/g, '');
      if (!NOISE_NAME_TOKENS.has(joined) && !SECTION_WORDS.has(joined)) return joined;
    }

    // 中英混排：`高星 Jeffrey Gao` —— 取中文部分
    const mixed = /^([\u4e00-\u9fa5]{2,4})\s+[A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?$/.exec(line);
    if (mixed && !NOISE_NAME_TOKENS.has(mixed[1]) && !SECTION_WORDS.has(mixed[1])) return mixed[1];

    // 字段式：`姓 名 ： 杨学华 年 龄 ： 22岁` —— 姓名后面可能紧跟下一个字段，
    // 所以不能要求行尾；截到第一个字段词之前，剩下的 2~4 个中文字才是名字
    const field = /^姓\s*名\s*[：:]\s*([\u4e00-\u9fa5]+)/.exec(line);
    if (field) {
      let raw = field[1];
      for (const word of FIELD_WORDS) {
        const at = raw.indexOf(word);
        if (at >= 2) raw = raw.slice(0, at);
      }
      if (/^[\u4e00-\u9fa5]{2,4}$/.test(raw) && !NOISE_NAME_TOKENS.has(raw)) return raw;
    }
  }
  return '';
}

/**
 * 决定候选人姓名。
 *
 * 两种情况不能直接用文件名：
 * 1. 文件名是「王先生」这类匿名名——台账里往往已有同名的另一个人，直接写入会覆盖那条记录。
 *    改为从正文首行取真名，且要求姓氏一致，避免把「王先生」的简历错安到「李先生」头上。
 * 2. 文件名是 BOSS 昵称（如「月明」），正文里根本没有这个名字，却反复出现另一个真名。
 *    这种只要求正文候选名在全文出现多次，才认为它才是真名。
 */
function nameFromText(text, fileHint) {
  const fromText = scanNameInText(text);
  if (!fileHint) return fromText;

  if (isAnonymousName(fileHint)) {
    const surname = surnameOf(fileHint);
    if (fromText && (!surname || fromText.startsWith(surname))) {
      console.log(`  · 文件名是匿名「${fileHint}」，正文真名为「${fromText}」，按真名入库`);
      return fromText;
    }
    return fileHint;
  }

  if (!fromText || fromText === fileHint) return fileHint;

  // BOSS 上只显示了名（鑫瑞 → 董鑫瑞）：正文候选名包含文件名给的名字，
  // 说明是同一个人的全名，直接补全，不受出现次数限制
  if (fromText.includes(fileHint) && fromText.length > fileHint.length) {
    console.log(`  · 文件名「${fileHint}」是名的一部分，正文全名「${fromText}」，按全名入库`);
    return fromText;
  }

  // 昵称场景：文件名给的名字在正文里一次都没出现，而正文候选名反复出现
  if (!text.includes(fileHint)) {
    const hits = text.split(fromText).length - 1;
    if (hits >= 2) {
      console.log(
        `  · 文件名「${fileHint}」在正文中未出现，正文真名「${fromText}」出现 ${hits} 次，按真名入库`,
      );
      return fromText;
    }
  }

  return fileHint;
}

export { scanNameInText, nameFromText };
