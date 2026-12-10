import { clean, gbkFormEncode, parseTerm, requirePage } from './common.mjs';

/**
 * 成绩录入（T30202「分课程按上课班级录入成绩」）。
 *
 * 教务页面由两个 DataTable 组成：
 *  - tableId=5000：本学期的录入课程列表，行的 doInput(...) 携带录入页参数；
 *  - tableId=5001：某个教学班的学生成绩表，隐藏列里有成绩构成、百分比和原始/临时成绩主键。
 * 保存/提交走 InputScoreBySKBJAction.do，表单字段是逐学生拼接的 `|` 串。
 */

const LIST_PATH = '/ahsljw/taglib/DataTable.jsp?tableId=5000';
const GRID_PATH = '/ahsljw/taglib/DataTable.jsp?tableId=5001';
const SAVE_PATH = '/ahsljw/InputScoreBySKBJAction.do?tableId=5001';
const LIST_REFERER = '/ahsljw/wjstgdfw/cjlr.lrxscj.fkcaskbjlrcj_rpt.jsp';
const ENTRY_REFERER = '/ahsljw/wjstgdfw/cjlr.lrxscj.fkcaskbjlrcj_input.jsp';

const FIVE_LEVELS = [
  { label: '优秀', score: 95.02, min: 90 },
  { label: '良好', score: 85.02, min: 80 },
  { label: '中等', score: 75.02, min: 70 },
  { label: '及格', score: 65.02, min: 60 },
  { label: '不及格', score: 45.02, min: 40 },
  { label: '不及格L', score: 25.02, min: 0 },
];

const SCORE_COLUMNS = [
  { key: 'pscj', label: '平时成绩', percent: 'pscjbfb', format: 'pscjbxxs', allowed: 'pscjsfkl' },
  { key: 'zkcj', label: '期中成绩', percent: 'qzcjbfb', format: 'qzcjbxxs', allowed: 'qzcjsfkl' },
  { key: 'mkcj', label: '期末成绩', percent: 'qmcjbfb', format: 'qmcjbxxs', allowed: 'qmcjsfkl' },
  { key: 'jncj', label: '技能成绩', percent: 'jncjbfb', format: 'jncjbxxs', allowed: 'jncjsfkl' },
];

const ROW_ARRAYS = [
  'pscj', 'zkcj', 'mkcj', 'jncj', 'zhcj', 'bz', 'bz1',
  'xh', 'xdxz', 'jnlb', 'cxxn', 'cxxq',
  'kclb1_m', 'kclb2_m', 'khfs_m', 'zfx_m', 'xf', 'qdfs_m',
  'kcdm', 'kslcdm', 'sfczyscj', 'sfczlscj', 'cjyxbj', 'sfjlzhcj',
  'kcdw', 'cxjlzhcj', 'tsgclx', 'tsgccjbz', 'tsqtqmcjbj', 'hidKey', 'hidKey1',
  'pscjbxxs', 'qzcjbxxs', 'qmcjbxxs', 'jncjbxxs', 'zhcjbxxs',
  'pscjbfb', 'qzcjbfb', 'qmcjbfb', 'jncjbfb',
  'qtzhbxxs', 'qtpsbfb', 'qtqzbfb', 'qtqmbfb', 'qtjnbfb',
  'qtcjgcbj', 'tsqtqmcjbz', 'xktype',
];

/** 保存表单需要的隐藏列（从成绩表逐行带出）。 */
const HIDDEN_FIELDS = [
  'xh', 'xdxz', 'jnlb', 'cxxn', 'cxxq', 'kclb1_m', 'kclb2_m', 'khfs_m', 'zfx_m', 'xf', 'qdfs_m',
  'kcdm', 'kslcdm', 'sfczyscj', 'sfczlscj', 'sfjlzhcj', 'kcdw', 'cxjlzhcj', 'tsgclx', 'tsgccjbz',
  'tsqtqmcjbz', 'hidKey', 'hidKey1', 'pscjbxxs', 'qzcjbxxs', 'qmcjbxxs', 'jncjbxxs', 'zhcjbxxs',
  'pscjbfb', 'qzcjbfb', 'qmcjbfb', 'jncjbfb', 'qtzhbxxs', 'qtpsbfb', 'qtqzbfb', 'qtqmbfb', 'qtjnbfb',
  'qtcjgcbj', 'xktype',
];

function tableRows(html) {
  return [...html.matchAll(/<tr\b[^>]*\bclass=['"](?:O|E)['"][^>]*>([\s\S]*?)<\/tr>/gi)].map((match) => match[1]);
}

function tdCells(rowHtml) {
  return [...rowHtml.matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi)].map((match) => {
    const attrs = match[1];
    return {
      name: attrs.match(/\bname=['"]([^'"]+)['"]/i)?.[1] || '',
      id: attrs.match(/\bid=['"]([^'"]+)['"]/i)?.[1] || '',
      html: match[2],
      text: clean(match[2]),
    };
  });
}

function attrValue(html, name) {
  const match = html.match(new RegExp(`\\b${name}=(['"])([\\s\\S]*?)\\1`, 'i'));
  return match ? match[2] : '';
}

function selectedOption(html) {
  const parts = [...html.matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi)];
  return parts.find((part) => /\bselected\b/i.test(part[1])) || null;
}

function fieldValue(cell) {
  if (!cell) return '';
  if (/<select\b/i.test(cell.html)) {
    const opt = selectedOption(cell.html);
    if (!opt) return '';
    return attrValue(opt[1], 'value');
  }
  if (/<input\b/i.test(cell.html)) return attrValue(cell.html, 'value');
  return cell.text;
}

function fieldText(cell) {
  if (!cell) return '';
  if (/<select\b/i.test(cell.html)) {
    const opt = selectedOption(cell.html);
    return opt ? clean(opt[2]) : '';
  }
  return cell.text;
}

function entryArgs(rowHtml) {
  const match = rowHtml.match(/parent\.doInput\(this,([\s\S]*?)\)"/);
  if (!match) return null;
  const args = [];
  const argRe = /'([^']*)'/g;
  let arg;
  while ((arg = argRe.exec(match[1]))) args.push(arg[1]);
  return args.length >= 10 ? args : null;
}

function entryParams(args) {
  return {
    kcdm: args[0] || '',
    bxxs: args[3] || '',
    thyy: args[4] || '',
    zhdxcjbz: args[5] || '',
    pscjbfb: args[6] || '',
    qzcjbfb: args[7] || '',
    qmcjbfb: args[8] || '',
    jncjbfb: args[9] || '',
    dyrkjs: args[10] || '',
    derkjs: args[11] || '',
    dsrkjs: args[12] || '',
    dsirkjs: args[13] || '',
    jnlb: args[14] || '',
    fs1: args[15] || '',
    bl1: args[16] || '',
    fs2: args[17] || '',
    bl2: args[18] || '',
  };
}

function countPair(text) {
  const match = String(text || '').match(/(\d+)\s*\/\s*(\d+)/);
  return match ? { submitted: Number(match[1]), temp: Number(match[2]) } : { submitted: 0, temp: 0 };
}

export function parseEntryList(html) {
  const items = [];
  for (const rowHtml of tableRows(html)) {
    const cells = tdCells(rowHtml).map((cell) => cell.text);
    if (!cells[0]) continue;
    const course = cells[0].match(/^\[([^\]]+)\]\s*([\s\S]*)$/);
    const args = entryArgs(rowHtml);
    const counts = countPair(cells[12]);
    const timeKey = rowHtml.match(/showInputTime\(this,\s*'([^']*)'/)?.[1] || '';
    items.push({
      kcdm: course?.[1].trim() || '',
      courseName: (course?.[2] || cells[0]).trim(),
      credit: cells[1] || '',
      hours: cells[2] || '',
      skbjdm: cells[3] || '',
      className: cells[4] || cells[5] || '',
      adminClass: cells[5] || '',
      teacher: cells[6] || '',
      category: cells[7] || '',
      mode: cells[8] || '',
      exam: cells[9] || '',
      scoreMode: cells[10] || '',
      students: Number(cells[11]) || 0,
      submittedCount: counts.submitted,
      tempCount: counts.temp,
      editable: Boolean(args),
      timeKey,
      params: args ? entryParams(args) : null,
    });
  }
  return items;
}

function listBody(term) {
  const { xn, xq } = parseTerm(term);
  return {
    hidKey: '', hidOption: 'QRY', tsxx: '', cjzcsjjg: '',
    xlrqbcjcyxtj: '1', sfkfcjzt: '0', kfcjzttsxx: '1',
    zhcjblkg1: '0', zhcjscore1: '', zhcjbl1: '',
    zhcjblkg2: '0', zhcjscore2: '', zhcjbl2: '',
    fs1: '', bl1: '', fs2: '', bl2: '', lwkclb: '', zysx: '', sfbd: '', djs: '',
    kcdm: '', skbjdm: '', xn: String(xn), xn1: String(xn), xq: String(xq), xq_m: String(xq),
  };
}

export async function getGradeEntryClasses(session, term) {
  const { xn, xq } = parseTerm(term);
  const result = await session.text(LIST_PATH, {
    method: 'POST',
    referer: session.resolve(LIST_REFERER),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: gbkFormEncode(listBody(term)),
  });
  requirePage(result, /id=['"]keywords['"]/i, '成绩录入课程列表');
  return { items: parseEntryList(result.text), xn, xq };
}

function gridBody(term, item) {
  const { xn, xq } = parseTerm(term);
  const params = item.params || {};
  return {
    hidKey: '', hidKey1: '', hidOption: 'QRY', tsxx: '', cjzcsjjg: '',
    xn: String(xn), xq: String(xq), kc: params.kcdm || item.kcdm, skbjdm: item.skbjdm,
    dyrkjs: params.dyrkjs || '', derkjs: params.derkjs || '',
    dsrkjs: params.dsrkjs || '', dsirkjs: params.dsirkjs || '',
    zhdxcjbz: params.zhdxcjbz || '', pxfs: '',
    secondflag: '0', hd: '', tjbj: '', number: '0', cjxgbz: '0',
    xh: '', kcdm: '', cxxn: '', cxxq: '', xf: '', xhxm: '', xzx: '', radio: 'axh',
  };
}

function scoreOf(value) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  const numeric = Number(text);
  if (Number.isFinite(numeric)) return numeric;
  const level = FIVE_LEVELS.find((item) => item.label === text);
  return level ? level.score : null;
}

function labelOf(score) {
  return FIVE_LEVELS.find((item) => score >= item.min)?.label || '不及格L';
}

function representativeOf(label) {
  return FIVE_LEVELS.find((item) => item.label === label)?.score ?? null;
}

function displayScore(score, format) {
  if (score == null) return '';
  return format === '02' ? labelOf(score) : String(round1(score));
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function columnConfig(fields) {
  const columns = {};
  for (const column of SCORE_COLUMNS) {
    const allowed = String(fields[column.allowed]?.text ?? '1') !== '0';
    const percent = Number(fields[column.percent]?.text) || 0;
    const format = String(fields[column.format]?.text || '');
    columns[column.key] = {
      key: column.key,
      label: column.label,
      percent,
      format: format || '01',
      visible: Boolean(allowed && (percent > 0 || (format && format !== '00'))),
    };
  }
  columns.zhcj = {
    key: 'zhcj',
    label: '综合成绩',
    percent: 100,
    format: String(fields.zhcjbxxs?.text || '01') === '02' ? '02' : '01',
    visible: String(fields.zhcjsfkl?.text ?? '1') !== '0',
    only: String(fields.sfjlzhcj?.text || '0') === '1',
  };
  return columns;
}

export function parseEntryGrid(html) {
  const items = [];
  let columns = null;
  for (const rowHtml of tableRows(html)) {
    const cells = tdCells(rowHtml);
    const fields = {};
    for (const cell of cells) {
      if (!cell.name) continue;
      fields[cell.name] = { value: fieldValue(cell), text: cell.text };
    }
    if (!fields.yhxh || !fields.xm) continue;
    if (!columns) columns = columnConfig(fields);
    const zhValue = fields.zhcj?.value || '';
    const zhText = fields.zhcj?.text || '';
    let zhDisplay = zhValue || zhText;
    if (columns.zhcj.format === '02') {
      if (zhValue && Number.isFinite(Number(zhValue))) zhDisplay = labelOf(Number(zhValue));
      else if (zhText && !/^\d/.test(zhText)) zhDisplay = zhText;
      else if (!zhDisplay) zhDisplay = '';
    }
    const hidden = {};
    for (const [name, field] of Object.entries(fields)) {
      if (['yhxh', 'xm', 'xzbj', 'xb', 'xdxzmc', 'pscj', 'zkcj', 'mkcj', 'jncj', 'zhcj', 'bz', 'bz1'].includes(name)) continue;
      hidden[name] = field.text;
    }
    const item = {
      index: items.length + 1,
      studentId: fields.yhxh.text,
      name: fields.xm.text,
      className: fields.xzbj?.text || '',
      gender: fields.xb?.text || '',
      studyType: fields.xdxzmc?.text || '',
      pscj: fields.pscj?.value || '',
      zkcj: fields.zkcj?.value || '',
      mkcj: fields.mkcj?.value || '',
      jncj: fields.jncj?.value || '',
      zhcj: zhDisplay,
      bz: fields.bz?.value || '',
      bz1: fields.bz1?.value || '',
    };
    // 隐藏列只给服务端保存时拼载荷用，不进入 JSON（enumerable=false）。
    Object.defineProperty(item, 'hidden', { value: hidden });
    items.push(item);
  }
  return { items, columns: columns || {} };
}

export function findEntryItem(items, kcdm, skbjdm) {
  return items.find((item) => item.kcdm === kcdm && item.skbjdm === skbjdm) || null;
}

async function loadEntryGrid(session, term, item) {
  if (!item || !item.editable) {
    throw Object.assign(new Error('该课程已提交或不可录入，请刷新列表后重试'), { status: 409 });
  }
  const result = await session.text(GRID_PATH, {
    method: 'POST',
    referer: session.resolve(ENTRY_REFERER),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: gbkFormEncode(gridBody(term, item)),
  });
  requirePage(result, /id=['"]sdTable_tbody['"]/i, '成绩录入学生名单');
  return parseEntryGrid(result.text);
}

export async function getGradeEntryGrid(session, term, item) {
  const parsed = await loadEntryGrid(session, term, item);
  return {
    term,
    kcdm: item.kcdm,
    skbjdm: item.skbjdm,
    course: {
      kcdm: item.kcdm,
      skbjdm: item.skbjdm,
      courseName: item.courseName,
      className: item.className,
      credit: item.credit,
      hours: item.hours,
      category: item.category,
      exam: item.exam,
      scoreMode: item.scoreMode,
      students: item.students,
      composition: item.params?.bxxs || '',
    },
    columns: parsed.columns,
    items: parsed.items,
    total: parsed.items.length,
  };
}

function rowComplete(row, config) {
  const bzCode = String(row.bz || '').split(',')[0].trim();
  if (bzCode === '01' || bzCode === '02' || bzCode === '03') return true;
  if (config.zhcj.only) return Boolean(scoreOf(row.zhcj) !== null);
  for (const column of SCORE_COLUMNS) {
    const meta = config[column.key];
    if (!meta?.visible || !meta.percent) continue;
    if (scoreOf(row[column.key]) === null) return false;
  }
  return true;
}

function computeRow(row, config, params = {}) {
  const bzCode = String(row.bz || '').split(',')[0].trim();
  if (bzCode === '01' || bzCode === '02') return { zhcj: '0', complete: true };
  if (bzCode === '03') return { zhcj: '', complete: true };

  if (config.zhcj.only) {
    const raw = scoreOf(row.zhcj);
    if (raw === null) return { zhcj: '', complete: false };
    return { zhcj: String(raw), complete: true };
  }

  let sum = 0;
  let hasAny = false;
  let complete = true;
  let lowest = Infinity;
  for (const column of SCORE_COLUMNS) {
    const meta = config[column.key];
    if (!meta?.visible || !meta.percent) continue;
    const value = scoreOf(row[column.key]);
    if (value === null) {
      complete = false;
      continue;
    }
    hasAny = true;
    sum += value * (meta.percent / 100);
    lowest = Math.min(lowest, value);
  }
  if (!hasAny) return { zhcj: '', complete: false };

  const threshold = Number(params.zhdxcjbz);
  if (Number.isFinite(threshold) && threshold > 0 && lowest < threshold) sum = Math.min(sum, threshold);

  const score = round1(sum);
  if (config.zhcj.format === '02') {
    const label = labelOf(score);
    return { zhcj: String(representativeOf(label)), complete, label };
  }
  return { zhcj: String(score), complete };
}

function joinRows(values) {
  return values.length ? `${values.join('|')}|` : '';
}

export function buildEntryPayload(term, item, rows, mode, config) {
  const { xn, xq } = parseTerm(term);
  const params = item.params || {};
  const computed = rows.map((row) => ({ row, result: computeRow(row, config, params) }));
  const completeAll = computed.every(({ result }) => result.complete);
  // 教务页面 valueInfo() 对 tbody 的每一行都追加 "|"（包括空值），
  // 因此这里必须始终按整班人数对齐，不能只发已填的行。
  const included = computed;

  const width = (key) => included.map(({ row, result }) => {
    if (key === 'zhcj') return result.zhcj ?? '';
    if (key === 'cjyxbj') return result.complete ? '1' : '0';
    if (key === 'tsqtqmcjbj') return String(row.tsqtqmcjbz || '') === '1' ? '1' : '0';
    return String(row[key] ?? '');
  });
  const number = computed.filter(({ result }) => {
    const score = Number(result.zhcj);
    return Number.isFinite(score) && score >= 59 && score < 60;
  }).length;

  const payload = {
    xn: String(xn), xq: String(xq), kc: params.kcdm || item.kcdm, skbjdm: item.skbjdm,
    dyrkjs: params.dyrkjs || '', derkjs: params.derkjs || '',
    dsrkjs: params.dsrkjs || '', dsirkjs: params.dsirkjs || '',
    zhdxcjbz: params.zhdxcjbz || '', pxfs: 'axh',
    secondflag: '1', hd: mode === 'save' ? '1' : '0',
    tjbj: completeAll ? '0' : '1', number: String(number), cjxgbz: '0',
    totalcount: String(rows.length), zhcount1: '0', zhcount2: '0',
    hidOption: mode === 'submit' ? 'Submit' : 'Save',
  };
  for (const key of ROW_ARRAYS) payload[key] = joinRows(width(key));
  return payload;
}

function callbackJson(text) {
  const match = String(text || '').match(/parent\._callBack\(("(?:[^"\\]|\\.)*")\)/);
  if (!match) return null;
  try { return JSON.parse(JSON.parse(match[1])); } catch { return null; }
}

function scoreError(value) {
  const text = String(value ?? '').trim();
  if (!text) return false;
  const score = scoreOf(text);
  return score === null || score < 0 || score > 100;
}

function hasInvalidScore(row, config) {
  const bzCode = String(row.bz || '').split(',')[0].trim();
  if (bzCode === '01' || bzCode === '02' || bzCode === '03') return false;
  if (config.zhcj.only) return scoreError(row.zhcj);
  return SCORE_COLUMNS.some((column) => {
    const meta = config[column.key];
    return meta?.visible && meta.percent && scoreError(row[column.key]);
  });
}

export async function saveGradeEntry(session, term, item, rows, mode, options = {}) {
  const grid = await loadEntryGrid(session, term, item);
  const config = grid.columns;
  // 服务端重新拉一次名单后按学号合并，避免客户端伪造隐藏字段。
  const current = grid.items.map((original) => {
    const base = { ...original, ...(original.hidden || {}) };
    const edit = rows.find((row) => String(row.studentId) === String(original.studentId));
    return edit ? { ...base, ...edit } : base;
  });
  const invalid = current.filter((row) => hasInvalidScore(row, config));
  if (invalid.length) {
    throw Object.assign(new Error(`有 ${invalid.length} 名学生的成绩不在 0–100 范围内，不能保存`), { status: 400 });
  }
  if (mode === 'submit') {
    const missing = current.filter((row) => !rowComplete(row, config));
    if (missing.length) {
      throw Object.assign(new Error(`还有 ${missing.length} 名学生未填成绩或备注，不能提交`), { status: 400 });
    }
  }
  const payload = buildEntryPayload(term, item, current, mode, config);
  if (options.preview) {
    return {
      preview: true,
      payload,
      note: '预览模式：确认无误后携带 confirm:true 才会真正保存',
    };
  }
  const result = await session.text(SAVE_PATH, {
    method: 'POST',
    referer: session.resolve(ENTRY_REFERER),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: gbkFormEncode(payload),
  });
  const data = callbackJson(result.text);
  if (!data) throw Object.assign(new Error('教务返回异常，成绩可能未保存'), { status: 502 });
  return { data, status: Number(data.status) || 0, message: data.message || '' };
}

export { FIVE_LEVELS, SAVE_PATH };
