import { describe, expect, it } from 'vitest';

import { nameFromText, scanNameCandidates, scanNameInText } from './name-from-text.mjs';

describe('scanNameInText', () => {
  it('整行就是名字', () => {
    expect(scanNameInText('许靖博\n年龄：26 岁')).toBe('许靖博');
    expect(scanNameInText('万驰成\nAI 应用全栈开发工程师')).toBe('万驰成');
  });

  it('字段式版式：姓名后面紧跟下一个字段也能切出来', () => {
    expect(scanNameInText('基本信息\n姓 名 ： 杨学华 年 龄 ： 22岁')).toBe('杨学华');
    expect(scanNameInText('姓名：杨学华')).toBe('杨学华');
    expect(scanNameInText('姓 名: 张三 性别: 男')).toBe('张三');
  });

  it('字段词不会被当成名字的一部分', () => {
    // 「杨学华年龄」要切到「年龄」之前，只留 3 个字
    expect(scanNameInText('姓名：杨学华年龄：22')).toBe('杨学华');
  });

  it('区块标题不算人名', () => {
    expect(scanNameInText('个人简历\n基本信息\n个人优势')).toBe('');
    expect(scanNameInText('个人概述\n个人技能\n技能特长')).toBe('');
    expect(scanNameInText('工作职责\n求职岗位')).toBe('');
  });

  it('只在正文前 40 行里找', () => {
    const far = Array.from({ length: 60 }, (_, i) => `第 ${i} 行内容`).join('\n');
    expect(scanNameInText(`${far}\n王五`)).toBe('');
  });

  it('真名排在图片占位符之后也能找到（第 35 行）', () => {
    const filler = Array.from({ length: 34 }, () => '￼').join('\n');
    expect(scanNameInText(`${filler}\n石 云 凡\n求职意向`)).toBe('石云凡');
  });

  it('区块词不会被当成候选（项目职责 / 负责模块 / 技术栈）', () => {
    expect(scanNameCandidates('项目职责\n负责模块\n技术栈\n主修课程')).toEqual([]);
  });

  it('空文本返回空串', () => {
    expect(scanNameInText('')).toBe('');
    expect(scanNameInText('   \n  \n')).toBe('');
  });

  it('非中文行被跳过', () => {
    expect(scanNameInText('Personal resume\nJohn Smith\n王五')).toBe('王五');
  });

  it('空格分隔的姓名（PDF 字距拉开）', () => {
    expect(scanNameInText('个人简历\n董 鑫 瑞\n求职意向')).toBe('董鑫瑞');
    expect(scanNameInText('冯 云 轩\n意向职位')).toBe('冯云轩');
    expect(scanNameInText('王 丰\n后端开发')).toBe('王丰');
  });

  it('中英混排取中文部分', () => {
    expect(scanNameInText('高星 Jeffrey Gao\nAI Agent Engineer')).toBe('高星');
  });

  it('中英混排只认纯名字行，不误判描述句', () => {
    expect(scanNameInText('肖家旭 AI 应用开发工程师')).toBe('');
    expect(scanNameInText('熟练使用 LangGraph 搭状态机')).toBe('');
  });
});

describe('nameFromText', () => {
  it('文件名是真名时直接沿用', () => {
    const text = '许靖博\n年龄：26 岁\n许靖博的项目';
    expect(nameFromText(text, '许靖博')).toBe('许靖博');
  });

  it('匿名名取正文真名，姓氏一致才认', () => {
    expect(nameFromText('柴鑫志\n学历：本科', '柴先生')).toBe('柴鑫志');
    expect(nameFromText('基本信息\n姓 名 ： 杨学华 年 龄 ： 22岁', '杨先生')).toBe('杨学华');
  });

  it('匿名名但正文姓氏对不上时，沿用文件名（避免错安到别人头上）', () => {
    expect(nameFromText('李四\n学历：本科', '王先生')).toBe('王先生');
  });

  it('匿名名且正文里找不到名字时，沿用文件名', () => {
    expect(nameFromText('个人简历\n基本信息\n专业技能', '王先生')).toBe('王先生');
  });

  it('昵称场景：文件名在正文里没出现、正文真名反复出现才换', () => {
    const text = '万驰成\nAI 应用全栈开发工程师\n万驰成\n求职意向：AI\n万驰成 4 年经验';
    expect(nameFromText(text, '月明')).toBe('万驰成');
  });

  it('BOSS 上只显示名时补全为全名（鑫瑞 → 董鑫瑞）', () => {
    expect(nameFromText('个人简历\n董 鑫 瑞\n求职意向：软件研发', '鑫瑞')).toBe('董鑫瑞');
  });

  it('文件名在正文里出现过、且正文候选名不含它时，不换', () => {
    const text = '张三\n教育背景\n张三的项目\n李四 李四 李四';
    expect(nameFromText(text, '张三')).toBe('张三');
  });

  it('正文候选名只出现一次时不换（可能是偶然词）', () => {
    const text = '王五\n教育背景\n主修课程涵盖多个方向';
    expect(nameFromText(text, '月明')).toBe('月明');
  });

  it('文件名在正文里出现过时不换', () => {
    const text = '月明\n个人作品集\n月明的主页\n万驰成 万驰成';
    expect(nameFromText(text, '月明')).toBe('月明');
  });

  it('没有文件名提示时用正文兜底', () => {
    expect(nameFromText('基本信息\n王五\n年龄：25', '')).toBe('王五');
  });

  it('正文没有可用名字时返回空串', () => {
    expect(nameFromText('个人简历\n基本信息', '许靖博')).toBe('许靖博');
    expect(nameFromText('个人简历\n基本信息', '')).toBe('');
  });

  it('候选里含文件名给的名字时直接用它，不被前面的碎片带偏', () => {
    // 正文前几行是区块词，真名「石 云 凡」在后面
    const text = '项目职责\n负责模块\n技术栈\n' + '￼\n'.repeat(30) + '石 云 凡\n求职意向';
    expect(nameFromText(text, '石云凡')).toBe('石云凡');
  });

  it('候选顺序无关：文件名给的名字在候选里就胜出', () => {
    const text = '李四\n王五\n王五\n赵六';
    expect(nameFromText(text, '赵六')).toBe('赵六');
  });
});
