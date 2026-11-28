import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ErrorBoundary } from '../src/ui/ErrorBoundary.tsx';

function Boom({ fail }: { fail: boolean }) {
  if (fail) throw new Error('bad data');
  return <p>fine</p>;
}

describe('ErrorBoundary', () => {
  afterEach(cleanup);

  it('shows the fallback instead of unmounting the app, and recovers when the input changes', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const fallback = (e: Error) => <p role="alert">{e.message}</p>;
      const { rerender } = render(<main><ErrorBoundary resetKey={1} fallback={fallback}><Boom fail /></ErrorBoundary></main>);
      expect(screen.getByRole('alert').textContent).toBe('bad data');
      expect(screen.getByRole('main')).toBeTruthy();
      rerender(<main><ErrorBoundary resetKey={2} fallback={fallback}><Boom fail={false} /></ErrorBoundary></main>);
      expect(screen.getByText('fine')).toBeTruthy();
    } finally {
      spy.mockRestore();
    }
  });
});
