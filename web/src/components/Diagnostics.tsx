/**
 * 技术细节折叠块：首行只对教师说「影响什么、下一步做什么」，
 * 接口路径、端口、堆栈这类信息收在这里默认收起，需要时再展开。
 */
export function Diagnostics({ detail, label = '查看技术细节' }: { detail?: string | null; label?: string }) {
  const text = String(detail || '').trim();
  if (!text) return null;
  return (
    <details className="diagnostics">
      <summary>{label}</summary>
      <pre>{text}</pre>
    </details>
  );
}
