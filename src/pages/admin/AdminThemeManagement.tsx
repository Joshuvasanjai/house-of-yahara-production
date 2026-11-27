import { useEffect, useState } from 'react';
import { Check, Eye, RotateCcw, Save } from 'lucide-react';
import { useSiteSettings } from '@/contexts/SiteSettingsContext';
import { DEFAULT_THEME_MANAGEMENT } from '@/lib/themeConfig';
import { saveSettings } from '@/services/settings';
import type { SiteSettings, ThemePalette } from '@/types';

const PALETTE_FIELDS: { key: keyof ThemePalette; label: string }[] = [
  { key: 'background', label: 'Primary background' },
  { key: 'secondaryBackground', label: 'Secondary background' },
  { key: 'cardBackground', label: 'Card background' },
  { key: 'text', label: 'Text color' },
  { key: 'heading', label: 'Heading color' },
  { key: 'buttonBackground', label: 'Button background' },
  { key: 'buttonText', label: 'Button text' },
  { key: 'border', label: 'Border color' },
  { key: 'accent', label: 'Accent color' },
  { key: 'navigationBackground', label: 'Navigation background' },
  { key: 'footerBackground', label: 'Footer background' },
];

export function AdminThemeManagement() {
  const {
    settings,
    refresh,
    error: settingsError,
    heroImageAvailable,
    heroImageLoading,
  } = useSiteSettings();
  const [draft, setDraft] = useState(settings.themeManagement);
  const [previewMode, setPreviewMode] = useState<'light' | 'dark'>('light');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setDraft(settings.themeManagement);
  }, [settings.themeManagement]);

  const updatePalette = (mode: 'light' | 'dark', key: keyof ThemePalette, value: string) => {
    setDraft((current) => ({
      ...current,
      [mode]: { ...current[mode], [key]: value },
    }));
  };

  const publish = async () => {
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const { error: saveError } = await saveSettings({
        ...settings,
        themeManagement: draft,
      } as SiteSettings);
      if (saveError) throw new Error(saveError);
      if (!(await refresh())) {
        throw new Error('The theme was saved but the latest settings could not be reloaded.');
      }
      setMessage('Theme published across the website.');
    } catch (publishError) {
      setError(publishError instanceof Error ? publishError.message : 'Could not publish the theme.');
    } finally {
      setSaving(false);
    }
  };

  const preview = draft[previewMode];
  return (
    <section className="space-y-8">
      <header className="flex flex-col justify-between gap-4 border-b border-border/40 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="label-sm mb-2 text-muted">DESIGN SYSTEM</p>
          <h1 className="font-serif text-4xl text-heading">Theme Management</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted">Configure independent palettes for each mode and preview before publishing.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => {
            setDraft(structuredClone(DEFAULT_THEME_MANAGEMENT));
            setMessage('Defaults restored in this draft. Publish to apply them.');
            setError('');
          }} className="inline-flex items-center gap-2 border border-border px-4 py-2 text-sm">
            <RotateCcw size={15} /> Reset to default
          </button>
          <button type="button" onClick={() => void publish()} disabled={saving} className="inline-flex items-center gap-2 bg-button px-4 py-2 text-sm text-button-text disabled:opacity-50">
            {saving ? <span className="animate-spin">◌</span> : <Save size={15} />}
            {saving ? 'Publishing…' : 'Save & publish'}
          </button>
        </div>
      </header>

      <div className="grid gap-8 xl:grid-cols-[minmax(0,1.3fr)_minmax(300px,0.7fr)]">
        <div className="space-y-6">
          <section className="border border-border/50 bg-card p-5 sm:p-6">
            <h2 className="font-serif text-2xl text-heading">Visitor preferences</h2>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="flex items-center justify-between gap-4 border border-border/50 p-4 text-sm">
                <span>Enable dark mode</span>
                <input type="checkbox" checked={draft.darkModeEnabled} onChange={(event) => setDraft((current) => ({
                  ...current,
                  darkModeEnabled: event.target.checked,
                  defaultTheme: !event.target.checked && current.defaultTheme === 'dark' ? 'light' : current.defaultTheme,
                }))} className="h-4 w-4 accent-primary" />
              </label>
              <label className="flex flex-col gap-2 text-sm">
                <span>Default theme for new visitors</span>
                <select value={draft.defaultTheme} onChange={(event) => setDraft((current) => ({
                  ...current,
                  defaultTheme: event.target.value as typeof current.defaultTheme,
                }))} className="border border-border bg-background px-3 py-2">
                  <option value="light">Light mode</option>
                  {draft.darkModeEnabled && <option value="dark">Dark mode</option>}
                  <option value="system">System preference</option>
                </select>
              </label>
            </div>
            <p className="mt-3 text-xs text-muted">A visitor’s saved choice takes precedence over this default. Changes are stored in the existing administrator-protected website settings.</p>
          </section>

          {(['light', 'dark'] as const).map((mode) => (
            <section key={mode} className="border border-border/50 bg-card p-5 sm:p-6">
              <div className="mb-5 flex items-center justify-between gap-4">
                <div>
                  <p className="label-sm text-muted">{mode === 'light' ? 'DAYLIGHT PALETTE' : 'EVENING PALETTE'}</p>
                  <h2 className="mt-1 font-serif text-2xl capitalize text-heading">{mode} mode</h2>
                </div>
                <button type="button" onClick={() => setPreviewMode(mode)} className={`inline-flex items-center gap-2 border px-3 py-2 text-xs ${previewMode === mode ? 'border-primary bg-background-dark' : 'border-border'}`}>
                  <Eye size={14} /> Preview
                </button>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {PALETTE_FIELDS.map(({ key, label }) => (
                  <label key={key} className="flex items-center gap-3 border border-border/40 p-3">
                    <input
                      type="color"
                      value={draft[mode][key]}
                      onChange={(event) => updatePalette(mode, key, event.target.value)}
                      aria-label={`${mode} mode ${label}`}
                      className="h-10 w-10 cursor-pointer border-0 bg-transparent p-0"
                    />
                    <span className="min-w-0 flex-1 text-xs text-muted">{label}</span>
                    <input
                      value={draft[mode][key]}
                      onChange={(event) => updatePalette(mode, key, event.target.value)}
                      aria-label={`${mode} mode ${label} hex value`}
                      className="w-24 border border-border bg-background px-2 py-1.5 font-mono text-xs"
                      pattern="^#[0-9A-Fa-f]{6}$"
                    />
                  </label>
                ))}
              </div>
            </section>
          ))}
        </div>

        <aside className="xl:sticky xl:top-8 xl:self-start">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-serif text-2xl text-heading">Live preview</h2>
            <span className="label-sm text-muted">{previewMode.toUpperCase()}</span>
          </div>
          <div
            className="overflow-hidden border shadow-sm"
            style={{ backgroundColor: preview.background, color: preview.text, borderColor: preview.border }}
          >
            <div className="flex items-center justify-between border-b px-4 py-3" style={{ backgroundColor: preview.navigationBackground, borderColor: preview.border }}>
              <span className="font-serif text-xs tracking-[0.2em]" style={{ color: preview.heading }}>HOUSE OF YAHARA</span>
              <span className="text-[10px] tracking-widest">SHOP · ABOUT · BAG</span>
            </div>
            <div className="p-5">
              <p className="text-[9px] tracking-[0.2em]" style={{ color: preview.accent }}>CURATED LIVING</p>
              <h3 className="mt-2 font-serif text-3xl" style={{ color: preview.heading }}>Objects with intention.</h3>
              <p className="mt-2 text-xs leading-relaxed">A considered edit for spaces that feel like home.</p>
              <div className="mt-5 border p-3" style={{ backgroundColor: preview.cardBackground, borderColor: preview.border }}>
                <div className="aspect-[4/3]" style={{ backgroundColor: preview.secondaryBackground }} />
                <p className="mt-3 font-serif text-lg" style={{ color: preview.heading }}>The artisan collection</p>
                <button type="button" className="mt-3 px-4 py-2 text-[10px] tracking-widest" style={{ backgroundColor: preview.buttonBackground, color: preview.buttonText }}>
                  DISCOVER
                </button>
              </div>
            </div>
            <div className="px-4 py-4 text-[10px]" style={{ backgroundColor: preview.footerBackground, color: preview.text }}>HOUSE OF YAHARA · EST. 2024</div>
          </div>
          {(message || error) && (
            <p role={error ? 'alert' : 'status'} className={`mt-4 text-sm ${error ? 'text-red-700' : 'text-green-700'}`}>
              {error || <><Check size={15} className="mr-1 inline" />{message}</>}
            </p>
          )}
          {settingsError && (
            <p role="alert" className="mt-4 text-sm text-red-700">
              Could not refresh the shared website settings: {settingsError}
              <button type="button" onClick={() => void refresh()} className="ml-3 underline">
                Retry
              </button>
            </p>
          )}
          {!settingsError && settings.hero.image && !settings.hero.video && !heroImageLoading && !heroImageAvailable && (
            <p role="alert" className="mt-4 text-sm text-red-700">
              The saved homepage background could not be loaded. The public hero is using its theme-color fallback.
              <button type="button" onClick={() => void refresh()} className="ml-3 underline">
                Retry
              </button>
            </p>
          )}
        </aside>
      </div>
    </section>
  );
}
