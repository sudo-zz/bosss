import { describe, expect, it } from 'vitest';

import { isLowQualityText } from './pdf-ocr.mjs';

describe('isLowQualityText', () => {
  it('只有水印 ID 的 PDF 判为需要 OCR', () => {
    const watermark = Array.from({ length: 40 })
      .map(() => 'e27ee8270867fc6203V839--FItZxoS5WPOYWOGinfTZNRRr2g~~')
      .join('\n');
    expect(isLowQualityText(watermark)).toBe(true);
  });

  it('正常文本简历不触发 OCR', () => {
    const text = `
      个人简历
      张三，26 岁，本科，软件工程专业，3 年工作经验，现居上海。
      熟练掌握 Python、FastAPI、React、TypeScript、PostgreSQL、Redis、Docker。
      负责企业级 CRM 系统的需求对接与落地交付，参与 Agent 编排与 RAG 检索优化。
      教育经历：某某大学 计算机科学与技术 本科 2018.09 - 2022.06
      工作经历：某某科技有限公司 后端开发工程师 2022.07 至今
      项目经历：基于 LangGraph 的智能客服系统，负责状态机编排与工具调用治理，
      通过混合检索与重排序把召回准确率从 70% 提升到 92%，线上日均处理 3 万次问答。
      专业技能：熟悉 Linux、Git、CI/CD、单元测试与性能优化，具备良好的沟通能力。
    `;
    expect(isLowQualityText(text)).toBe(false);
  });

  it('空文本判为需要 OCR', () => {
    expect(isLowQualityText('')).toBe(true);
    expect(isLowQualityText(null)).toBe(true);
    expect(isLowQualityText(undefined)).toBe(true);
  });

  it('纯英文短文本（中文太少）判为需要 OCR', () => {
    expect(isLowQualityText('Resume John Doe Software Engineer')).toBe(true);
  });

  it('中文刚好够量则不触发', () => {
    expect(isLowQualityText('简历'.repeat(60)).valueOf()).toBe(false);
    expect(isLowQualityText('简历'.repeat(20))).toBe(true);
  });

  it('邮箱与长串 token 会被剔除后再判断', () => {
    const noisy = `${'a'.repeat(60)} test@example.com ${'b'.repeat(60)}`;
    expect(isLowQualityText(noisy)).toBe(true);
  });
});
