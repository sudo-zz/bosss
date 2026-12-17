/**
 * 同名候选人的落库决策：更新已有记录，还是并存一条新记录。
 *
 * 台账按「姓名 + 岗位」建 key，默认同名同岗位就是同一个人。
 * 但 BOSS 上同名同岗位的两个人确实存在，一旦直接覆盖，另一位的评分与阶段就被悄悄抹掉。
 * 这里把决策集中成一个纯函数，便于单测，也避免逻辑散落在导入脚本里。
 */
import { disambigNote, judgeIdentity } from './identity-match.mjs';

/** 台账 key 里的「#N」后缀 → 归档文件名的同名后缀，保证两个同名的人各有一份文件 */
export function archiveBaseFromId(id, name) {
  const m = /#(\d+)$/.exec(String(id || ''));
  return m ? `${name}#${m[1]}` : name;
}

/**
 * @param {object} params
 * @param {string} params.name 识别出的姓名
 * @param {string} params.job 导入岗位
 * @param {string} params.text 新简历正文
 * @param {Array<{id:string,name:string,job?:string,summary?:string}>} params.sameName 台账里所有同名记录
 * @param {(c:any)=>Promise<string>} params.readArchivedText 读某条记录已归档简历正文，读不到返回空串
 * @returns {Promise<{
 *   explicitId: string,
 *   archiveBase: string,
 *   disambig: string,
 *   target: any | null,
 *   reason: string,
 *   index: number,
 *   conflictJob: string
 * }>}
 */
export async function resolveSameName({ name, job, text, sameName, readArchivedText }) {
  const conflicting = sameName.find((c) => c.job && c.job !== job);
  const sameJob = sameName.filter((c) => c.job === job);

  // 逐条比对已归档简历正文：命中即同一人（更新该记录），都不命中则并存
  let target = null;
  let reason = '';
  for (const c of sameJob) {
    const oldText = await readArchivedText(c);
    // 读不到旧正文就无法核实，保守当作同一人，避免把一个人拆成两条记录
    if (!oldText) {
      target = c;
      reason = '无法核实旧简历';
      break;
    }
    const verdict = judgeIdentity(text, oldText);
    if (verdict.same) {
      target = c;
      reason =
        verdict.reason === 'similarity'
          ? `正文相似度 ${verdict.similarity.toFixed(2)}`
          : `${verdict.reason === 'phone' ? '手机号' : '邮箱'}一致`;
      break;
    }
  }

  if (target) {
    // 同一人：显式指定它自己的 key，避免按姓名回退匹配到别的记录
    return {
      explicitId: target.id,
      archiveBase: archiveBaseFromId(target.id, name),
      disambig: '',
      target,
      reason,
      index: 1,
      conflictJob: conflicting?.job || '',
    };
  }

  // 不同人：取第一个没被占用的 key（无后缀 → #2 → #3 …）
  const taken = new Set(sameJob.map((c) => c.id));
  let index = 1;
  let key = `name:${name}::${job}`;
  while (taken.has(key)) {
    index += 1;
    key = `name:${name}::${job}#${index}`;
  }

  return {
    explicitId: key,
    archiveBase: index === 1 ? name : `${name}#${index}`,
    disambig: index > 1 ? disambigNote(text, index) : '',
    target: null,
    reason: '',
    index,
    conflictJob: conflicting?.job || '',
  };
}
