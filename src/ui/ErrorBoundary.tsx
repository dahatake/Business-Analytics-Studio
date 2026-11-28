import { Component, type ReactNode } from 'react';

/**
 * Keeps a render error inside one part of a screen. Without it React unmounts the whole app and the user sees a blank
 * page (measured 2026-11-28: a pasted Project pack with a null entity blanked the import screen). `resetKey` clears
 * the error when the input changes.
 */
export class ErrorBoundary extends Component<{ fallback: (error: Error) => ReactNode; resetKey?: unknown; children: ReactNode }, { error: Error | null; key: unknown }> {
  override state: { error: Error | null; key: unknown } = { error: null, key: this.props.resetKey };

  static getDerivedStateFromError(error: unknown): { error: Error } {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  static getDerivedStateFromProps(props: { resetKey?: unknown }, state: { error: Error | null; key: unknown }) {
    return props.resetKey !== state.key ? { error: null, key: props.resetKey } : null;
  }

  override componentDidCatch(error: unknown) {
    console.error('Render error contained by ErrorBoundary', error);
  }

  override render() {
    return this.state.error ? this.props.fallback(this.state.error) : this.props.children;
  }
}
