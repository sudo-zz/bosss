/**
 * 从简历正文里抽期望薪资。
 *
 * 必须带上下文词（期望薪资 / 期望月薪 / 薪资要求 / 月薪 / 薪资），
 * 否则会把年份区间当成薪资——实测「2024-2027 长春大学」被抽成薪资 2024-2027，
 * 进而误判「期望薪资超预算」。
 */
export function pickSalaryFromText(text) {
  const t = String(text || '');
  const CTX = '(?:期望薪资|期望月薪|薪资要求|薪资期望|期望薪酬|月薪|薪资)';
  const RANGE = '(\\d{1,2}(?:\\.\\d+)?\\s*[-~–—]\\s*\\d{1,2}(?:\\.\\d+)?\\s*[Kk]|\\d{3,5}\\s*[-~–—]\\s*\\d{3,5}\\s*(?:元(?:/月)?|/月|月薪)?)';
  const SINGLE = '(\\d{1,2}(?:\\.\\d+)?\\s*[Kk])';

  const range = new RegExp(`${CTX}\\s*[：:]?\\s*${RANGE}`).exec(t);
  if (range) return range[1].replace(/\s+/g, '');
  const single = new RegExp(`${CTX}\\s*[：:]?\\s*${SINGLE}`).exec(t);
  if (single) return single[1].replace(/\s+/g, '');
  return '';
}
