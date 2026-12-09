import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { APP_HOME } from '../config.js';
import { isEmptyProfile } from './core.js';
import type { TalentProfile } from './types.js';

/** 人才档案目录：每人一个 JSON，只留在本机 */
export const TALENT_DIR = join(APP_HOME, 'talent');

/** 面试逐字稿/纪要落盘目录（腾讯会议原始内容，不进 git） */
export const TRANSCRIPT_DIR = join(APP_HOME, 'transcripts');

export function ensureTalentDirs(): void {
  for (const dir of [TALENT_DIR, TRANSCRIPT_DIR]) {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  }
}

/** 与 tracker / build 保持一致的落盘文件名规则 */
export function safeFileBase(raw: string): string {
  return (
    String(raw || '')
      .replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60) || 'candidate'
  );
}

export function profilePath(name: string): string {
  return join(TALENT_DIR, `${safeFileBase(name)}.json`);
}

/** 读档案：坏 JSON 当作不存在，避免一个脏文件让整个页面崩掉 */
export function readProfile(name: string): TalentProfile | null {
  const file = profilePath(name);
  if (!existsSync(file)) return null;
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as TalentProfile;
    if (!raw || typeof raw !== 'object') return null
    return {
      ...raw,
      name: raw.name || name,
      meetings: Array.isArray(raw.meetings) ? raw.meetings : [],
    }
  } catch {
    return null;
  }
}

export function writeProfile(profile: TalentProfile): string {
  ensureTalentDirs();
  const file = profilePath(profile.name);
  writeFileSync(file, `${JSON.stringify(profile, null, 2)}\n`, 'utf8');
  return file;
}

export function listProfiles(): TalentProfile[] {
  ensureTalentDirs();
  const out: TalentProfile[] = [];
  for (const f of readdirSync(TALENT_DIR)) {
    if (!f.toLowerCase().endsWith('.json')) continue;
    const full = join(TALENT_DIR, f);
    try {
      const raw = JSON.parse(readFileSync(full, 'utf8')) as TalentProfile;
      if (!raw || typeof raw !== 'object') continue;
      const profile: TalentProfile = {
        ...raw,
        name: raw.name || f.replace(/\.json$/i, ''),
        meetings: Array.isArray(raw.meetings) ? raw.meetings : [],
      }
      if (isEmptyProfile(profile)) continue
      out.push(profile)
    } catch {
      /* 跳过坏文件 */
    }
  }
  return out.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
}

/** 写入面试原始记录（逐字稿 / 纪要），返回落盘路径 */
export function writeTranscript(name: string, date: string, content: string): string {
  ensureTalentDirs();
  const stamp = String(date || '').replace(/[^\d]/g, '').slice(0, 8) || 'unknown';
  const file = join(TRANSCRIPT_DIR, `${safeFileBase(name)}-${stamp}.md`);
  writeFileSync(file, content.endsWith('\n') ? content : `${content}\n`, 'utf8');
  return file;
}

export function transcriptMtime(file: string): string {
  try {
    return statSync(file).mtime.toISOString();
  } catch {
    return '';
  }
}
