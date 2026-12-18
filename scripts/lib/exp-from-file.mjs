/**
 * 从 BOSS 附件简历的文件名里取工作年限。
 *
 * BOSS 导出的文件名自带年限（「张三 3年.pdf」「李四 1年以内.pdf」「王五 26年应届生.pdf」），
 * 而很多简历正文里并不写「X 年工作经验」，只靠正文会得到「经验待确认」。
 *
 *   「3年」        → { years: 3, label: '3年' }
 *   「1年以内」    → { years: 0, label: '1年以内' }（不足一年，经验分按 0 年算）
 *   「26年应届生」 → { years: 0, label: '应届生' }（这是毕业年份，不是工作年限）
 *   认不出来      → null（交给正文抽取）
 */
export function expFromFileName(file) {
  const base = String(file || '').split(/[\\/]/).pop() || '';
  if (/应届生|在校生/.test(base)) return { years: 0, label: '应届生' };

  const within = /(?<!\d)(\d{1,2})\s*年以内/.exec(base);
  if (within) return { years: 0, label: `${within[1]}年以内` };

  const m = /(?<!\d)(\d{1,2})\s*年/.exec(base);
  if (m) return { years: Number(m[1]), label: `${m[1]}年` };

  return null;
}
