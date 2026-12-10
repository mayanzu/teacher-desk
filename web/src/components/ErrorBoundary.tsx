import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle } from './Icons';

interface ErrorBoundaryProps {
  children: ReactNode;
  /** 变化时自动清掉错误状态，用于「切换页面/学期后重试」而不必整页刷新。 */
  resetKey?: string;
  /** 给用户看的定位信息，例如「成绩录入」。 */
  scope?: string;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * 渲染期异常兜底：任何子组件抛错都只降级这一块区域，不再整页白屏。
 * 事件回调和异步请求里的错误不会走到这里，那些由各自的 try/catch 处理。
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // 保留控制台线索：这是本地部署的教务工具，出问题时用户需要能把这段贴出来。
    console.error('[ErrorBoundary]', this.props.scope ?? 'app', error, info.componentStack);
  }

  componentDidUpdate(previous: ErrorBoundaryProps): void {
    if (previous.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  private readonly handleRetry = (): void => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    const { scope } = this.props;
    return (
      <div className="state-box is-error boundary-fallback" role="alert">
        <span className="state-icon" aria-hidden="true">
          <AlertTriangle />
        </span>
        <strong className="state-title">{scope ? `${scope}出错了` : '页面出错了'}</strong>
        <p className="state-message">
          这一块没能正常显示，其他功能不受影响。可以先重试，不行再刷新整个页面。
        </p>
        <p className="state-hint boundary-detail">{error.message || '未知错误'}</p>
        <div className="boundary-actions">
          <button className="kbtn primary" type="button" onClick={this.handleRetry}>
            重试
          </button>
          <button className="kbtn ghost" type="button" onClick={() => window.location.reload()}>
            刷新页面
          </button>
        </div>
      </div>
    );
  }
}
