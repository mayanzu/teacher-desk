import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { api, readApiCache, errorMessage, isUnauthorized, ApiError } from '../api';
import { useConfirm } from './ConfirmDialog';
import { ErrorState, LoadingState } from './StateViews';
import { BulkPastePanel } from './gradeEntry/BulkPastePanel';
import { GradeCourseList } from './gradeEntry/GradeCourseList';
import { GradeRow } from './gradeEntry/GradeRow';
import {
  SCORE_KEYS,
  bulkTargetsFor,
  computeTotal,
  parseBulkPaste,
  remarkLabel,
  rowComplete,
  sameScoreValue,
  summarizeRows,
  targetValue,
  type BulkMode,
  type BulkTarget,
  type BulkTargetOption,
  type ScoreKey,
} from '../lib/gradeEntry';
import type {
  GradeEntryClassesData,
  GradeEntryCourse,
  GradeEntryGridData,
  GradeEntryStudent,
} from '../types';

interface GradeEntryProps {
  term: string;
  onUnauthorized: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

function focusBulkCell(element: HTMLElement) {
  element.focus();
  if (element instanceof HTMLInputElement) element.select();
}

/**
 * 成绩登记册录入：课程列表 → 学生成绩表（单格录入 / 批量粘贴 / 筛选）→ 暂存或提交。
 * 纯计算（解析粘贴、算综合成绩、统计）都在 lib/gradeEntry.ts，这里只管状态与交互。
 */
export function GradeEntry({ term, onUnauthorized, onDirtyChange }: GradeEntryProps) {
  const cached = readApiCache<GradeEntryClassesData>('grade-entry/classes', term);
  const [courses, setCourses] = useState<GradeEntryCourse[]>(cached?.items ?? []);
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [listEpoch, setListEpoch] = useState(0);
  const [selected, setSelected] = useState<GradeEntryCourse | null>(null);
  const [grid, setGrid] = useState<GradeEntryGridData | null>(null);
  const [rows, setRows] = useState<GradeEntryStudent[]>([]);
  const [gridLoading, setGridLoading] = useState(false);
  const [gridError, setGridError] = useState('');
  const [gridEpoch, setGridEpoch] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState<'' | 'save' | 'submit'>('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [listStale, setListStale] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkTarget, setBulkTarget] = useState<BulkTarget>('pscj');
  const [bulkMode, setBulkMode] = useState<BulkMode>('match');
  const dirtyChangeRef = useRef(onDirtyChange);
  const bulkRef = useRef<HTMLElement | null>(null);
  const confirm = useConfirm();

  // 行组件靠 memo 跳过重渲染，回调必须是稳定引用；最新状态放 ref 里读。
  const gridRef = useRef<GradeEntryGridData | null>(null);
  const rowsRef = useRef<GradeEntryStudent[]>([]);
  const savingRef = useRef(false);
  const bulkTargetsRef = useRef<BulkTargetOption[]>([]);
  useEffect(() => {
    gridRef.current = grid;
    rowsRef.current = rows;
    savingRef.current = Boolean(saving);
    bulkTargetsRef.current = bulkTargets;
  });

  useEffect(() => {
    dirtyChangeRef.current = onDirtyChange;
  }, [onDirtyChange]);

  useEffect(() => {
    dirtyChangeRef.current?.(dirty);
  }, [dirty]);

  useEffect(() => () => { dirtyChangeRef.current?.(false); }, []);

  useEffect(() => {
    setQuery('');
    setOnlyMissing(false);
    setBulkOpen(false);
    setBulkText('');
    setBulkMode('match');
    if (selected) setListStale(false);
  }, [selected]);

  useEffect(() => {
    let cancelled = false;
    const snapshot = readApiCache<GradeEntryClassesData>('grade-entry/classes', term);
    setLoading(!snapshot);
    setError('');
    setWarning('');
    setSelected(null);
    setGrid(null);
    setRows([]);
    setNotice('');
    if (snapshot) setCourses(snapshot.items ?? []);
    api.gradeEntryClasses(term, { refresh: listEpoch > 0 })
      .then((data) => {
        if (!cancelled) setCourses(data.items ?? []);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (isUnauthorized(err)) {
          onUnauthorized();
          return;
        }
        if (snapshot || courses.length) setWarning(`刷新失败（${errorMessage(err)}），正在显示上一次加载的列表。`);
        else setError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
    // courses 只用于判断是否保留旧列表，故意不放进依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term, listEpoch, onUnauthorized]);

  useEffect(() => {
    if (!grid) return;
    const options = bulkTargetsFor(grid);
    setBulkTarget((current) => (
      options.some((item) => item.key === current) ? current : options[0]?.key ?? 'pscj'
    ));
  }, [grid]);

  useEffect(() => {
    if (bulkMode === 'order' && (query.trim() || onlyMissing)) setBulkMode('match');
  }, [bulkMode, query, onlyMissing]);

  useEffect(() => {
    if (!bulkOpen) return;
    const timer = window.setTimeout(() => {
      bulkRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 50);
    return () => window.clearTimeout(timer);
  }, [bulkOpen]);

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    setGridLoading(true);
    setGridError('');
    api.gradeEntryGrid(term, selected.kcdm, selected.skbjdm, { refresh: gridEpoch > 0 })
      .then((data) => {
        if (cancelled) return;
        setGrid(data);
        setRows(data.items ?? []);
        setDirty(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (isUnauthorized(err)) {
          onUnauthorized();
          return;
        }
        if (err instanceof ApiError && err.status === 409) {
          setGrid(null);
          setSelected(null);
          setNotice(errorMessage(err));
          setListEpoch((value) => value + 1);
          return;
        }
        setGridError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setGridLoading(false);
      });
    return () => { cancelled = true; };
  }, [term, selected, gridEpoch, onUnauthorized]);

  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  // 一次遍历拿到四项统计，避免大表格上扫四遍。
  // completed 与 missing 互为补数，界面统一用「已完成 / 待补全」这一组数字。
  const { filled, missing, invalid, completed } = useMemo(
    () => summarizeRows(rows, grid?.columns ?? null),
    [rows, grid],
  );

  const visibleKeys = useMemo<readonly ScoreKey[]>(
    () => SCORE_KEYS.filter((key) => grid?.columns[key]?.visible),
    [grid],
  );

  const filteredRows = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (keyword) {
        const haystack = `${row.name} ${row.studentId} ${row.className}`.toLowerCase();
        if (!haystack.includes(keyword)) return false;
      }
      if (onlyMissing && grid) return !rowComplete(row, grid.columns);
      return true;
    });
  }, [rows, query, onlyMissing, grid]);

  const bulkTargets = useMemo(() => (grid ? bulkTargetsFor(grid) : []), [grid]);
  const bulkTargetMeta = bulkTargets.find((item) => item.key === bulkTarget)?.column ?? null;
  const canOrderPaste = !query.trim() && !onlyMissing;
  const bulkPreview = useMemo(() => {
    if (!grid || !bulkOpen || !bulkTargetMeta) return null;
    return parseBulkPaste(bulkText, bulkTarget, bulkMode, rows, bulkTargetMeta);
  }, [grid, bulkOpen, bulkTargetMeta, bulkText, bulkTarget, bulkMode, rows]);

  const updateRow = useCallback((studentId: string, patch: Partial<GradeEntryStudent>, recompute = true) => {
    const currentGrid = gridRef.current;
    if (!currentGrid || savingRef.current) return;
    setDirty(true);
    setNotice('');
    setError('');
    setRows((current) => current.map((row) => {
      if (row.studentId !== studentId) return row;
      const next = { ...row, ...patch };
      if (recompute) next.zhcj = computeTotal(next, currentGrid.columns);
      return next;
    }));
  }, []);

  const handleScoreChange = useCallback((studentId: string, key: ScoreKey, value: string) => {
    updateRow(studentId, { [key]: value } as Partial<GradeEntryStudent>);
  }, [updateRow]);

  const handleTotalChange = useCallback((studentId: string, value: string) => {
    updateRow(studentId, { zhcj: value }, false);
  }, [updateRow]);

  const handleNoteChange = useCallback((studentId: string, value: string) => {
    updateRow(studentId, { bz1: value }, false);
  }, [updateRow]);

  const updateRemark = useCallback(async (studentId: string, value: string): Promise<boolean> => {
    if (savingRef.current) return false;
    const code = value.split(',')[0];
    const row = rowsRef.current.find((item) => item.studentId === studentId);
    const hasScore = row ? SCORE_KEYS.some((key) => String(row[key] || '').trim()) : false;
    if (code && hasScore) {
      const ok = await confirm({
        title: '设置备注',
        message: `选择缺考、舞弊或缓考会清空「${row?.name ?? '该学生'}」已录入的成绩。`,
        confirmText: '清空并设置',
        tone: 'danger',
      });
      if (!ok) return false;
    }
    const patch: Partial<GradeEntryStudent> = { bz: value };
    if (code === '01' || code === '02') {
      for (const key of SCORE_KEYS) patch[key] = '';
      patch.zhcj = '0';
      updateRow(studentId, patch, false);
    } else if (code === '03') {
      for (const key of SCORE_KEYS) patch[key] = '';
      patch.zhcj = '';
      updateRow(studentId, patch, false);
    } else {
      updateRow(studentId, patch);
    }
    return true;
  }, [confirm, updateRow]);

  const handleRemarkChange = useCallback((studentId: string, value: string, select: HTMLSelectElement) => {
    const original = rowsRef.current.find((item) => item.studentId === studentId)?.bz ?? '';
    void updateRemark(studentId, value).then((ok) => {
      // 用户取消时 state 没变，React 不会重绘这个下拉，手动选回原值。
      if (!ok) select.value = original;
    });
  }, [updateRemark]);

  const handleScoreKeyDown = useCallback((event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Enter' || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.currentTarget.dataset.scoreKey as BulkTarget | undefined;
    if (!target) return;
    event.preventDefault();
    const cells = [...document.querySelectorAll<HTMLElement>(`[data-score-key="${target}"]`)]
      .filter((cell) => !cell.hasAttribute('disabled'));
    const index = cells.indexOf(event.currentTarget);
    if (index < 0) return;
    if (index < cells.length - 1) {
      focusBulkCell(cells[index + 1]);
      return;
    }
    const targetKeys = bulkTargetsRef.current.map((item) => item.key);
    const targetIndex = targetKeys.indexOf(target);
    const nextKey = targetKeys[targetIndex + 1];
    if (nextKey) {
      const first = document.querySelector<HTMLElement>(`[data-score-key="${nextKey}"]:not([disabled])`);
      if (first) focusBulkCell(first);
    }
  }, []);

  const handleCellPaste = useCallback((event: ClipboardEvent<HTMLElement>) => {
    const target = event.currentTarget.dataset.scoreKey as BulkTarget | undefined;
    if (!target || !bulkTargetsRef.current.some((item) => item.key === target)) return;
    const text = event.clipboardData.getData('text/plain');
    if (!text || !/[\r\n\t]/.test(text)) return;
    event.preventDefault();
    setBulkTarget(target);
    setBulkMode('match');
    setBulkText(text);
    setBulkOpen(true);
  }, []);

  function toggleBulk() {
    if (saving) return;
    if (bulkOpen) {
      setBulkOpen(false);
      setBulkText('');
      return;
    }
    setBulkText('');
    setBulkMode('match');
    setBulkOpen(true);
  }

  function closeBulk() {
    setBulkOpen(false);
    setBulkText('');
    setBulkMode('match');
  }

  async function applyBulkPaste() {
    if (!grid || !bulkPreview || !bulkTargetMeta || saving) return;
    const matches = bulkPreview.matches;
    if (!matches.length) return;
    const valueById = new Map(matches.map((item) => [item.studentId, item.value]));
    const changedRows = rows.filter((row) => {
      const value = valueById.get(row.studentId);
      if (value === undefined || remarkLabel(row.bz)) return false;
      return !sameScoreValue(targetValue(row, bulkTarget), value, bulkTargetMeta.format);
    });
    if (!changedRows.length) {
      setBulkOpen(false);
      setBulkText('');
      setNotice('粘贴的成绩与当前表格一致，没有需要修改的内容。');
      return;
    }
    if (bulkMode === 'order' || bulkPreview.overwrite > 0) {
      const parts: string[] = [];
      if (bulkMode === 'order') {
        parts.push(`将按当前表格顺序填入 ${matches.length} 名学生的${bulkTargetMeta.label}，请确认 Excel 行序一致`);
      }
      if (bulkPreview.overwrite > 0) {
        parts.push(`有 ${bulkPreview.overwrite} 名学生的${bulkTargetMeta.label}已有成绩，会被覆盖`);
      }
      const ok = await confirm({
        title: '批量填入成绩',
        message: `${parts.join('；')}。`,
        confirmText: '填入',
        tone: bulkPreview.overwrite > 0 ? 'danger' : 'default',
      });
      if (!ok) return;
    }

    setRows((current) => current.map((row) => {
      const value = valueById.get(row.studentId);
      if (value === undefined || remarkLabel(row.bz)) return row;
      const next = { ...row };
      if (bulkTarget === 'zhcj') next.zhcj = value;
      else {
        next[bulkTarget] = value;
        next.zhcj = computeTotal(next, grid.columns);
      }
      return next;
    }));
    setDirty(true);
    setError('');
    setNotice(
      `已批量填入 ${changedRows.length} 名学生的${bulkTargetMeta.label}，请核对后暂存。`
      + (bulkPreview.locked ? `（跳过 ${bulkPreview.locked} 名已有备注的学生）` : ''),
    );
    setBulkOpen(false);
    setBulkText('');
  }

  async function leaveGrid() {
    if (dirty) {
      const ok = await confirm({
        title: '返回课程列表',
        message: '有未保存的成绩修改，返回列表后这些修改会丢失。',
        confirmText: '仍然返回',
        tone: 'danger',
      });
      if (!ok) return;
    }
    if (listStale) {
      setListStale(false);
      setListEpoch((value) => value + 1);
    }
    setSelected(null);
    setGrid(null);
    setRows([]);
    setDirty(false);
  }

  async function submit(mode: 'save' | 'submit') {
    if (!grid || saving) return;
    if (invalid) {
      setError(`有 ${invalid} 名学生的成绩不是 0–100 的数字，请先修正。`);
      return;
    }
    if (mode === 'submit' && missing) {
      setError(`还有 ${missing} 名学生未填成绩或备注，不能提交。`);
      return;
    }
    const tip = mode === 'submit'
      ? `提交后 ${rows.length} 名学生的成绩将进入教务正式成绩，之后可能无法自行修改，需要更正要联系教学管理。`
      : '暂存只保存为教务草稿，不会提交给学生，之后可以继续修改。';
    const ok = await confirm({
      title: mode === 'submit' ? '确认提交正式成绩' : '暂存成绩草稿',
      message: tip,
      confirmText: mode === 'submit' ? '确认提交成绩' : '暂存草稿',
      tone: mode === 'submit' ? 'danger' : 'default',
    });
    // 确认框打开期间列表/表格可能已经切换或开始保存，别把旧数据提交上去。
    if (!ok || !grid || saving) return;
    setSaving(mode);
    setError('');
    setNotice('');
    try {
      const result = await api.gradeEntrySave({
        term,
        kcdm: grid.kcdm,
        skbjdm: grid.skbjdm,
        mode,
        rows: rows.map((row) => ({
          studentId: row.studentId,
          pscj: row.pscj,
          zkcj: row.zkcj,
          mkcj: row.mkcj,
          jncj: row.jncj,
          zhcj: row.zhcj,
          bz: row.bz,
          bz1: row.bz1,
        })),
        confirm: true,
      });
      const status = result?.data ? String(result.data.status ?? '') : '';
      if (status && status !== '200') {
        setError(result.data?.message || result.message || '保存失败，请稍后重试');
        return;
      }
      setDirty(false);
      if (mode === 'submit') {
        setListStale(false);
        setSelected(null);
        setGrid(null);
        setRows([]);
        setNotice('成绩已提交。');
        setListEpoch((value) => value + 1);
        return;
      }
      setListStale(true);
      setNotice('成绩已暂存。');
      setGridEpoch((value) => value + 1);
    } catch (err: unknown) {
      if (isUnauthorized(err)) {
        onUnauthorized();
        return;
      }
      if (err instanceof ApiError && err.status === 409) {
        setGrid(null);
        setSelected(null);
        setNotice(errorMessage(err));
        setListEpoch((value) => value + 1);
        return;
      }
      setError(errorMessage(err));
    } finally {
      setSaving('');
    }
  }

  if (selected) {
    return (
      <div className="panel-card ge-panel">
        <div className="ge-head">
          <button className="kbtn ghost" type="button" disabled={Boolean(saving)} onClick={() => { void leaveGrid(); }}>← 返回列表</button>
          <div className="ge-title">
            <h3>{selected.courseName}</h3>
            <p>
              {selected.className || selected.adminClass}
              {selected.credit ? ` · 学分 ${selected.credit}` : ''}
              {selected.exam ? ` · ${selected.exam}` : ''}
              {selected.scoreMode ? ` · ${selected.scoreMode}` : ''}
            </p>
            {grid?.course.composition && <p className="ge-composition">{grid.course.composition}</p>}
          </div>
          <div className="ge-counts">
            <span><b>{completed}</b>/{rows.length} 已完成</span>
            {missing > 0 && <span className="ge-missing">{missing} 人待补全</span>}
          </div>
        </div>

        {notice && <p className="entry-notice is-success" role="status">{notice}</p>}
        {error && <p className="entry-notice is-error" role="alert">{error}</p>}

        {gridLoading && <LoadingState message="正在拉取学生成绩…" />}
        {!gridLoading && gridError && (
          <ErrorState
            title="成绩表加载失败"
            message={gridError}
            onRetry={() => setGridEpoch((value) => value + 1)}
          />
        )}
        {!gridLoading && !gridError && grid && (
          <>
            <div className="ge-toolbar">
              <label className="ge-search">
                <span>查找学生</span>
                <input
                  className="search-input"
                  type="search"
                  placeholder="姓名 / 学号 / 班级"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <label className="ge-check">
                <input type="checkbox" checked={onlyMissing} onChange={(event) => setOnlyMissing(event.target.checked)} />
                只看待补全
              </label>
              <div className="ge-toolbar-actions">
                <span className="ge-toolbar-count">显示 {filteredRows.length}/{rows.length}</span>
                <button
                  className={'kbtn ghost ge-bulk-toggle' + (bulkOpen ? ' is-active' : '')}
                  type="button"
                  disabled={Boolean(saving) || bulkTargets.length === 0}
                  aria-expanded={bulkOpen}
                  aria-controls="grade-bulk-panel"
                  onClick={toggleBulk}
                  title="从 Excel 粘贴学号/姓名和成绩，或按表格顺序粘贴整列"
                >
                  批量粘贴
                </button>
              </div>
            </div>
            <p className="ge-fast-hint">
              Excel 复制整列 → 点第一个成绩格按 Ctrl+V；纯分数列在弹出面板选“按表格顺序”。录入时按回车跳到下一行。
            </p>

            {bulkOpen && (
              <BulkPastePanel
                panelRef={bulkRef}
                targets={bulkTargets}
                target={bulkTarget}
                mode={bulkMode}
                text={bulkText}
                preview={bulkPreview}
                canOrderPaste={canOrderPaste}
                saving={Boolean(saving)}
                onTargetChange={setBulkTarget}
                onModeChange={setBulkMode}
                onTextChange={setBulkText}
                onClose={closeBulk}
                onApply={() => { void applyBulkPaste(); }}
              />
            )}

            <div className="grade-table-wrap ge-table-wrap" role="region" aria-label="成绩录入表，可滚动查看" tabIndex={0}>
              <table className="data-table grade-table ge-table">
                <thead>
                  <tr>
                    <th scope="col">序号</th>
                    <th scope="col">姓名</th>
                    <th scope="col">学号</th>
                    <th scope="col">行政班级</th>
                    {visibleKeys.map((key) => (
                      <th key={key} scope="col">
                        {grid.columns[key].label}
                        {grid.columns[key].percent > 0 && <small>{grid.columns[key].percent}%</small>}
                      </th>
                    ))}
                    <th scope="col">综合成绩</th>
                    <th scope="col">备注</th>
                    <th scope="col">说明</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.length === 0 && (
                    <tr className="is-placeholder">
                      <td colSpan={4 + visibleKeys.length + 3}>
                        {onlyMissing ? '没有待补全的学生' : '没有匹配的学生'}
                      </td>
                    </tr>
                  )}
                  {filteredRows.map((row) => (
                    <GradeRow
                      key={row.studentId}
                      row={row}
                      columns={grid.columns}
                      visibleKeys={visibleKeys}
                      saving={Boolean(saving)}
                      onScoreChange={handleScoreChange}
                      onTotalChange={handleTotalChange}
                      onRemarkChange={handleRemarkChange}
                      onNoteChange={handleNoteChange}
                      onScoreKeyDown={handleScoreKeyDown}
                      onCellPaste={handleCellPaste}
                    />
                  ))}
                </tbody>
              </table>
            </div>

            <div className="ge-savebar">
              <span>
                共 {rows.length} 人 · 已完成 {completed} 人
                {missing > 0 && <b className="ge-missing"> · {missing} 人待补全</b>}
                {filled < completed && <span> · 已开始填写 {filled} 人</span>}
                {dirty && <b className="ge-unsaved"> · 未保存</b>}
                {invalid > 0 && <b className="ge-missing"> · {invalid} 个成绩格式有误</b>}
              </span>
              <div className="ge-save-actions">
                <button className="kbtn ghost" type="button" disabled={Boolean(saving) || !dirty} title={dirty ? undefined : '没有修改需要暂存'} onClick={() => { void submit('save'); }}>
                  {saving === 'save' ? '正在暂存…' : '暂存草稿'}
                </button>
                <button className="kbtn danger" type="button" disabled={Boolean(saving) || Boolean(missing) || Boolean(invalid)} onClick={() => { void submit('submit'); }}>
                  {saving === 'submit' ? '正在提交…' : '确认提交成绩'}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    );
  }

  if (loading) {
    return (
      <div className="panel-card">
        <LoadingState message="正在拉取成绩录入课程…" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="panel-card">
        <ErrorState title="成绩录入列表加载失败" message={error} onRetry={() => setListEpoch((value) => value + 1)} />
      </div>
    );
  }

  return (
    <div className="panel-card">
      {warning && (
        <p className="notice-bar is-warn" role="status">
          <b>注意</b>
          {warning}
          <button className="kbtn ghost" type="button" onClick={() => setListEpoch((value) => value + 1)}>重试</button>
        </p>
      )}
      {notice && <p className="entry-notice is-success" role="status">{notice}</p>}
      <GradeCourseList
        courses={courses}
        onSelect={(course) => { setNotice(''); setSelected(course); }}
      />
    </div>
  );
}
