/**
 * 从简历文件名推断候选人姓名。
 *
 * 常见命名：
 *   51job_郑文洁_新媒体运营专员ai方向(174278155).pdf
 *   【ai应用开发工程师_上海 10-14K】包钰涵 5年.pdf
 *   朱振阳 26年应届生 (1).pdf
 */

import { basename, extname } from 'node:path';

/** 岗位/城市/年份等不是人名的词 */
export const NOISE_NAME_TOKENS = new Set([
  '51job',
  'boss',
  '简历',
  '求职',
  '应聘',
  '新媒体',
  '运营',
  '专员',
  '实习生',
  '实习',
  '上海',
  '北京',
  '深圳',
  '杭州',
  '广州',
  '方向',
  '讲解员',
  '导游',
  '导览',
  '测试',
  '简历pdf',
  'ai',
  '2024',
  '2025',
  '2026',
]);

/** 从文件名推断姓名：`51job_郑文洁_新媒体运营专员ai方向(174278155).pdf` → 郑文洁 */
export function nameFromFile(file) {
  let base = basename(file, extname(file)).replace(/\(\d+\)/g, '');

  // 去掉【ai应用开发工程师_上海 10-14K】这类岗位前缀
  base = base.replace(/【[^】]*】/g, ' ').replace(/\[[^\]]*\]/g, ' ');
  // 去掉尾部的年限 / 应届描述（5年、1年以内、26年应届生…），否则会抽出「年应届生」这种垃圾
  base = base.replace(/\s*\d+\s*年\s*(以内|应届生|经验)?\s*$/g, ' ');
  base = base.replace(/\s*(应届生|实习生|实习|兼职)\s*$/g, ' ');

  const tokens = base
    .split(/[_\-—\s]+/)
    .map((t) => t.replace(/^\d+|\d+$/g, '').trim())
    .filter(Boolean);
  const cjk = tokens.filter(
    (t) => /^[\u4e00-\u9fa5]{2,4}$/.test(t) && !NOISE_NAME_TOKENS.has(t.toLowerCase()),
  );
  if (cjk[0]) return cjk[0];

  // 没有中文名时退回英文名（BOSS 上有人直接用英文名，如 Jeffrey）
  const latin = tokens.filter(
    (t) => /^[A-Z][a-zA-Z]{1,19}$/.test(t) && !NOISE_NAME_TOKENS.has(t.toLowerCase()),
  );
  return latin[0] || '';
}

/**
 * BOSS 上候选人隐藏真名时，文件名会是「王先生」「李女士」这类匿名形式。
 * 这种名字不能直接当台账 key：台账里往往已有同名的另一个人。
 */
export function isAnonymousName(name) {
  return /^[\u4e00-\u9fa5]{1,2}(先生|女士|同学|老师|小姐)$/.test(String(name || '').trim());
}

/** 匿名名里的姓氏，用于校验正文里提取的真名是否属于同一个人 */
export function surnameOf(name) {
  const m = /^([\u4e00-\u9fa5]{1,2})(先生|女士|同学|老师|小姐)$/.exec(String(name || '').trim());
  return m ? m[1] : '';
}
