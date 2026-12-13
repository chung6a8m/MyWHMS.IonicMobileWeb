import { Component, type ReactNode } from 'react';
import { reportAssetFailure } from './asset-recovery';

type Props = { children: ReactNode; fallback: ReactNode | ((retry: () => void) => ReactNode) };

export class AssetBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    reportAssetFailure();
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const { fallback } = this.props;
    return typeof fallback === 'function' ? fallback(() => this.setState({ failed: false })) : fallback;
  }
}
