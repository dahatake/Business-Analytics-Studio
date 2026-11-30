import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { activatePack } from '../src/data/pack.ts';
import { samplePack } from '../src/data/sample.ts';
import { saveImportedPack, setMemoryPackStore } from '../src/data/packStore.ts';
import type { LogoUsage } from '../src/modules/ops/brand.ts';
import { TopBarSlot } from '../src/modules/project/global.tsx';
import { HomeScreen } from '../src/modules/project/HomeScreen.tsx';
import { LaunchScreen } from '../src/modules/project/LaunchScreen.tsx';
import { useProjects } from '../src/state/projects.ts';
import { useSettings } from '../src/state/settings.ts';

const logo: LogoUsage = {
  src: 'brand/company.png',
  alt: { ja: '企業ロゴ', en: 'Company logo' },
  minWidthPx: 120,
  clearSpaceRatio: 0.5,
  backgrounds: ['light'],
};
function loadLogo(value: LogoUsage = logo, projectId = 'pa') {
  activatePack({
    ...samplePack, isSample: false,
    extensions: { ...samplePack.extensions, brand: { primary: '#1267B4', logo: value } },
  }, { kind: 'imported', projectId });
}

beforeEach(() => {
  window.matchMedia ??= ((query: string) => ({
    matches: false, media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {},
    addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  })) as typeof window.matchMedia;
  useSettings.setState({ lang: 'en', theme: 'dark' });
  useProjects.setState({
    companies: [{ id: 'a', name: 'Acme', createdAt: '' }, { id: 'b', name: 'Other', createdAt: '' }],
    projects: [
      { id: 'pa', companyId: 'a', name: 'A project', createdAt: '', step: 'asis' },
      { id: 'pb', companyId: 'b', name: 'B project', createdAt: '', step: 'asis' },
    ],
    target: { kind: 'project', projectId: 'pa' },
  });
  loadLogo();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  activatePack(samplePack, { kind: 'sample' });
  localStorage.removeItem('bas.packs.index');
  setMemoryPackStore();
});

describe('company logo in the shared project header', () => {
  it('shows the saved company logo beside its name on the launch screen', async () => {
    setMemoryPackStore();
    await saveImportedPack({
      projectId: 'pa',
      packId: 'acme-pack',
      company: samplePack.company,
      isSample: false,
      entities: samplePack.entities.length,
      importedAt: '2026-11-30T00:00:00Z',
      files: [],
    }, {
      ...samplePack,
      isSample: false,
      extensions: { brand: { primary: '#1267B4', logo } },
    });

    render(<LaunchScreen />);
    const company = screen.getByTestId('launch-company-Acme');
    await waitFor(() => expect(company.querySelector('[data-testid="proj-company-logo"]')).not.toBeNull());
    expect(company.querySelector('[data-testid="proj-company-logo"]')?.getAttribute('alt')).toBe('Company logo');
    expect(screen.getByTestId('launch-company-Other').querySelector('[data-testid="proj-company-logo"]')).toBeNull();
    expect(screen.getByTestId('launch-sample').querySelector('[data-testid="proj-company-logo"]')).toBeNull();
  });

  it('shows the current project logo before the company and project name on the main screen', () => {
    render(<HomeScreen />);
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading.textContent).toBe('Acme-A project');
    expect(heading.firstElementChild?.contains(heading.querySelector('[data-testid="proj-company-logo"]'))).toBe(true);
  });

  it('shows the owning logo beside the work target, preserving proportions and usage conditions', () => {
    render(<TopBarSlot restricted />);
    const image = screen.getByTestId('proj-company-logo') as HTMLImageElement;
    expect(screen.getByTestId('proj-target-menu').textContent).toContain('Acme-A project');
    expect(image.alt).toBe('Company logo');
    expect(image.src).toContain('/brand/company.png');
    Object.defineProperties(image, { naturalWidth: { value: 400 }, naturalHeight: { value: 100 } });
    fireEvent.load(image);
    expect(image.style.width).toBe('120px');
    expect(image.style.height).toBe('auto');
    expect(image.parentElement?.style.padding).toBe('15px');
    expect(image.parentElement?.dataset.background).toBe('light');
    act(() => useSettings.setState({ lang: 'ja' }));
    expect(image.alt).toBe('企業ロゴ');
  });

  it('never carries a previous project logo into another project or the demo', () => {
    const view = render(<TopBarSlot restricted />);
    act(() => useProjects.setState({ target: { kind: 'project', projectId: 'pb' } }));
    expect(screen.queryByTestId('proj-company-logo')).toBeNull();
    expect(screen.getByTestId('proj-target-menu').textContent).toContain('Other-B project');
    loadLogo({ ...logo, src: 'brand/other.png' }, 'pb');
    view.rerender(<TopBarSlot restricted />);
    expect(screen.getByTestId('proj-company-logo').getAttribute('src')).toContain('brand/other.png');
    act(() => useProjects.setState({ target: { kind: 'demo' } }));
    expect(screen.queryByTestId('proj-company-logo')).toBeNull();
  });

  it('retains the work target without a logo and recovers from a failed image when the source changes', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const view = render(<TopBarSlot restricted />);
    fireEvent.error(screen.getByTestId('proj-company-logo'));
    expect(screen.queryByTestId('proj-company-logo')).toBeNull();
    expect(screen.getByTestId('proj-target-menu').textContent).toContain('Acme-A project');
    expect(warn).toHaveBeenCalledOnce();
    const image = 'data:image/png;base64,AAAA';
    loadLogo({ ...logo, image });
    view.rerender(<TopBarSlot restricted />);
    expect(screen.getByTestId('proj-company-logo').getAttribute('src')).toBe(image);
    activatePack(samplePack, { kind: 'sample' });
    view.rerender(<TopBarSlot restricted />);
    expect(screen.queryByTestId('proj-company-logo')).toBeNull();
    expect(screen.getByTestId('proj-target-menu').textContent).toContain('Acme-A project');
  });
});
