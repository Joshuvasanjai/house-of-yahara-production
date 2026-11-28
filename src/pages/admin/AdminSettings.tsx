import { useEffect, useState } from 'react';
import { AlertCircle, Check, Download, Save, Upload } from 'lucide-react';
import { DEFAULT_SETTINGS, deepMerge, useSiteSettings } from '@/contexts/SiteSettingsContext';
import { saveSettings } from '@/services/settings';
import type { SiteSettings } from '@/types';
import { ImageUploader } from '@/components/ImageUploader';

type Tab =
  | 'branding'
  | 'hero'
  | 'homepage'
  | 'about'
  | 'theme'
  | 'contact'
  | 'social'
  | 'footer'
  | 'seo'
  | 'backup';

type SocialUrlField = 'instagram' | 'facebook';

function getSocialUrlError(platform: SocialUrlField, value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return `Enter a valid ${platform} URL.`;

    const host = url.hostname.toLowerCase();
    const allowedDomains = platform === 'instagram'
      ? ['instagram.com']
      : ['facebook.com', 'fb.com'];
    const isAllowedHost = allowedDomains.some(
      (domain) => host === domain || host.endsWith(`.${domain}`)
    );
    return isAllowedHost ? null : `Enter a URL from ${platform}.`;
  } catch {
    return `Enter a valid ${platform} URL, including https://.`;
  }
}

const TABS: { key: Tab; label: string }[] = [
  { key: 'branding', label: 'Branding' },
  { key: 'hero', label: 'Hero' },
  { key: 'homepage', label: 'Homepage' },
  { key: 'about', label: 'About' },
  { key: 'theme', label: 'Theme' },
  { key: 'contact', label: 'Contact' },
  { key: 'social', label: 'Social' },
  { key: 'footer', label: 'Footer' },
  { key: 'seo', label: 'SEO' },
  { key: 'backup', label: 'Backup' },
];

const ROLLBACK_BACKUP_KEY = 'yahara-settings-rollback-v1';
const MAX_SETTINGS_BACKUP_SIZE = 1024 * 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateImportedValue(value: unknown, template: unknown, path: string): void {
  if (Array.isArray(template)) {
    if (!Array.isArray(value)) throw new Error(`Expected a list for "${path}".`);
    if (template.length === 0 && value.length > 0) {
      throw new Error(`Unsupported list contents for "${path}".`);
    }
    if (template.length > 0) {
      value.forEach((item, index) => validateImportedValue(item, template[0], `${path}[${index}]`));
    }
    return;
  }

  if (isRecord(template)) {
    if (!isRecord(value)) throw new Error(`Expected an object for "${path}".`);
    for (const [key, item] of Object.entries(value)) {
      if (!Object.prototype.hasOwnProperty.call(template, key)) {
        throw new Error(`Unsupported setting "${path}.${key}". Credentials and unknown fields are not imported.`);
      }
      validateImportedValue(item, template[key], `${path}.${key}`);
    }
    return;
  }

  if (value === null || typeof value !== typeof template) {
    throw new Error(`Invalid value for "${path}".`);
  }
  if (
    path === 'settings.themeManagement.defaultTheme' &&
    !['light', 'dark', 'system'].includes(String(value))
  ) {
    throw new Error('The imported default theme must be light, dark, or system.');
  }
}

function keepSupportedSettings(value: unknown, template: unknown): unknown {
  if (Array.isArray(template)) {
    if (!Array.isArray(value)) return template;
    return template.length > 0
      ? value.map((item) => keepSupportedSettings(item, template[0]))
      : [];
  }
  if (isRecord(template)) {
    const source = isRecord(value) ? value : {};
    return Object.fromEntries(
      Object.entries(template).map(([key, fallback]) => [
        key,
        Object.prototype.hasOwnProperty.call(source, key)
          ? keepSupportedSettings(source[key], fallback)
          : fallback,
      ])
    );
  }
  return value !== null && typeof value === typeof template ? value : template;
}

function collectImageUrls(value: unknown, path = 'settings'): { path: string; url: string }[] {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => collectImageUrls(item, `${path}[${index}]`));
  }
  if (!isRecord(value)) return [];

  return Object.entries(value).flatMap(([key, item]) => {
    const itemPath = `${path}.${key}`;
    if (typeof item === 'string' && /image|favicon/i.test(key) && item.trim()) {
      return [{ path: itemPath, url: item.trim() }];
    }
    return collectImageUrls(item, itemPath);
  });
}

async function verifyImportedImageUrls(settings: unknown): Promise<void> {
  const images = collectImageUrls(settings);
  const uniqueImages = [...new Map(images.map((image) => [image.url, image])).values()];
  const sensitiveQueryParam = /^(access[_-]?token|refresh[_-]?token|api[_-]?key|service[_-]?role|secret|password|signature|token)$/i;

  await Promise.all(uniqueImages.map(({ path, url }) => {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      throw new Error(`The imported image URL in "${path}" is invalid.`);
    }
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
      throw new Error(`The imported image URL in "${path}" must use HTTP or HTTPS.`);
    }
    if ([...parsedUrl.searchParams.keys()].some((key) => sensitiveQueryParam.test(key))) {
      throw new Error(`The imported image URL in "${path}" contains a credential-like query parameter.`);
    }

    return new Promise<void>((resolve, reject) => {
      const image = new Image();
      let settled = false;
      const timeout = window.setTimeout(() => finish(false), 12000);
      const finish = (available: boolean) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeout);
        if (available) resolve();
        else reject(new Error(`The imported image in "${path}" could not be loaded.`));
      };
      image.onload = () => finish(image.naturalWidth > 0 && image.naturalHeight > 0);
      image.onerror = () => finish(false);
      image.src = url;
      if (image.complete) finish(image.naturalWidth > 0 && image.naturalHeight > 0);
    });
  }));
}

export function AdminSettings() {
  const { settings: contextSettings, refresh } = useSiteSettings();

  const [form, setForm] = useState<SiteSettings>(contextSettings);
  const [tab, setTab] = useState<Tab>('branding');
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [hasRollbackBackup, setHasRollbackBackup] = useState(false);
  const [activeImageUploads, setActiveImageUploads] = useState(0);
  const [status, setStatus] = useState<'idle' | 'success' | 'error'>(
    'idle'
  );
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [pasteErrors, setPasteErrors] = useState<Partial<Record<SocialUrlField, string>>>({});
  const [socialUrlErrors, setSocialUrlErrors] = useState<Partial<Record<SocialUrlField, string>>>({});

  useEffect(() => {
    setForm(contextSettings);
  }, [contextSettings]);

  useEffect(() => {
    try {
      setHasRollbackBackup(Boolean(window.localStorage.getItem(ROLLBACK_BACKUP_KEY)));
    } catch {
      setHasRollbackBackup(false);
    }
  }, []);

  const update = <
    K extends keyof SiteSettings
  >(
    section: K,
    key: keyof SiteSettings[K] & string,
    value: unknown
  ) => {
    setForm((prev) => ({
      ...prev,
      [section]: {
        ...(prev[section] as object),
        [key]: value,
      },
    }));
  };

  const pasteSocialUrl = async (platform: SocialUrlField) => {
    setPasteErrors((current) => ({ ...current, [platform]: undefined }));
    try {
      if (!navigator.clipboard?.readText) throw new Error('Clipboard access is unavailable.');
      const pastedValue = (await navigator.clipboard.readText()).trim();
      if (!pastedValue) throw new Error('The clipboard is empty.');

      update('social', platform, pastedValue);
      setSocialUrlErrors((current) => ({
        ...current,
        [platform]: getSocialUrlError(platform, pastedValue) ?? undefined,
      }));
    } catch {
      setPasteErrors((current) => ({
        ...current,
        [platform]: 'Clipboard unavailable. Paste in the field with Ctrl+V or long-press.',
      }));
    }
  };

  const updateAbout = <
    K extends keyof SiteSettings['about']
  >(
    key: K,
    value: SiteSettings['about'][K]
  ) => {
    setForm((prev) => ({
      ...prev,
      about: {
        ...prev.about,
        [key]: value,
      },
    }));
  };

  const updateCraftsmanship = (
    key: keyof SiteSettings['about']['craftsmanship'],
    value: string
  ) => {
    setForm((prev) => ({
      ...prev,
      about: {
        ...prev.about,
        craftsmanship: {
          ...prev.about.craftsmanship,
          [key]: value,
        },
      },
    }));
  };

  const updateStoryParagraph = (
    index: number,
    value: string
  ) => {
    setForm((prev) => {
      const paragraphs = [...prev.about.storyParagraphs];

      paragraphs[index] = value;

      return {
        ...prev,
        about: {
          ...prev.about,
          storyParagraphs: paragraphs,
        },
      };
    });
  };

  const handleSave = async () => {
    if (tab === 'social') {
      const instagramError = getSocialUrlError('instagram', form.social.instagram);
      const facebookError = getSocialUrlError('facebook', form.social.facebook);
      setSocialUrlErrors({
        instagram: instagramError ?? undefined,
        facebook: facebookError ?? undefined,
      });
      if (instagramError || facebookError) {
        setStatus('error');
        setErrorMsg(instagramError || facebookError || 'Enter valid social media URLs.');
        return;
      }
    }
    if (activeImageUploads > 0) {
      setStatus('error');
      setErrorMsg('Wait for the image upload or URL check to finish before saving.');
      return;
    }
    setSaving(true);
    setStatus('idle');
    setStatusMessage('');
    setErrorMsg('');

    const settingsToSave: SiteSettings = tab === 'theme'
      ? {
          ...form,
          themeManagement: {
            ...form.themeManagement,
            light: {
              ...form.themeManagement.light,
              background: form.theme.background,
              secondaryBackground: form.theme.secondary,
              text: form.theme.primary,
              heading: form.theme.primary,
              buttonBackground: form.theme.primary,
              buttonText: form.theme.foreground,
              border: form.theme.border,
              accent: form.theme.accent,
              navigationBackground: form.theme.background,
              footerBackground: form.theme.primary,
            },
            dark: {
              ...form.themeManagement.dark,
              background: form.theme.backgroundDark,
            },
          },
        }
      : form;
    const { error } = await saveSettings(settingsToSave);

    if (error) {
      setStatus('error');
      setErrorMsg(error);
      setSaving(false);
      return;
    }

    const refreshed = await refresh();
    if (!refreshed) {
      setStatus('error');
      setErrorMsg('Settings were saved, but the latest version could not be reloaded.');
      setSaving(false);
      return;
    }

    setStatus('success');
    setStatusMessage('Settings saved.');
    setSaving(false);

    setTimeout(() => {
      setStatus('idle');
    }, 3000);
  };

  const exportBackup = () => {
    const backup = {
      exportedAt: new Date().toISOString(),
      settings: keepSupportedSettings(contextSettings, DEFAULT_SETTINGS),
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `house-of-yahara-settings-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const persistSettingsAndRefresh = async (
    nextSettings: SiteSettings,
    previousSettings: SiteSettings
  ) => {
    const { error } = await saveSettings(nextSettings);
    if (error) throw new Error(error);

    if (await refresh()) {
      setForm(nextSettings);
      return;
    }

    const rollback = await saveSettings(previousSettings);
    if (rollback.error) {
      throw new Error(
        `Settings were saved but could not be reloaded, and rollback failed: ${rollback.error}`
      );
    }
    await refresh();
    setForm(previousSettings);
    throw new Error('Settings could not be reloaded. The previous settings were restored.');
  };

  const saveUploadedHeroImage = async (url: string) => {
    const currentSettings = keepSupportedSettings(contextSettings, DEFAULT_SETTINGS) as SiteSettings;
    const nextSettings = {
      ...currentSettings,
      hero: { ...currentSettings.hero, image: url },
    };
    await persistSettingsAndRefresh(nextSettings, currentSettings);
  };

  const importBackup = async (file: File) => {
    setImporting(true);
    setStatus('idle');
    setStatusMessage('');
    setErrorMsg('');
    try {
      if (file.size > MAX_SETTINGS_BACKUP_SIZE) {
        throw new Error('Settings backup files must be 1 MB or smaller.');
      }
      if (!file.name.toLowerCase().endsWith('.json') && file.type !== 'application/json') {
        throw new Error('Choose a JSON settings backup file.');
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(await file.text());
      } catch {
        throw new Error('This file is not valid JSON.');
      }
      if (!isRecord(parsed)) {
        throw new Error('This file does not contain a valid Yahara settings backup.');
      }
      for (const key of Object.keys(parsed)) {
        if (!['exportedAt', 'settings'].includes(key)) {
          throw new Error(`Unsupported backup field "${key}". Credentials and unknown fields are not imported.`);
        }
      }
      if ('exportedAt' in parsed && typeof parsed.exportedAt !== 'string') {
        throw new Error('The backup export date is invalid.');
      }
      if (!isRecord(parsed.settings) || Object.keys(parsed.settings).length === 0) {
        throw new Error('This file does not contain a valid Yahara settings backup.');
      }
      validateImportedValue(parsed.settings, DEFAULT_SETTINGS, 'settings');
      await verifyImportedImageUrls(parsed.settings);

      const currentSettings = keepSupportedSettings(contextSettings, DEFAULT_SETTINGS) as SiteSettings;
      const nextSettings = deepMerge(currentSettings, parsed.settings as Partial<SiteSettings>);
      if (!window.confirm('Apply this backup to the website now? Your current settings will be saved as a rollback backup in this browser.')) {
        return;
      }

      window.localStorage.setItem(ROLLBACK_BACKUP_KEY, JSON.stringify({
        exportedAt: new Date().toISOString(),
        settings: currentSettings,
      }));
      setHasRollbackBackup(true);
      await persistSettingsAndRefresh(nextSettings, currentSettings);
      setStatus('success');
      setStatusMessage('Settings imported and applied to the website.');
    } catch (error) {
      setStatus('error');
      setErrorMsg(error instanceof Error ? error.message : 'Failed to read the backup file.');
    } finally {
      setImporting(false);
    }
  };

  const restorePreviousSettings = async () => {
    setImporting(true);
    setStatus('idle');
    setStatusMessage('');
    setErrorMsg('');
    try {
      const rawBackup = window.localStorage.getItem(ROLLBACK_BACKUP_KEY);
      if (!rawBackup) throw new Error('No previous settings backup is available in this browser.');

      let backup: unknown;
      try {
        backup = JSON.parse(rawBackup);
      } catch {
        throw new Error('The saved rollback backup is invalid.');
      }
      if (!isRecord(backup) || !isRecord(backup.settings)) {
        throw new Error('The saved rollback backup is invalid.');
      }
      validateImportedValue(backup.settings, DEFAULT_SETTINGS, 'settings');
      await verifyImportedImageUrls(backup.settings);

      const currentSettings = keepSupportedSettings(contextSettings, DEFAULT_SETTINGS) as SiteSettings;
      const restoredSettings = deepMerge(currentSettings, backup.settings as Partial<SiteSettings>);
      if (!window.confirm('Restore the previous website settings? The current settings will become the new rollback backup.')) {
        return;
      }

      window.localStorage.setItem(ROLLBACK_BACKUP_KEY, JSON.stringify({
        exportedAt: new Date().toISOString(),
        settings: currentSettings,
      }));
      await persistSettingsAndRefresh(restoredSettings, currentSettings);
      setStatus('success');
      setStatusMessage('Previous settings restored and applied to the website.');
    } catch (error) {
      setStatus('error');
      setErrorMsg(error instanceof Error ? error.message : 'Could not restore the previous settings.');
    } finally {
      setImporting(false);
    }
  };

  const inputClass =
    'w-full border border-gray-300 px-3 py-2 text-sm outline-none focus:border-gray-900 transition-colors';

  const textareaClass =
    `${inputClass} resize-y`;

  const labelClass =
    'block text-xs text-gray-500 uppercase tracking-wider mb-1';

  return (
    <div>
      <div className="flex items-center justify-between mb-8 gap-4">
        <h1 className="text-2xl font-serif text-gray-900">
          Settings
        </h1>

        <div className="flex items-center gap-3 shrink-0">
          {status === 'success' && (
            <span className="text-green-600 text-sm flex items-center gap-1">
              <Check size={16} />
              {statusMessage || 'Saved'}
            </span>
          )}

          {status === 'error' && (
            <span className="text-red-600 text-sm flex items-center gap-1 max-w-md">
              <AlertCircle size={16} />
              {errorMsg || 'Failed to save'}
            </span>
          )}

          <button
            onClick={handleSave}
            disabled={saving || importing || activeImageUploads > 0}
            className="flex items-center gap-2 bg-gray-900 text-white px-4 py-2 text-sm hover:bg-gray-700 disabled:opacity-50"
          >
            <Save size={16} />
            {saving ? 'Saving...' : importing ? 'Importing...' : activeImageUploads > 0 ? 'Wait for image check...' : 'Save Changes'}
          </button>
        </div>
      </div>

      <div className="flex gap-2 mb-6 flex-wrap">
        {TABS.map((item) => (
          <button
            key={item.key}
            onClick={() => setTab(item.key)}
            className={`px-3 py-1.5 text-sm ${tab === item.key
                ? 'bg-gray-900 text-white'
                : 'bg-white border border-gray-200 text-gray-600 hover:border-gray-400'
              }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="bg-white border border-gray-200 p-6 max-w-3xl space-y-4">
        {/* BRANDING */}
        {tab === 'branding' && (
          <>
            <div>
              <label className={labelClass}>Brand Name</label>
              <input
                type="text"
                value={form.brand.name}
                onChange={(e) =>
                  update('brand', 'name', e.target.value)
                }
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>Tagline</label>
              <input
                type="text"
                value={form.brand.tagline}
                onChange={(e) =>
                  update('brand', 'tagline', e.target.value)
                }
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>Logo Text</label>
              <input
                type="text"
                value={form.brand.logoText}
                onChange={(e) =>
                  update('brand', 'logoText', e.target.value)
                }
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>Favicon URL</label>
              <input
                type="text"
                value={form.brand.favicon}
                onChange={(e) =>
                  update('brand', 'favicon', e.target.value)
                }
                className={inputClass}
              />
            </div>
          </>
        )}

        {/* HERO */}
        {tab === 'hero' && (
          <>
            <div>
              <label className={labelClass}>
                Hero Image URL
              </label>
              <ImageUploader
                value={form.hero.image}
                onChange={(url) => update('hero', 'image', url)}
                onUploadComplete={saveUploadedHeroImage}
                category="homepage-hero"
                compact
                onUploadingChange={(uploading) => setActiveImageUploads((count) => Math.max(0, count + (uploading ? 1 : -1)))}
              />
            </div>

            <div>
              <label className={labelClass}>
                Hero Video URL (optional)
              </label>

              <input
                type="text"
                value={form.hero.video}
                onChange={(e) =>
                  update('hero', 'video', e.target.value)
                }
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>
                Heading (use line breaks)
              </label>

              <textarea
                rows={3}
                value={form.hero.heading}
                onChange={(e) =>
                  update('hero', 'heading', e.target.value)
                }
                className={textareaClass}
              />
            </div>

            <div>
              <label className={labelClass}>
                Description
              </label>

              <textarea
                rows={3}
                value={form.hero.description}
                onChange={(e) =>
                  update('hero', 'description', e.target.value)
                }
                className={textareaClass}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>
                  CTA Text
                </label>

                <input
                  type="text"
                  value={form.hero.ctaText}
                  onChange={(e) =>
                    update('hero', 'ctaText', e.target.value)
                  }
                  className={inputClass}
                />
              </div>

              <div>
                <label className={labelClass}>
                  CTA Link
                </label>

                <input
                  type="text"
                  value={form.hero.ctaLink}
                  onChange={(e) =>
                    update('hero', 'ctaLink', e.target.value)
                  }
                  className={inputClass}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>
                  Secondary CTA Text
                </label>

                <input
                  type="text"
                  value={form.hero.secondaryCtaText}
                  onChange={(e) =>
                    update(
                      'hero',
                      'secondaryCtaText',
                      e.target.value
                    )
                  }
                  className={inputClass}
                />
              </div>

              <div>
                <label className={labelClass}>
                  Secondary CTA Link
                </label>

                <input
                  type="text"
                  value={form.hero.secondaryCtaLink}
                  onChange={(e) =>
                    update(
                      'hero',
                      'secondaryCtaLink',
                      e.target.value
                    )
                  }
                  className={inputClass}
                />
              </div>
            </div>
          </>
        )}

        {/* HOMEPAGE */}
        {tab === 'homepage' && (
          <>
            <div>
              <label className={labelClass}>
                Editorial Title
              </label>

              <input
                type="text"
                value={form.homepage.editorialTitle}
                onChange={(e) =>
                  update(
                    'homepage',
                    'editorialTitle',
                    e.target.value
                  )
                }
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>
                Editorial Text
              </label>

              <textarea
                rows={3}
                value={form.homepage.editorialText}
                onChange={(e) =>
                  update(
                    'homepage',
                    'editorialText',
                    e.target.value
                  )
                }
                className={textareaClass}
              />
            </div>

            <div>
              <label className={labelClass}>
                Featured Collection Title
              </label>

              <input
                type="text"
                value={form.homepage.featuredCollectionTitle}
                onChange={(e) =>
                  update(
                    'homepage',
                    'featuredCollectionTitle',
                    e.target.value
                  )
                }
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>
                Featured Products Title
              </label>

              <input
                type="text"
                value={form.homepage.featuredProductsTitle}
                onChange={(e) =>
                  update(
                    'homepage',
                    'featuredProductsTitle',
                    e.target.value
                  )
                }
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>
                Featured Products Subtitle
              </label>

              <input
                type="text"
                value={form.homepage.featuredProductsSubtitle}
                onChange={(e) =>
                  update(
                    'homepage',
                    'featuredProductsSubtitle',
                    e.target.value
                  )
                }
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>
                Category Title
              </label>

              <input
                type="text"
                value={form.homepage.categoryTitle}
                onChange={(e) =>
                  update(
                    'homepage',
                    'categoryTitle',
                    e.target.value
                  )
                }
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>
                Category Subtitle
              </label>

              <input
                type="text"
                value={form.homepage.categorySubtitle}
                onChange={(e) =>
                  update(
                    'homepage',
                    'categorySubtitle',
                    e.target.value
                  )
                }
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>
                Philosophy Title
              </label>

              <input
                type="text"
                value={form.homepage.philosophyTitle}
                onChange={(e) =>
                  update(
                    'homepage',
                    'philosophyTitle',
                    e.target.value
                  )
                }
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>
                Philosophy Text
              </label>

              <textarea
                rows={4}
                value={form.homepage.philosophyText}
                onChange={(e) =>
                  update(
                    'homepage',
                    'philosophyText',
                    e.target.value
                  )
                }
                className={textareaClass}
              />
            </div>

            <div>
              <label className={labelClass}>
                Philosophy Image URL
              </label>
              <ImageUploader
                value={form.homepage.philosophyImage}
                onChange={(url) => update('homepage', 'philosophyImage', url)}
                category="about-images"
                compact
                onUploadingChange={(uploading) => setActiveImageUploads((count) => Math.max(0, count + (uploading ? 1 : -1)))}
              />
            </div>

            <div>
              <label className={labelClass}>
                Cinematic Image URL
              </label>

              <ImageUploader
                value={form.homepage.cinematicImage}
                onChange={(url) => update('homepage', 'cinematicImage', url)}
                category="gallery-images"
                compact
                onUploadingChange={(uploading) => setActiveImageUploads((count) => Math.max(0, count + (uploading ? 1 : -1)))}
              />
            </div>

            <div>
              <ImageUploader
                value={form.homepage.promotionalBannerImage}
                onChange={(url) => update('homepage', 'promotionalBannerImage', url)}
                label="Promotional banner image"
                category="promotional-banners"
                compact
                onUploadingChange={(uploading) => setActiveImageUploads((count) => Math.max(0, count + (uploading ? 1 : -1)))}
              />
            </div>

            <div>
              <label className={labelClass}>Promotional banner title</label>
              <input
                type="text"
                value={form.homepage.promotionalBannerTitle}
                onChange={(event) => update('homepage', 'promotionalBannerTitle', event.target.value)}
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>Promotional banner link</label>
              <input
                type="text"
                value={form.homepage.promotionalBannerLink}
                onChange={(event) => update('homepage', 'promotionalBannerLink', event.target.value)}
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>
                Newsletter Title
              </label>

              <input
                type="text"
                value={form.homepage.newsletterTitle}
                onChange={(e) =>
                  update(
                    'homepage',
                    'newsletterTitle',
                    e.target.value
                  )
                }
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>
                Newsletter Text
              </label>

              <textarea
                rows={2}
                value={form.homepage.newsletterText}
                onChange={(e) =>
                  update(
                    'homepage',
                    'newsletterText',
                    e.target.value
                  )
                }
                className={textareaClass}
              />
            </div>
          </>
        )}

        {/* ABOUT */}
        {tab === 'about' && (
          <>
            <div>
              <h2 className="text-lg font-serif text-gray-900 mb-1">
                About Page
              </h2>

              <p className="text-sm text-gray-500">
                Everything saved here appears on the public About page.
              </p>
            </div>

            {/* About Hero */}
            <div className="pt-4 border-t border-gray-100">
              <h3 className="text-sm font-medium text-gray-900 mb-4">
                Hero
              </h3>

              <div className="space-y-4">
                <div>
                  <label className={labelClass}>
                    Hero Image URL
                  </label>
                  <ImageUploader
                    value={form.about.heroImage}
                    onChange={(url) => updateAbout('heroImage', url)}
                    category="about-images"
                    compact
                    onUploadingChange={(uploading) => setActiveImageUploads((count) => Math.max(0, count + (uploading ? 1 : -1)))}
                  />
                </div>

                <div>
                  <label className={labelClass}>
                    Hero Small Label
                  </label>

                  <input
                    type="text"
                    value={form.about.heroLabel}
                    onChange={(e) =>
                      updateAbout('heroLabel', e.target.value)
                    }
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className={labelClass}>
                    Hero Main Heading
                  </label>

                  <input
                    type="text"
                    value={form.about.heroTitle}
                    onChange={(e) =>
                      updateAbout('heroTitle', e.target.value)
                    }
                    className={inputClass}
                  />
                </div>
              </div>
            </div>

            {/* Story */}
            <div className="pt-4 border-t border-gray-100">
              <h3 className="text-sm font-medium text-gray-900 mb-4">
                Our Story
              </h3>

              <div className="space-y-4">
                <div>
                  <label className={labelClass}>
                    Established Text
                  </label>

                  <input
                    type="text"
                    value={form.about.established}
                    onChange={(e) =>
                      updateAbout(
                        'established',
                        e.target.value
                      )
                    }
                    className={inputClass}
                  />
                </div>

                {form.about.storyParagraphs.map(
                  (paragraph, index) => (
                    <div key={index}>
                      <label className={labelClass}>
                        Story Paragraph {index + 1}
                      </label>

                      <textarea
                        rows={4}
                        value={paragraph}
                        onChange={(e) =>
                          updateStoryParagraph(
                            index,
                            e.target.value
                          )
                        }
                        className={textareaClass}
                      />
                    </div>
                  )
                )}
              </div>
            </div>

            {/* Philosophy */}
            <div className="pt-4 border-t border-gray-100">
              <h3 className="text-sm font-medium text-gray-900 mb-4">
                Philosophy
              </h3>

              <div className="space-y-4">
                <div>
                  <label className={labelClass}>
                    Philosophy Label
                  </label>

                  <input
                    type="text"
                    value={form.about.philosophyLabel}
                    onChange={(e) =>
                      updateAbout(
                        'philosophyLabel',
                        e.target.value
                      )
                    }
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className={labelClass}>
                    Philosophy Text
                  </label>

                  <textarea
                    rows={5}
                    value={form.about.philosophyText}
                    onChange={(e) =>
                      updateAbout(
                        'philosophyText',
                        e.target.value
                      )
                    }
                    className={textareaClass}
                  />
                </div>

                <div>
                  <label className={labelClass}>
                    Philosophy Image URL
                  </label>
                  <ImageUploader
                    value={form.about.philosophyImage}
                    onChange={(url) => updateAbout('philosophyImage', url)}
                    category="about-images"
                    compact
                    onUploadingChange={(uploading) => setActiveImageUploads((count) => Math.max(0, count + (uploading ? 1 : -1)))}
                  />
                </div>
              </div>
            </div>

            {/* Craftsmanship */}
            <div className="pt-4 border-t border-gray-100">
              <h3 className="text-sm font-medium text-gray-900 mb-4">
                Craftsmanship
              </h3>

              <div className="space-y-4">
                <div>
                  <label className={labelClass}>
                    Material
                  </label>

                  <textarea
                    rows={3}
                    value={form.about.craftsmanship.material}
                    onChange={(e) =>
                      updateCraftsmanship(
                        'material',
                        e.target.value
                      )
                    }
                    className={textareaClass}
                  />
                </div>

                <div>
                  <label className={labelClass}>
                    Craft
                  </label>

                  <textarea
                    rows={3}
                    value={form.about.craftsmanship.craft}
                    onChange={(e) =>
                      updateCraftsmanship(
                        'craft',
                        e.target.value
                      )
                    }
                    className={textareaClass}
                  />
                </div>

                <div>
                  <label className={labelClass}>
                    Longevity
                  </label>

                  <textarea
                    rows={3}
                    value={form.about.craftsmanship.longevity}
                    onChange={(e) =>
                      updateCraftsmanship(
                        'longevity',
                        e.target.value
                      )
                    }
                    className={textareaClass}
                  />
                </div>
              </div>
            </div>

            {/* Closing */}
            <div className="pt-4 border-t border-gray-100">
              <h3 className="text-sm font-medium text-gray-900 mb-4">
                Closing Section
              </h3>

              <div className="space-y-4">
                <div>
                  <label className={labelClass}>
                    Closing Heading
                  </label>

                  <input
                    type="text"
                    value={form.about.closingTitle}
                    onChange={(e) =>
                      updateAbout(
                        'closingTitle',
                        e.target.value
                      )
                    }
                    className={inputClass}
                  />
                </div>

                <div>
                  <label className={labelClass}>
                    Closing Description
                  </label>

                  <textarea
                    rows={3}
                    value={form.about.closingText}
                    onChange={(e) =>
                      updateAbout(
                        'closingText',
                        e.target.value
                      )
                    }
                    className={textareaClass}
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className={labelClass}>
                      Button Text
                    </label>

                    <input
                      type="text"
                      value={form.about.closingButtonText}
                      onChange={(e) =>
                        updateAbout(
                          'closingButtonText',
                          e.target.value
                        )
                      }
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className={labelClass}>
                      Button Link
                    </label>

                    <input
                      type="text"
                      value={form.about.closingButtonLink}
                      onChange={(e) =>
                        updateAbout(
                          'closingButtonLink',
                          e.target.value
                        )
                      }
                      className={inputClass}
                    />
                  </div>
                </div>
              </div>
            </div>
          </>
        )}

        {/* THEME */}
        {tab === 'theme' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[
              { key: 'primary' as const, label: 'Primary' },
              { key: 'secondary' as const, label: 'Secondary' },
              { key: 'accent' as const, label: 'Accent' },
              { key: 'background' as const, label: 'Background' },
              { key: 'backgroundDark' as const, label: 'Background Dark' },
              { key: 'foreground' as const, label: 'Foreground' },
              { key: 'muted' as const, label: 'Muted' },
              { key: 'border' as const, label: 'Border' },
            ].map(({ key, label }) => (
              <div key={key}>
                <label className={labelClass}>
                  {label}
                </label>

                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={
                      (form.theme as Record<string, string>)[
                      key
                      ]
                    }
                    onChange={(e) =>
                      update(
                        'theme',
                        key,
                        e.target.value
                      )
                    }
                    className="w-10 h-10 border border-gray-300 cursor-pointer"
                  />

                  <input
                    type="text"
                    value={
                      (form.theme as Record<string, string>)[
                      key
                      ]
                    }
                    onChange={(e) =>
                      update(
                        'theme',
                        key,
                        e.target.value
                      )
                    }
                    className={inputClass}
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        {/* CONTACT */}
        {tab === 'contact' && (
          <>
            <ImageUploader
              label="Contact Page Hero Image"
              value={form.contact.heroImage}
              onChange={(url) => update('contact', 'heroImage', url)}
              category="other-website"
              compact
              onUploadingChange={(uploading) => setActiveImageUploads((count) => Math.max(0, count + (uploading ? 1 : -1)))}
            />

            <div>
              <label className={labelClass}>Email</label>

              <input
                type="text"
                value={form.contact.email}
                onChange={(e) =>
                  update(
                    'contact',
                    'email',
                    e.target.value
                  )
                }
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>Phone</label>

              <input
                type="text"
                value={form.contact.phone}
                onChange={(e) =>
                  update(
                    'contact',
                    'phone',
                    e.target.value
                  )
                }
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>Address</label>

              <textarea
                rows={2}
                value={form.contact.address}
                onChange={(e) =>
                  update(
                    'contact',
                    'address',
                    e.target.value
                  )
                }
                className={textareaClass}
              />
            </div>

            <div>
              <label className={labelClass}>
                Business Hours
              </label>

              <input
                type="text"
                value={form.contact.hours}
                onChange={(e) =>
                  update(
                    'contact',
                    'hours',
                    e.target.value
                  )
                }
                className={inputClass}
              />
            </div>
          </>
        )}

        {/* SOCIAL */}
        {tab === 'social' && (
          <>
            <div>
              <label className={labelClass}>
                Instagram
              </label>

              <div className="flex gap-2">
                <input
                  type="url"
                  inputMode="url"
                  value={form.social.instagram}
                  onChange={(e) => {
                    update('social', 'instagram', e.target.value);
                    setSocialUrlErrors((current) => ({ ...current, instagram: undefined }));
                    setPasteErrors((current) => ({ ...current, instagram: undefined }));
                  }}
                  onBlur={() => setSocialUrlErrors((current) => ({
                    ...current,
                    instagram: getSocialUrlError('instagram', form.social.instagram) ?? undefined,
                  }))}
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={() => void pasteSocialUrl('instagram')}
                  className="shrink-0 border border-gray-300 px-3 text-xs hover:border-gray-900"
                >
                  Paste
                </button>
              </div>
              {(socialUrlErrors.instagram || pasteErrors.instagram) && (
                <p className="mt-1 text-xs text-red-600" role="alert">
                  {socialUrlErrors.instagram || pasteErrors.instagram}
                </p>
              )}
            </div>
            <div>
              <label className={labelClass}>
                Facebook
              </label>

              <div className="flex gap-2">
                <input
                  type="url"
                  inputMode="url"
                  value={form.social.facebook}
                  onChange={(e) => {
                    update('social', 'facebook', e.target.value);
                    setSocialUrlErrors((current) => ({ ...current, facebook: undefined }));
                    setPasteErrors((current) => ({ ...current, facebook: undefined }));
                  }}
                  onBlur={() => setSocialUrlErrors((current) => ({
                    ...current,
                    facebook: getSocialUrlError('facebook', form.social.facebook) ?? undefined,
                  }))}
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={() => void pasteSocialUrl('facebook')}
                  className="shrink-0 border border-gray-300 px-3 text-xs hover:border-gray-900"
                >
                  Paste
                </button>
              </div>
              {(socialUrlErrors.facebook || pasteErrors.facebook) && (
                <p className="mt-1 text-xs text-red-600" role="alert">
                  {socialUrlErrors.facebook || pasteErrors.facebook}
                </p>
              )}
            </div>

            <div>
              <label className={labelClass}>
                Pinterest
              </label>

              <input
                type="text"
                value={form.social.pinterest}
                onChange={(e) =>
                  update(
                    'social',
                    'pinterest',
                    e.target.value
                  )
                }
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>
                YouTube
              </label>

              <input
                type="text"
                value={form.social.youtube}
                onChange={(e) =>
                  update(
                    'social',
                    'youtube',
                    e.target.value
                  )
                }
                className={inputClass}
              />
            </div>
          </>
        )}

        {/* FOOTER */}
        {tab === 'footer' && (
          <>
            <div>
              <label className={labelClass}>
                Footer Text
              </label>

              <textarea
                rows={3}
                value={form.footer.text}
                onChange={(e) =>
                  update(
                    'footer',
                    'text',
                    e.target.value
                  )
                }
                className={textareaClass}
              />
            </div>

            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={form.footer.newsletterEnabled}
                onChange={(e) =>
                  update(
                    'footer',
                    'newsletterEnabled',
                    e.target.checked
                  )
                }
              />

              Show newsletter in footer
            </label>
          </>
        )}

        {/* SEO */}
        {tab === 'seo' && (
          <>
            <div>
              <label className={labelClass}>
                Site Title
              </label>

              <input
                type="text"
                value={form.seo.siteTitle}
                onChange={(e) =>
                  update(
                    'seo',
                    'siteTitle',
                    e.target.value
                  )
                }
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>
                Description
              </label>

              <textarea
                rows={3}
                value={form.seo.description}
                onChange={(e) =>
                  update(
                    'seo',
                    'description',
                    e.target.value
                  )
                }
                className={textareaClass}
              />
            </div>

            <div>
              <label className={labelClass}>
                Social Sharing Image URL
              </label>
              <ImageUploader
                value={form.seo.socialImage}
                onChange={(url) => update('seo', 'socialImage', url)}
                category="other-website"
                compact
                onUploadingChange={(uploading) => setActiveImageUploads((count) => Math.max(0, count + (uploading ? 1 : -1)))}
              />
            </div>
          </>
        )}

        {/* BACKUP */}
        {tab === 'backup' && (
          <div className="max-w-xl space-y-4">
            <p className="text-sm text-gray-600">
              Export saved settings or import a JSON backup to apply it immediately. Before applying, the current settings are kept as a rollback backup in this browser. Passwords and API secrets are not included.
            </p>
            <button
              type="button"
              onClick={exportBackup}
              disabled={importing}
              className="inline-flex items-center gap-2 border border-gray-300 px-4 py-3 text-sm hover:border-gray-900"
            >
              <Download size={16} />
              Export saved settings backup
            </button>
            <label className={`flex items-center gap-2 border border-gray-300 px-4 py-3 text-sm ${importing ? 'cursor-wait opacity-60' : 'cursor-pointer hover:border-gray-900'}`}>
              <Upload size={16} />
              {importing ? 'Validating and importing…' : 'Import settings backup'}
              <input
                type="file"
                accept="application/json,.json"
                className="hidden"
                disabled={importing}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void importBackup(file);
                  event.target.value = '';
                }}
              />
            </label>
            {hasRollbackBackup && (
              <button
                type="button"
                onClick={() => void restorePreviousSettings()}
                disabled={importing}
                className="flex items-center gap-2 border border-gray-300 px-4 py-3 text-sm hover:border-gray-900 disabled:opacity-50"
              >
                <Upload size={16} />
                Restore previous settings
              </button>
            )}
            {status === 'success' && tab === 'backup' && (
              <p role="status" className="text-sm text-green-700">{statusMessage}</p>
            )}
            {status === 'error' && tab === 'backup' && (
              <p role="alert" className="text-sm text-red-700">{errorMsg}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}