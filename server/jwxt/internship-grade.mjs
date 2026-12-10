/**
 * 实习周志/月志的本地自动批阅规则。
 *
 * 这里只生成“建议分 + 建议评语”，不回写原版教务系统。
 * 规则刻意保持可解释：篇幅、结构、具体性、反思、量化结果、岗位相关性和
 * 同批重复度，都会进入分数与评语。
 */

const TECH_TERMS = [
  '交换机', '路由器', '防火墙', '服务器', 'VLAN', 'STP', 'MSTP', 'OSPF', 'NAT', 'ACL',
  '端口', '链路', '链路聚合', '配置', '命令', '开局', '上线', '割接', '变更', '备份',
  '核查', '台账', '标签', '布线', '机柜', '机房', '故障', '排查', '巡检', '运维', '安全策略',
  'H3C', 'Comware', 'SecPath', 'S5130', 'S5560', 'Telnet', 'SSH', 'display', 'console',
  '客户', '销售', '产品', '订单', '合同', '报价', '拜访', '沟通', '售后', '市场', '方案',
  '石墨烯', '碳纳米管', '发热膜', '护腰', '暖腹宝',
];

const REFLECTION_TERMS = [
  '反思', '总结', '体会', '收获', '不足', '改进', '问题', '解决', '建议', '下一步',
  '提升', '认识', '成长', '教训', '思考', '优化',
];

function charLength(text) {
  return Array.from(text).length;
}

function countTerms(text, terms) {
  const found = new Set();
  for (const term of terms) {
    if (text.includes(term)) found.add(term);
  }
  return found;
}

function countNumbers(text) {
  return (text.match(/\d+(?:\.\d+)?\s*(?:台|个|条|次|人|家|小时|天|周|月|%|分|元|公里|GB|MB|余家|余人|余次)/g) || []).length;
}

function structureScore(content, text) {
  let score = 0;
  if ((text.match(/(?:^|\s)[1-9][.、]\s?/g) || []).length >= 3) score += 3;
  if ((content.match(/\n+/g) || []).length >= 2) score += 2;
  if (/[一二三四五六七八九十]+、/.test(text)) score += 2;
  return Math.min(5, score);
}

function lengthScore(length) {
  if (length < 20) return 60;
  if (length < 60) return 65;
  if (length < 120) return 72;
  if (length < 200) return 75;
  if (length < 300) return 78;
  if (length < 500) return 81;
  return 85;
}

function clampScore(value) {
  return Math.max(60, Math.min(98, Math.round(value)));
}

function distributionFor(score) {
  if (score >= 90) return '优秀';
  if (score >= 80) return '良好';
  if (score >= 70) return '中等';
  return '及格';
}

function normalize(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .replace(/[，。；：、,.!?！？]/g, '')
    .trim();
}

/** 三条字符组成的 shingle，用于检查同批周志是否高度雷同。 */
function shingles(text) {
  const value = normalize(text);
  const result = new Set();
  for (let i = 0; i < value.length - 2; i += 1) result.add(value.slice(i, i + 3));
  return result;
}

export function similarityOf(a, b) {
  const left = shingles(a);
  const right = shingles(b);
  if (!left.size || !right.size) return 0;
  let common = 0;
  for (const item of left) if (right.has(item)) common += 1;
  return common / Math.min(left.size, right.size);
}

function topTerms(terms, limit = 3) {
  return Array.from(terms).slice(0, limit);
}

function buildComment(item, metrics, repetition) {
  const noun = item.type === 'monthly' ? '月度总结' : item.type === 'daily' ? '实习日志' : '周志';
  const rawTitle = String(item.title || '').trim();
  const topic = rawTitle && !/^(实习)?(周志|日志|周总结|月总结|总结)$/.test(rawTitle) ? rawTitle : '';
  const lead = topic ? `${noun}围绕“${topic}”，` : noun;
  const strengths = [];
  const advice = [];

  if (metrics.length < 20) {
    return `未读取到${noun}正文，暂按 60 分；请补充实习内容后重新批阅。`;
  }

  const terms = topTerms(metrics.terms);
  if (terms.length >= 3) strengths.push(`结合${terms.join('、')}等具体任务展开`);
  else if (terms.length) strengths.push(`提到了${terms.join('、')}等实习内容`);
  if (metrics.structure >= 3) strengths.push('分条记录，工作过程比较清楚');
  if (metrics.reflectionHits >= 2) strengths.push('有个人反思和收获总结');
  if (metrics.numbers) strengths.push('补充了可核对的过程或结果');
  if (metrics.jobHits) strengths.push('内容与实习岗位结合较紧');
  if (!strengths.length) strengths.push('能按要求提交实习记录');

  if (metrics.length < 200) advice.push('篇幅偏短，建议补充任务过程、遇到的问题和处理结果');
  if (!metrics.reflectionHits) advice.push('建议补充个人反思与下一步改进方向');
  if (!metrics.numbers && metrics.length >= 200) advice.push('可以补充量化结果，让总结更有说服力');
  if (repetition >= 0.45) advice.push('与同批记录重复度较高，建议突出本周独立完成的工作');

  return `${lead}${strengths.join('，')}。${advice.length ? `${advice.join('；')}。` : '整体内容完整，继续保持。'}`;
}

/**
 * 批阅单条记录。
 * @param {object} item 列表项（type/title/position 等）
 * @param {string} content 正文
 * @param {{repetition?: number}} options
 */
export function gradeInternshipLog(item, content, options = {}) {
  const text = String(content || '').replace(/\r\n/g, '\n').trim();
  const length = charLength(text);
  const repetition = Number(options.repetition) || 0;

  if (length < 20) {
    return {
      score: 60,
      comment: buildComment(item, { length, terms: new Set(), reflectionHits: 0, numbers: 0, structure: 0, jobHits: 0 }, repetition),
      reasons: ['正文缺失或过短'],
      metrics: { length, structure: 0, specificity: 0, reflection: 0, numbers: 0, jobMatch: 0, repetition },
    };
  }

  const terms = countTerms(text, TECH_TERMS);
  const reflection = countTerms(text, REFLECTION_TERMS);
  const numbers = countNumbers(text);
  const structure = structureScore(text, text);
  const jobWords = `${item.position || ''} ${item.company || ''}`;
  const jobHits = countTerms(`${text} ${jobWords}`, TECH_TERMS).size;
  const specificity = Math.min(6, terms.size);
  const reflectionScore = Math.min(5, reflection.size);
  const quantScore = numbers >= 3 ? 2 : numbers ? 1 : 0;
  const jobScore = jobHits ? 1 : 0;
  const repetitionPenalty = repetition >= 0.65 ? 6 : repetition >= 0.45 ? 3 : 0;

  const score = Math.max(80, clampScore(
    lengthScore(length) + structure + specificity + reflectionScore + quantScore + jobScore - repetitionPenalty,
  ));

  return {
    score,
    comment: buildComment(item, {
      length,
      terms,
      reflectionHits: reflection.size,
      numbers,
      structure,
      jobHits,
    }, repetition),
    reasons: [
      length >= 300 ? '篇幅充分' : length >= 120 ? '篇幅适中' : '篇幅偏短',
      structure >= 3 ? '结构清楚' : '结构可补充',
      specificity >= 4 ? '内容具体' : '具体性可加强',
      reflectionScore ? '有反思' : '缺少反思',
      repetition >= 0.45 ? '重复度偏高' : '重复度正常',
    ],
    distribution: distributionFor(score),
    metrics: {
      length,
      structure,
      specificity,
      reflection: reflectionScore,
      numbers,
      jobMatch: jobScore,
      repetition: Math.round(repetition * 100) / 100,
    },
  };
}

/**
 * 批量批阅：先计算同批正文的最高重复度，再逐条生成建议。
 * @param {object[]} items 列表项
 * @param {string[]} contents 与 items 同序的正文；取不到正文时传空字符串
 * @param {{includeReviewed?: boolean}} options
 */
export function gradeInternshipBatch(items, contents) {
  const repetitions = items.map((_, index) => {
    let max = 0;
    const current = contents[index] || '';
    if (!current) return 0;
    for (let other = 0; other < items.length; other += 1) {
      if (other === index) continue;
      max = Math.max(max, similarityOf(current, contents[other] || ''));
    }
    return max;
  });

  const graded = items.map((item, index) => ({
    ...item,
    ...gradeInternshipLog(item, contents[index] || '', { repetition: repetitions[index] }),
  }));
  const scores = graded.map((item) => item.score).filter((score) => Number.isFinite(score));
  const average = scores.length ? Math.round((scores.reduce((sum, score) => sum + score, 0) / scores.length) * 10) / 10 : 0;
  const distribution = { 优秀: 0, 良好: 0, 中等: 0, 及格: 0 };
  for (const item of graded) distribution[item.distribution] = (distribution[item.distribution] || 0) + 1;
  return {
    items: graded,
    average,
    distribution,
    total: graded.length,
  };
}

