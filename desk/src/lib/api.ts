import type {
  DeskData,
  LocalPdfFile,
  OnlineResumeRecord,
  TalentProfile,
  UpdateCheckResult,
  UpdateInstallResult,
  UpdateStatus,
} from '@/types'

/**
 * 静态数据包：由 scripts/build-static.mjs 生成到 data.js，页面加载时挂到 window 上。
 * 整个工作台是纯静态页面，不依赖任何常驻服务。
 */
type StaticBundle = {
  builtAt: string
  pipeline: DeskData['pipeline']
  evalData: DeskData['evalData']
  quota: DeskData['quota']
  onlineResumes: Record<string, OnlineResumeRecord>
  pdfIndex: LocalPdfFile[]
  talent: TalentProfile[]
}

declare global {
  interface Window {
    __BOSS_DATA__?: StaticBundle
  }
}

/** 所有资源都用相对路径，file:// 直接打开也能命中 */
export function appBasePrefix(): string {
  return '.'
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

function bundle(): StaticBundle {
  const data = typeof window !== 'undefined' ? window.__BOSS_DATA__ : undefined
  if (!data) {
    throw new ApiError('没有找到 data.js 数据包，请先运行 node scripts/build-static.mjs', 404)
  }
  return data
}

function safeFileBase(raw: string): string {
  return (
    String(raw || '')
      .replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60) || 'candidate'
  )
}

export const api = {
  ping: async () => ({ ok: true, mode: 'static', version: 'static' }),

  data: async (): Promise<DeskData> => {
    const b = bundle()
    return {
      pipeline: b.pipeline,
      evalData: b.evalData,
      quota: b.quota,
    } as DeskData
  },

  listResumePdfs: async (): Promise<{ files: LocalPdfFile[] }> => ({ files: bundle().pdfIndex || [] }),

  talent: async (): Promise<TalentProfile[]> => bundle().talent || [],

  getOnlineResume: async (name: string, file?: string): Promise<OnlineResumeRecord> => {
    const map = bundle().onlineResumes || {}
    const keys = [file, file ? file.replace(/\.json$/i, '') : '', name, safeFileBase(name)].filter(
      Boolean,
    ) as string[]

    for (const key of keys) {
      const hit = map[key]
      if (hit) return hit
    }
    const normalized = String(name || '').trim()
    for (const rec of Object.values(map)) {
      if (rec && String(rec.candidate || '').trim() === normalized) return rec
    }
    return { found: false } as OnlineResumeRecord
  },

  // 静态模式没有自更新能力，保留接口避免组件报错
  updateStatus: async (): Promise<UpdateStatus> =>
    ({ supported: false, mode: 'static' }) as unknown as UpdateStatus,
  updateSaveConfig: async (_payload?: {
    sourceUrl?: string
    githubRepo?: string
    githubToken?: string
  }) => ({ ok: false, status: { supported: false } as unknown as UpdateStatus }),
  updateCheck: async (_payload?: {
    sourceUrl?: string
    githubRepo?: string
    githubToken?: string
  }): Promise<UpdateCheckResult> =>
    ({ ok: false, message: '静态页面不支持自更新' }) as unknown as UpdateCheckResult,
  updateInstall: async (_payload?: {
    sourceUrl?: string
    githubRepo?: string
    githubToken?: string
  }): Promise<UpdateInstallResult> =>
    ({ ok: false, message: '静态页面不支持自更新' }) as unknown as UpdateInstallResult,
  updateUpload: async (_payload?: {
    filename: string
    dataBase64: string
  }): Promise<UpdateInstallResult> =>
    ({ ok: false, message: '静态页面不支持自更新' }) as unknown as UpdateInstallResult,
  updateRestart: async () => ({ ok: false, restarting: false }),
}

/**
 * 静态模式没有 SSE：保持函数签名不变，供页面复用。
 * 需要刷新数据时重新运行 build-static 并刷新页面即可。
 */
export function subscribeDataEvents(_handlers: {
  onReady?: () => void
  onUpdate: () => void
  onError?: () => void
}): () => void {
  return () => {}
}

export function staticBuiltAt(): string {
  try {
    return bundle().builtAt || ''
  } catch {
    return ''
  }
}
