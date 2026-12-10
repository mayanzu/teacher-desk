import { clean, gbkFormEncode, parseTerm } from './common.mjs';
import { fetchConcurrency, mapWithConcurrency } from './concurrency.mjs';
import { gradeInternshipBatch } from './internship-grade.mjs';

const TABLES = {
  weekly: {
    type: 'weekly',
    label: '周总结',
    tableId: 6167159,
    referer: '/ahsljw/service/zysx/tea.sxgc.cksxzzj.html',
    action: 'zysx_sxzzjAction.do',
    // 周总结的分数与评语只在详情页里，列表接口的 onclick 只带记录 id。
    detailPath: '/ahsljw/service/zysx/sxgc.reviewWeeklySummary.jsp',
  },
  monthly: {
    type: 'monthly',
    label: '月总结',
    tableId: 6167160,
    referer: '/ahsljw/service/zysx/tea.sxgc.cksxyzj.html',
    action: 'zysx_sxyzjAction.do',
  },
  daily: {
    type: 'daily',
    label: '实习日志',
    tableId: 6111001,
    referer: '/ahsljw/service/zysx/tea.sxgc.cksxrz.html',
  },
};

function stripEntities(value) {
  return String(value ?? '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function cellText(raw) {
  return stripEntities(
    String(raw ?? '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<[^>]*>/g, ' '),
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s+/g, '\n')
    .trim();
}

function attr(attrs, name) {
  return attrs.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1] || '';
}

function parseRows(html) {
  const body = String(html).match(/<tbody\b[^>]*>([\s\S]*?)<\/tbody>/i)?.[1] || '';
  const rows = [];
  const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let tr;
  while ((tr = trRe.exec(body))) {
    const cells = new Map();
    const onclick = [];
    const cellRe = /<td\b([^>]*)>([\s\S]*?)<\/td>/gi;
    let cell;
    while ((cell = cellRe.exec(tr[1]))) {
      const attrs = cell[1];
      const id = attr(attrs, 'id');
      const name = attr(attrs, 'name') || id.replace(/^tr\d+_/, '');
      if (!name) continue;
      const raw = cell[2];
      const action = raw.match(/\bonclick\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      const actionText = action?.[1] || action?.[2] || '';
      if (actionText) onclick.push(actionText);
      cells.set(name, cellText(raw));
      if (actionText) cells.set(`${name}__onclick`, actionText);
    }
    if (!cells.size) continue;
    const row = {};
    for (const [key, value] of cells) {
      if (!key.endsWith('__onclick')) row[key] = value;
    }
    if (onclick.length) row._onclick = onclick.join(' ');
    rows.push(row);
  }
  return rows;
}

function parseTotal(html) {
  const match = String(html).match(/showTotalRecord\([^,]+,\s*['"]?(\d+)['"]?\s*\)/i);
  return match ? Number(match[1]) : null;
}

/** 解析 onclick="parent.viewMonthlySummary(...)" 的参数，逗号可能出现在标题里。 */
function parseCallArgs(action) {
  const open = action.indexOf('(');
  const close = action.lastIndexOf(')');
  if (open < 0 || close <= open) return [];
  const source = action.slice(open + 1, close);
  const args = [];
  let current = '';
  let quote = '';
  for (const char of source) {
    if (quote) {
      if (char === quote) quote = '';
      else current += char;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }
    if (char === ',') {
      args.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  args.push(current.trim());
  return args;
}

function textOrNull(value) {
  const text = clean(value || '');
  return text || null;
}

function parseReview(item, type) {
  const flagged = /已评阅|已审核|^是$|^1$/i.test(String(item.sfpy || ''));
  if (type === 'monthly') {
    const call = item._onclick || '';
    const args = parseCallArgs(call);
    const title = args[4] ? decodeMaybe(args[4]) : '';
    const comment = args[5] ? decodeMaybe(args[5]) : '';
    const rawScore = String(args.at(-1) || '').trim();
    const score = rawScore ? Number(rawScore) : NaN;
    return {
      reviewed: flagged,
      score: Number.isFinite(score) ? score : null,
      comment: comment || null,
      title: title || null,
    };
  }
  return {
    reviewed: flagged,
    score: null,
    comment: null,
    title: textOrNull(item.zbbt) || null,
  };
}

function decodeMaybe(value) {
  let text = String(value ?? '').replace(/\+/g, ' ');
  for (let i = 0; i < 2; i += 1) {
    try {
      const decoded = decodeURIComponent(text);
      if (decoded === text) break;
      text = decoded;
    } catch { break; }
  }
  return clean(text);
}

/**
 * 周总结详情页里的分数在 input#pjfs、评语在 textarea#pjnr。
 * 原版列表的 onclick 只传记录 id（viewWeeklySummary(id)），
 * 分数和评语既不在列表页也不在列表接口返回里，只能回详情页取。
 */
export function parseWeeklyReview(html) {
  const input = String(html).match(/<input\b[^>]*\bid=["']pjfs["'][^>]*>/i)?.[0] || '';
  const rawScore = (input.match(/\bvalue=["']([^"']*)["']/i)?.[1] || '').trim();
  const score = rawScore ? Number(rawScore) : NaN;
  const rawComment = String(html).match(/<textarea\b[^>]*\bid=["']pjnr["'][^>]*>([\s\S]*?)<\/textarea>/i)?.[1] || '';
  return {
    score: Number.isFinite(score) ? score : null,
    comment: clean(rawComment) || null,
  };
}

async function fetchWeeklyReview(session, { id, title }) {
  const query = new URLSearchParams({ id: String(id || ''), title: String(title || '') });
  const res = await session.text(`${TABLES.weekly.detailPath}?${query.toString()}`, {
    referer: session.base + TABLES.weekly.referer,
  });
  return parseWeeklyReview(res.text);
}

/**
 * 补齐周总结的分数与评语。逐条回详情页取，并发受 JWXT_FETCH_CONCURRENCY 约束；
 * 单条失败只影响这一条（分数保持 null，列表照常显示「已评阅」）。
 * 返回补齐后的列表，以及取详情失败的条数（用于提示用户刷新重试）。
 */
async function enrichWeeklyReviews(session, items) {
  const pending = items.filter((item) => item.type === 'weekly' && item.reviewed && item.score === null && item.id);
  if (!pending.length) return { items, failed: 0 };
  const reviews = await mapWithConcurrency(pending, fetchConcurrency(), async (item) => {
    try {
      return await fetchWeeklyReview(session, { id: item.id, title: item.title });
    } catch (error) {
      if (error.status === 401) throw error;
      return null;
    }
  });
  const byKey = new Map(pending.map((item, index) => [`${item.type}:${item.id}`, reviews[index]]));
  const failed = reviews.filter((review) => !review).length;
  const enriched = items.map((item) => {
    const review = byKey.get(`${item.type}:${item.id}`);
    if (!review) return item;
    return {
      ...item,
      score: item.score ?? review.score,
      comment: item.comment ?? review.comment,
    };
  });
  return { items: enriched, failed };
}

function toItem(type, row) {
  const review = parseReview(row, type);
  const submittedAt = textOrNull(row.tjsj);
  const period = textOrNull(row.sxrq);
  return {
    type,
    id: textOrNull(row.hidKey) || '',
    studentId: textOrNull(row.xh) || '',
    name: textOrNull(row.xm) || '',
    title: review.title || (type === 'daily' ? '实习日志' : ''),
    company: textOrNull(row.qymc) || '',
    position: textOrNull(row.gwmc) || '',
    period,
    submittedAt,
    reviewed: review.reviewed,
    reviewedAt: textOrNull(row.pjsj),
    score: review.score,
    comment: review.comment,
    logCount: type === 'daily' && row.rjsl ? Number(row.rjsl) || null : null,
  };
}

async function queryTable(session, term, type) {
  const { xn, xq } = parseTerm(term);
  const config = TABLES[type];
  const form = {
    hidOption: 'QRY',
    hidKey: '',
    nj: '',
    xn: String(xn),
    xnxq: '1',
    zysx_xncopy: String(xn),
    zysx_xqcopy: String(xq),
    xq: String(xq),
    xmxh: '',
    sfpy: '',
    udate: '',
    startime: '',
    endtime: '',
    userTypeFlag: 'TEA',
    onlystudent: '0',
    stype: '0',
  };
  const res = await session.request(`/ahsljw/taglib/DataTable.sjjx.jsp?tableId=${config.tableId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=GBK' },
    body: gbkFormEncode(form),
    referer: session.base + config.referer,
  });
  const html = new TextDecoder('gbk').decode(res.buffer);
  if (/登录|请先登录|会话已过期/i.test(html.slice(0, 300))) {
    throw Object.assign(new Error('登录已过期，请重新扫码'), { status: 401 });
  }
  const rows = parseRows(html);
  return { items: rows.map((row) => toItem(type, row)).filter((item) => item.id), total: parseTotal(html) ?? rows.length };
}

/**
 * 抓取原版教务“实习指导 → 实习过程”中的周总结/月总结/实习日志列表。
 *
 * includeReviewDetails 为真时，会额外回周总结详情页补齐分数与评语
 * （原版列表不返回这两项）。一键批阅内部只需要正文与待批阅状态，
 * 不打开这个开关，避免多打一遍详情页。
 */
export async function getInternshipLogs(session, { term, includeReviewDetails = false } = {}) {
  const values = await Promise.all(Object.keys(TABLES).map(async (type) => {
    try {
      return [type, await queryTable(session, term, type)];
    } catch (error) {
      // 某一类日志没有权限或暂时没有数据时不阻塞另外两类。
      if (error.status === 401) throw error;
      return [type, { items: [], total: 0, error: error.message }];
    }
  }));
  const result = {};
  for (const [type, value] of values) result[type] = value;
  let items = values.flatMap(([, value]) => value.items);
  let reviewFailed = 0;
  if (includeReviewDetails) {
    const enriched = await enrichWeeklyReviews(session, items);
    items = enriched.items;
    reviewFailed = enriched.failed;
  }
  const counts = {
    weekly: result.weekly.items.length,
    monthly: result.monthly.items.length,
    daily: result.daily.items.length,
  };
  const failed = values.filter(([, value]) => value.error).map(([type, value]) => `${TABLES[type].label}：${value.error}`);
  const notes = [
    failed.length ? `部分日志读取失败，可刷新重试。${failed.join('；')}` : '',
    reviewFailed ? `${reviewFailed} 条周总结未取到分数，可刷新重试。` : '',
  ].filter(Boolean);
  return {
    term: String(term || ''),
    items: items.sort((a, b) => String(b.submittedAt || b.period || '').localeCompare(String(a.submittedAt || a.period || ''))),
    counts,
    total: items.length,
    note: notes.join(' '),
  };
}

function htmlToText(html) {
  return stripEntities(
    String(html ?? '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 读取单条日志正文；原版页面把正文通过独立 action 返回。 */
export async function getInternshipLogDetail(session, { term, type, id, title } = {}) {
  const config = TABLES[type];
  if (!config || type === 'daily') {
    return { type, id, title: String(title || ''), content: '', note: '实习日志正文暂未接入' };
  }
  const res = await session.postForm(`/ahsljw/${config.action}?hidOption=RJNR`, { id }, {
    referer: session.base + config.referer,
  });
  const raw = res.text;
  let decoded = raw;
  try { decoded = decodeURIComponent(raw.replace(/\+/g, ' ')); } catch { /* 保留原文 */ }
  return {
    type,
    id,
    title: String(title || ''),
    content: htmlToText(decoded),
    note: '',
  };
}

/**
 * 一键批阅：拉取待批阅记录的正文，生成建议分和建议评语。
 * 本函数只读原版；gradeAndSubmitInternshipLogs 会在其后直接写回。
 * 已评阅记录默认跳过。
 */
export async function gradeInternshipLogs(session, { term, includeReviewed = false } = {}) {
  const data = await getInternshipLogs(session, { term });
  const candidates = data.items.filter((item) => includeReviewed || !item.reviewed);
  const skippedItems = data.items
    .filter((item) => !includeReviewed && item.reviewed)
    .map((item) => ({
      type: item.type,
      id: item.id,
      studentId: item.studentId,
      name: item.name,
      title: item.title,
      score: item.score,
      reviewedAt: item.reviewedAt,
    }));

  const details = await mapWithConcurrency(candidates, 3, async (item) => {
    try {
      const detail = await getInternshipLogDetail(session, { term, type: item.type, id: item.id, title: item.title });
      return { content: detail.content || '', error: '' };
    } catch (error) {
      if (error.status === 401) throw error;
      return { content: '', error: error.message || '正文读取失败' };
    }
  });

  const batch = gradeInternshipBatch(candidates, details.map((detail) => detail.content));
  const gradedItems = batch.items.map((item, index) => {
    const detail = details[index];
    if (!detail.error) return { ...item, error: '' };
    return {
      ...item,
      score: null,
      distribution: null,
      comment: '正文读取失败，暂时无法生成建议；可稍后重试。',
      reasons: ['正文读取失败'],
      error: detail.error,
    };
  });
  const scored = gradedItems.filter((item) => Number.isFinite(item.score));
  const average = scored.length
    ? Math.round((scored.reduce((sum, item) => sum + item.score, 0) / scored.length) * 10) / 10
    : 0;
  const distribution = { 优秀: 0, 良好: 0, 中等: 0, 及格: 0 };
  for (const item of scored) distribution[item.distribution] = (distribution[item.distribution] || 0) + 1;
  const failed = details.filter((detail) => detail.error).length;
  const notes = [data.note, failed ? `${failed} 条正文读取失败，已跳过。` : ''].filter(Boolean);

  return {
    term: String(term || ''),
    generatedAt: new Date().toISOString(),
    includeReviewed: Boolean(includeReviewed),
    total: candidates.length,
    graded: scored.length,
    failed,
    skipped: skippedItems.length,
    average,
    distribution,
    items: gradedItems,
    skippedItems,
    note: notes.join('；'),
  };
}

/**
 * 把一条自动批阅结果提交回原版教务（周总结/月总结）。
 * 原版前端用 kutil.toUTF8 对评语做双重 encodeURIComponent，这里保持一致；
 * 提交成功时原版返回字符串 "1"。
 */
export async function submitInternshipReview(session, { type, id, score, comment } = {}) {
  const config = TABLES[type];
  if (!config || !config.action) {
    throw Object.assign(new Error('原版暂不支持该类日志的自动写回（实习日志暂无稳定评阅接口）'), { status: 400 });
  }
  const recordId = String(id || '').trim();
  if (!recordId) throw Object.assign(new Error('缺少原版记录 id，无法写回'), { status: 400 });

  const numericScore = Math.round(Number(score));
  if (!Number.isFinite(numericScore) || numericScore < 80 || numericScore > 100) {
    throw Object.assign(new Error('自动写回分数必须在 80–100 之间'), { status: 400 });
  }
  const text = String(comment || '').trim();
  if (!text) throw Object.assign(new Error('评语为空，无法写回原版'), { status: 400 });
  if (text.length > 1000) throw Object.assign(new Error('评语超过原版 1000 字上限'), { status: 400 });

  const form = {
    pjnr: encodeURIComponent(encodeURIComponent(text)),
    pjfs: String(numericScore),
    id: recordId,
  };
  const res = await session.postForm(`/ahsljw/${config.action}?hidOption=SUBMIT`, form, {
    referer: session.base + config.referer,
  });
  const result = String(res.text || '').trim();
  if (result !== '1') {
    const detail = result.replace(/\s+/g, ' ').slice(0, 120);
    throw Object.assign(
      new Error(`原版评阅提交失败${detail ? `：${detail}` : '（空响应）'}`),
      { status: 502 },
    );
  }
  return {
    status: 'submitted',
    score: numericScore,
    comment: text,
    submittedAt: new Date().toISOString(),
  };
}

/**
 * 批量写回。逐条串行提交，避免原版评阅 action 并发写冲突。
 * 正文读取失败、分数低于 80、无评语或实习日志会标记 skipped，不会误写。
 */
export async function submitInternshipGrades(session, items = []) {
  const results = [];
  for (const item of items) {
    const key = `${item?.type || ''}:${item?.id || ''}`;
    if (!item || !item.type || !item.id) {
      results.push({ key, status: 'skipped', reason: '缺少记录标识' });
      continue;
    }
    if (item.type === 'daily') {
      results.push({ key, status: 'skipped', reason: '实习日志暂无稳定评阅写回接口' });
      continue;
    }
    if (item.error || !Number.isFinite(item.score)) {
      results.push({ key, status: 'skipped', reason: '正文读取失败或分数不可用' });
      continue;
    }
    if (item.score < 80) {
      results.push({ key, status: 'skipped', reason: '分数低于 80 分下限，未写回' });
      continue;
    }
    if (!String(item.comment || '').trim()) {
      results.push({ key, status: 'skipped', reason: '评语为空，未写回' });
      continue;
    }
    try {
      const submitted = await submitInternshipReview(session, item);
      results.push({ key, ...submitted });
    } catch (error) {
      if (error.status === 401) throw error;
      results.push({
        key,
        status: 'failed',
        error: error.message || '原版评阅提交失败',
      });
    }
  }
  return {
    results,
    submitted: results.filter((item) => item.status === 'submitted').length,
    failed: results.filter((item) => item.status === 'failed').length,
    skipped: results.filter((item) => item.status === 'skipped').length,
  };
}

/** 一键批阅并直接写回原版；写回结果挂在每一条 item.writeBack 上。 */
export async function gradeAndSubmitInternshipLogs(session, options = {}) {
  const grade = await gradeInternshipLogs(session, options);
  const outcome = await submitInternshipGrades(session, grade.items);
  const byKey = new Map(outcome.results.map((item) => [item.key, item]));
  const items = grade.items.map((item) => ({
    ...item,
    writeBack: byKey.get(`${item.type}:${item.id}`) || { status: 'skipped', reason: '未写回' },
  }));
  return {
    ...grade,
    items,
    submitted: outcome.submitted,
    submitFailed: outcome.failed,
    submitSkipped: outcome.skipped,
    writeBack: true,
  };
}

export { parseRows, parseCallArgs, htmlToText, gradeInternshipBatch };
export { gradeInternshipLog } from './internship-grade.mjs';

