import {
  createContext,
  useContext,
  useEffect,
  useState,
  useRef,
  useCallback,
  type ReactNode,
} from 'react';
import { supabase } from '@/lib/supabase';
import type { SiteSettings } from '@/types';
import { DEFAULT_THEME_MANAGEMENT } from '@/lib/themeConfig';

export const DEFAULT_SETTINGS: SiteSettings = {
  brand: {
    name: 'HOUSE OF YAHARA',
    tagline: 'Curated Spaces. Timeless Living.',
    logoText: 'HOUSE OF YAHARA',
    favicon: '',
  },

  hero: {
    image:
      'https://images.pexels.com/photos/12441654/pexels-photo-12441654.jpeg?auto=compress&cs=tinysrgb&w=1920',
    video: '',
    heading: 'CURATED SPACES.\nTIMELESS LIVING.',
    description:
      'Objects chosen with intention. Spaces created with feeling.',
    ctaText: 'EXPLORE COLLECTION',
    ctaLink: '/collections',
    secondaryCtaText: 'SHOP ALL',
    secondaryCtaLink: '/shop',
  },

  homepage: {
    editorialTitle: 'THE ART OF LIVING',
    editorialText:
      'Objects chosen with intention.\nSpaces created with feeling.',
    featuredCollectionTitle: 'FEATURED COLLECTION',
    featuredCollectionId: '',
    featuredProductsTitle: 'SELECTED PIECES',
    featuredProductsSubtitle:
      'A curated edit of our most cherished objects.',
    categoryTitle: 'EXPLORE BY CATEGORY',
    categorySubtitle: 'Find the perfect piece for every room.',
    philosophyTitle: 'WHY YAHARA',
    philosophyText:
      'We believe that a home is not assembled — it is composed.',
    philosophyImage: '',
    cinematicImage: '',
    promotionalBannerImage: '',
    promotionalBannerTitle: '',
    promotionalBannerLink: '/shop',
    newsletterTitle: 'STAY INSPIRED',
    newsletterText: 'Join the House of Yahara journal.',
  },

  about: {
    heroImage:
      'https://images.pexels.com/photos/6283973/pexels-photo-6283973.jpeg?auto=compress&cs=tinysrgb&w=1920',
    heroLabel: 'OUR STORY',
    heroTitle: 'The House of Yahara',
    established: 'EST. 2024',

    storyParagraphs: [
      'House of Yahara was born from a simple belief: that the objects we live with each day should be chosen with the same intention as the art we hang on our walls.',
      'We work directly with artisans across India — woodworkers in Rajasthan, ceramicists in Pondicherry, weavers in Kashmir — to create pieces that honor traditional craft while serving contemporary life.',
      'Every object in our collection is made to last. Not just in terms of durability, but in relevance. We design for timelessness, not trends.',
    ],

    philosophyLabel: 'OUR PHILOSOPHY',
    philosophyText:
      'We believe a home is not assembled — it is composed. Each object should earn its place through craftsmanship, material integrity, and the quiet pleasure it brings to daily life.',
    philosophyImage:
      'https://images.pexels.com/photos/37372056/pexels-photo-37372056.jpeg?auto=compress&cs=tinysrgb&w=1920',

    craftsmanship: {
      material:
        'We source natural, sustainable materials — solid wood, natural stone, pure linen, and lead-free ceramics.',
      craft:
        'Each piece is made by hand, often by a single artisan from start to finish, preserving the human touch.',
      longevity:
        'We design for decades of use. Our furniture is repairable, our ceramics are durable, our textiles soften with age.',
    },

    closingTitle: 'Begin your collection',
    closingText:
      'Explore our curated edit of furniture, ceramics, and objects.',
    closingButtonText: 'EXPLORE THE COLLECTION',
    closingButtonLink: '/shop',
  },

  theme: {
    primary: '#111111',
    secondary: '#202020',
    accent: '#D8CBB8',
    background: '#FAFAF8',
    backgroundDark: '#111111',
    foreground: '#F5F1E8',
    muted: '#77736C',
    border: '#A99B89',
  },
  themeManagement: DEFAULT_THEME_MANAGEMENT,

  contact: {
    email: 'hello@houseofyahara.com',
    phone: '+91 98765 43210',
    address: 'No. 42, Lavelle Road, Bengaluru, Karnataka 560001',
    hours: 'Monday – Saturday · 10:00 – 19:00',
    heroImage: '',
  },

  social: {
    instagram: 'https://instagram.com/houseofyahara',
    facebook: 'https://facebook.com/houseofyahara',
    pinterest: 'https://pinterest.com/houseofyahara',
    youtube: '',
  },

  footer: {
    text:
      'House of Yahara is a curated collection of furniture, ceramics, and objects for the modern home.',
    newsletterEnabled: true,
  },

  seo: {
    siteTitle: 'House of Yahara — Curated Spaces, Timeless Living',
    description:
      'A curated collection of furniture, ceramics, and lighting for the modern home.',
    socialImage: '',
  },
};

type SiteSettingsContextValue = {
  settings: SiteSettings;
  loading: boolean;
  initialized: boolean;
  error: string | null;
  heroImageAvailable: boolean;
  heroImageLoading: boolean;
  refresh: () => Promise<boolean>;
};

const SiteSettingsContext =
  createContext<SiteSettingsContextValue | undefined>(undefined);

function preloadHeroImage(url: string, onLoad: (available: boolean) => void) {
  const image = new Image();
  let settled = false;
  let timedOut = false;
  const timeout = window.setTimeout(() => {
    timedOut = true;
    settled = true;
    onLoad(false);
  }, 8000);
  const finish = (available: boolean) => {
    if (settled) {
      if (timedOut && available) onLoad(true);
      return;
    }
    settled = true;
    window.clearTimeout(timeout);
    onLoad(available);
  };

  image.onload = () => finish(image.naturalWidth > 0 && image.naturalHeight > 0);
  image.onerror = () => finish(false);
  image.src = url;
  if (image.complete) {
    finish(image.naturalWidth > 0 && image.naturalHeight > 0);
  }
}

export function SiteSettingsProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [settings, setSettings] = useState<SiteSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [initialized, setInitialized] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [heroImageAvailable, setHeroImageAvailable] = useState(false);
  const [heroImageLoading, setHeroImageLoading] = useState(false);
  const initializedRef = useRef(false);
  const refreshPromiseRef = useRef<Promise<boolean> | null>(null);
  const activeHeroImageUrl = useRef('');

  const refresh = useCallback(() => {
    if (refreshPromiseRef.current) return refreshPromiseRef.current;

    const request = (async () => {
      setError(null);
      if (!initializedRef.current) setLoading(true);
      const settingsController = new AbortController();
      let settingsTimedOut = false;
      const settingsTimeout = window.setTimeout(() => {
        settingsTimedOut = true;
        settingsController.abort();
      }, 20000);

      try {
        const { data, error: settingsError } = await supabase
          .from('website_settings')
          .select('settings')
          .eq('id', 1)
          .abortSignal(settingsController.signal)
          .maybeSingle();
        window.clearTimeout(settingsTimeout);
        if (settingsTimedOut) {
          throw new Error('Loading the saved website settings timed out. Please check your connection and retry.');
        }
        if (settingsError) throw settingsError;
        if (!data?.settings || typeof data.settings !== 'object' || Array.isArray(data.settings)) {
          throw new Error('No valid saved website settings were found.');
        }

        const nextSettings = deepMerge(
          DEFAULT_SETTINGS,
          data.settings as Partial<SiteSettings>
        );
        const heroUrl = nextSettings.hero.image;
        activeHeroImageUrl.current = heroUrl;
        setSettings(nextSettings);
        setHeroImageAvailable(Boolean(nextSettings.hero.video));
        setHeroImageLoading(Boolean(heroUrl && !nextSettings.hero.video));
        initializedRef.current = true;
        setInitialized(true);

        if (nextSettings.hero.video || !heroUrl) {
          setHeroImageLoading(false);
        } else {
          preloadHeroImage(heroUrl, (available) => {
            if (activeHeroImageUrl.current !== heroUrl) return;
            setHeroImageAvailable(available);
            setHeroImageLoading(false);
          });
        }
        return true;
      } catch (loadError) {
        window.clearTimeout(settingsTimeout);
        const message = settingsTimedOut
          ? 'Loading the saved website settings timed out. Please check your connection and retry.'
          : loadError instanceof Error
            ? loadError.message
            : 'Could not load the saved website settings.';
        console.error('Error loading settings:', loadError);
        setError(message);
        return false;
      } finally {
        setLoading(false);
      }
    })();

    refreshPromiseRef.current = request;
    void request.then(() => {
      if (refreshPromiseRef.current === request) refreshPromiseRef.current = null;
    }, () => {
      if (refreshPromiseRef.current === request) refreshPromiseRef.current = null;
    });
    return request;
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return (
    <SiteSettingsContext.Provider value={{
      settings,
      loading,
      initialized,
      error,
      heroImageAvailable,
      heroImageLoading,
      refresh,
    }}>
      {children}
    </SiteSettingsContext.Provider>
  );
}

export function deepMerge<T>(base: T, override: Partial<T>): T {
  if (typeof base !== 'object' || base === null) {
    return (override ?? base) as T;
  }

  if (typeof override !== 'object' || override === null) {
    return base;
  }

  const result: Record<string, unknown> = {
    ...(base as Record<string, unknown>),
  };

  for (const key of Object.keys(override)) {
    const baseVal = (base as Record<string, unknown>)[key];
    const overrideVal = (override as Record<string, unknown>)[key];

    if (
      typeof baseVal === 'object' &&
      baseVal !== null &&
      !Array.isArray(baseVal) &&
      typeof overrideVal === 'object' &&
      overrideVal !== null &&
      !Array.isArray(overrideVal)
    ) {
      result[key] = deepMerge(baseVal, overrideVal);
    } else if (overrideVal !== undefined) {
      result[key] = overrideVal;
    }
  }

  return result as T;
}

export function useSiteSettings() {
  const ctx = useContext(SiteSettingsContext);

  if (!ctx) {
    throw new Error(
      'useSiteSettings must be used within SiteSettingsProvider'
    );
  }

  return ctx;
}