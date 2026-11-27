import { Link } from 'react-router-dom';
import { useSiteSettings } from '@/contexts/SiteSettingsContext';

export function PromotionalBanner() {
  const { settings } = useSiteSettings();
  const { promotionalBannerImage, promotionalBannerTitle, promotionalBannerLink } = settings.homepage;
  if (!promotionalBannerImage) return null;

  return (
    <section className="container-lux py-12 md:py-20">
      <Link
        to={promotionalBannerLink || '/shop'}
        className="group relative block min-h-64 overflow-hidden bg-background-dark md:min-h-96"
      >
        <img
          src={promotionalBannerImage}
          alt=""
          loading="lazy"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.02]"
        />
        <div className="absolute inset-0 bg-black/25" />
        {promotionalBannerTitle && (
          <div className="absolute inset-0 flex items-center justify-center p-8 text-center">
            <h2 className="max-w-3xl font-serif text-3xl text-white md:text-5xl">{promotionalBannerTitle}</h2>
          </div>
        )}
      </Link>
    </section>
  );
}
