import { useState } from 'react';
import { GraduationCap, LogOut } from './Icons';
import type { PageKey, Term } from '../types';

export const PAGES: { key: PageKey; label: string }[] = [
  { key: 'schedule', label: '周课表' },
  { key: 'tasks', label: '教学任务' },
  { key: 'progress', label: '教学进度' },
  { key: 'grades', label: '成绩' },
  { key: 'internship', label: '实习周志' },
];

interface AppHeaderProps {
  username: string;
  terms: Term[];
  term: string;
  /** 切换学期可能要先弹确认框，所以允许返回 Promise；返回 false 表示用户取消。 */
  onTermChange: (value: string) => boolean | Promise<boolean>;
  page: PageKey;
  onPageChange: (page: PageKey) => void;
  onLogout: () => void;
  loggingOut: boolean;
}

export function AppHeader({ username, terms, term, onTermChange, page, onPageChange, onLogout, loggingOut }: AppHeaderProps) {
  // 确认框打开期间锁住下拉，避免连点触发多次切换。
  const [switching, setSwitching] = useState(false);

  const handleTermChange = async (select: HTMLSelectElement) => {
    const next = select.value;
    if (next === term) return;
    setSwitching(true);
    try {
      const accepted = await onTermChange(next);
      // React 只在 term 变化时重绘下拉，用户取消时必须手动把 DOM 选回原值。
      if (!accepted) select.value = term;
    } finally {
      setSwitching(false);
    }
  };

  return (
    <>
      <a className="skip-link" href="#main">
        跳到主内容
      </a>
      <nav className="product-nav" aria-label="页面导航">
        <div className="product-nav-inner">
          <span className="product-name">
            <GraduationCap aria-hidden="true" />
            教师工作台
          </span>
          <div className="product-links" role="group" aria-label="功能切换">
            {PAGES.map((item) => (
              <button
                key={item.key}
                className={'product-link' + (page === item.key ? ' active' : '')}
                type="button"
                aria-current={page === item.key ? 'page' : undefined}
                onClick={() => onPageChange(item.key)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="product-meta">
            <label className="term-select">
              <span className="visually-hidden">选择学期</span>
              <select
                value={term}
                disabled={terms.length === 0 || switching}
                onChange={(event) => { void handleTermChange(event.currentTarget); }}
              >
                {terms.length === 0 && <option value="">暂无学期数据</option>}
                {terms.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <span className="ns-user" title={username || '教师'}>
              {username || '教师'}
            </span>
            <button className="icon-button" type="button" aria-label="退出登录" title="退出登录" disabled={loggingOut} onClick={onLogout}>
              <LogOut aria-hidden="true" />
            </button>
          </div>
        </div>
      </nav>
    </>
  );
}
