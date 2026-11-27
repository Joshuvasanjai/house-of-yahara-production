import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  Check,
  Clipboard,
  ImagePlus,
  LoaderCircle,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  IMAGE_CATEGORIES,
  uploadWebsiteImage,
  type ImageCategory,
} from '@/lib/storage';
import {
  deleteLibraryImage,
  formatFileSize,
  listLibraryImages,
  replaceImageReferences,
  type LibraryImage,
} from '@/services/imageLibrary';
import { supabase } from '@/lib/supabase';
import { useSiteSettings } from '@/contexts/SiteSettingsContext';
import { saveSettings } from '@/services/settings';

type UploadItem = {
  id: string;
  file: File;
  preview: string;
  category: ImageCategory;
  status: 'queued' | 'optimizing' | 'uploading' | 'done' | 'error' | 'cancelled';
  progress: number;
  optimizedSize?: number;
  error?: string;
};
type ImageTarget = { id: string; name: string };

const CONCURRENCY = 3;

export function AdminImageManagement() {
  const { settings, refresh: refreshSettings } = useSiteSettings();
  const [images, setImages] = useState<LibraryImage[]>([]);
  const [queue, setQueue] = useState<UploadItem[]>([]);
  const [category, setCategory] = useState<ImageCategory>('product-images');
  const [filterCategory, setFilterCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'newest' | 'oldest' | 'filename'>('newest');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [targetsLoading, setTargetsLoading] = useState(true);
  const [batchRunning, setBatchRunning] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selectedImage, setSelectedImage] = useState<LibraryImage | null>(null);
  const [selectedTarget, setSelectedTarget] = useState('');
  const [products, setProducts] = useState<ImageTarget[]>([]);
  const [categories, setCategories] = useState<ImageTarget[]>([]);
  const [collections, setCollections] = useState<ImageTarget[]>([]);
  const [dimensions, setDimensions] = useState<Record<string, string>>({});
  const [failedImageUrls, setFailedImageUrls] = useState<Record<string, string>>({});
  const [replacing, setReplacing] = useState<Record<string, { preview: string; progress: number }>>({});
  const fileInput = useRef<HTMLInputElement>(null);
  const replaceInputs = useRef(new Map<string, HTMLInputElement>());
  const controllers = useRef(new Map<string, AbortController>());
  const queueRef = useRef<UploadItem[]>([]);

  const handleImageLoad = (
    image: LibraryImage,
    sourceUrl: string,
    imageElement: HTMLImageElement | null
  ) => {
    if (!imageElement) return;

    const naturalWidth = imageElement.naturalWidth;
    const naturalHeight = imageElement.naturalHeight;
    if (naturalWidth <= 0 || naturalHeight <= 0) {
      setFailedImageUrls((current) => ({ ...current, [image.path]: sourceUrl }));
      return;
    }

    const width = image.width && image.width > 0 ? image.width : naturalWidth;
    const height = image.height && image.height > 0 ? image.height : naturalHeight;
    const dimensionsText = `${width} × ${height}`;
    setDimensions((current) => current[image.path] === dimensionsText
      ? current
      : { ...current, [image.path]: dimensionsText });
    setFailedImageUrls((current) => {
      if (current[image.path] !== sourceUrl) return current;
      const next = { ...current };
      delete next[image.path];
      return next;
    });
  };

  const handleImageError = (image: LibraryImage, sourceUrl: string) => {
    setFailedImageUrls((current) => current[image.path] === sourceUrl
      ? current
      : { ...current, [image.path]: sourceUrl });
  };

  const loadImages = async () => {
    setLoading(true);
    setError('');
    try {
      setImages(await listLibraryImages());
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load the image library.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadImages();
    void loadTargets();
  }, []);

  const loadTargets = async () => {
    setTargetsLoading(true);
    try {
      const [productResult, categoryResult, collectionResult] = await Promise.all([
        supabase.from('products').select('id,name').order('name'),
        supabase.from('categories').select('id,name').order('name'),
        supabase.from('collections').select('id,name').order('name'),
      ]);
      const targetError = productResult.error || categoryResult.error || collectionResult.error;
      if (targetError) throw targetError;
      setProducts(productResult.data ?? []);
      setCategories(categoryResult.data ?? []);
      setCollections(collectionResult.data ?? []);
    } catch (targetLoadError) {
      setError(targetLoadError instanceof Error
        ? `Could not load assignment targets: ${targetLoadError.message}`
        : 'Could not load assignment targets.');
    } finally {
      setTargetsLoading(false);
    }
  };

  const targetOptions = (image: LibraryImage): { value: string; label: string }[] => {
    if (image.category === 'product-images') {
      return products.map((item) => ({ value: item.id, label: item.name }));
    }
    if (image.category === 'category-images') {
      return categories.map((item) => ({ value: item.id, label: item.name }));
    }
    if (image.category === 'gallery-images') {
      return collections.map((item) => ({ value: item.id, label: item.name }));
    }
    if (image.category === 'homepage-hero') return [{ value: 'homepage.hero', label: 'Homepage hero' }];
    if (image.category === 'promotional-banners') return [{ value: 'homepage.promotion', label: 'Homepage promotional banner' }];
    if (image.category === 'about-images') {
      return [
        { value: 'about.heroImage', label: 'About page hero' },
        { value: 'about.philosophyImage', label: 'About page philosophy' },
        { value: 'homepage.philosophyImage', label: 'Homepage philosophy' },
        { value: 'homepage.cinematicImage', label: 'Homepage cinematic section' },
      ];
    }
    return [];
  };

  const assignImage = async (image: LibraryImage) => {
    if (!selectedTarget) {
      setError('Choose a website location before applying this image.');
      return;
    }
    setError('');
    setNotice('');
    try {
      if (image.category === 'product-images') {
        const { data: existing, error: existingError } = await supabase
          .from('product_images')
          .select('id')
          .eq('product_id', selectedTarget)
          .eq('image_url', image.url)
          .maybeSingle();
        if (existingError) throw existingError;
        if (existing) {
          setNotice('This image is already attached to that product.');
          return;
        }
        const { data: latestImage, error: latestError } = await supabase
          .from('product_images')
          .select('sort_order')
          .eq('product_id', selectedTarget)
          .order('sort_order', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (latestError) throw latestError;
        const { data: inserted, error: insertError } = await supabase.from('product_images').insert({
          product_id: selectedTarget,
          image_url: image.url,
          alt_text: image.originalName,
          sort_order: (latestImage?.sort_order ?? -1) + 1,
        }).select('id,product_id,image_url').single();
        if (insertError) throw insertError;
        if (inserted.product_id !== selectedTarget || inserted.image_url !== image.url) {
          throw new Error('The image assignment could not be verified.');
        }
      } else if (image.category === 'category-images') {
        const { data: updated, error: updateError } = await supabase
          .from('categories')
          .update({ image_url: image.url })
          .eq('id', selectedTarget)
          .select('id,image_url')
          .single();
        if (updateError) throw updateError;
        if (updated.image_url !== image.url) throw new Error('The category image assignment could not be verified.');
      } else if (image.category === 'gallery-images') {
        const { data: updated, error: updateError } = await supabase
          .from('collections')
          .update({ image_url: image.url })
          .eq('id', selectedTarget)
          .select('id,image_url')
          .single();
        if (updateError) throw updateError;
        if (updated.image_url !== image.url) throw new Error('The collection image assignment could not be verified.');
      } else if (selectedTarget.startsWith('homepage.')) {
        const key = selectedTarget === 'homepage.hero'
          ? 'hero'
          : selectedTarget === 'homepage.promotion'
            ? 'promotionalBannerImage'
            : selectedTarget.slice('homepage.'.length);
        const nextSettings = selectedTarget === 'homepage.hero'
          ? { ...settings, hero: { ...settings.hero, image: image.url } }
          : { ...settings, homepage: { ...settings.homepage, [key]: image.url } };
        const { error: saveError } = await saveSettings(nextSettings);
        if (saveError) throw new Error(saveError);
        if (!(await refreshSettings())) {
          throw new Error('The image was saved, but the latest website settings could not be reloaded.');
        }
      } else if (selectedTarget.startsWith('about.')) {
        const key = selectedTarget.slice('about.'.length);
        const { error: saveError } = await saveSettings({
          ...settings,
          about: { ...settings.about, [key]: image.url },
        });
        if (saveError) throw new Error(saveError);
        if (!(await refreshSettings())) {
          throw new Error('The image was saved, but the latest website settings could not be reloaded.');
        }
      }
      setNotice('Image assigned. The connected website section will use it on its next render.');
      await loadImages();
    } catch (assignError) {
      setError(assignError instanceof Error ? assignError.message : 'Could not assign this image.');
    }
  };

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  useEffect(() => () => {
    queueRef.current.forEach((item) => URL.revokeObjectURL(item.preview));
    controllers.current.forEach((controller) => controller.abort());
  }, []);

  const patchUpload = (id: string, patch: Partial<UploadItem>) => {
    setQueue((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item));
  };

  const processUpload = async (item: UploadItem) => {
    const controller = new AbortController();
    controllers.current.set(item.id, controller);
    patchUpload(item.id, { status: 'optimizing', progress: 0, error: undefined });
    try {
      const uploaded = await uploadWebsiteImage(
        item.file,
        item.category,
        (progress) => patchUpload(item.id, { progress }),
        controller.signal,
        (status) => patchUpload(item.id, { status })
      );
      patchUpload(item.id, {
        status: 'done',
        progress: 100,
        optimizedSize: uploaded.optimizedSize,
      });
      setNotice(`${item.file.name} uploaded (${formatFileSize(item.file.size)} → ${formatFileSize(uploaded.optimizedSize)}).`);
      return true;
    } catch (uploadError) {
      const cancelled = uploadError instanceof DOMException && uploadError.name === 'AbortError';
      patchUpload(item.id, {
        status: cancelled ? 'cancelled' : 'error',
        error: cancelled ? undefined : uploadError instanceof Error ? uploadError.message : 'Upload failed.',
      });
      return false;
    } finally {
      controllers.current.delete(item.id);
    }
  };

  const enqueueFiles = (files: FileList | File[]) => {
    const accepted = Array.from(files).filter((file) => file.type.startsWith('image/'));
    if (accepted.length === 0) {
      setError('Select JPG, PNG, WebP, or GIF image files.');
      return;
    }
    const items = accepted.map((file) => ({
      id: crypto.randomUUID(),
      file,
      preview: URL.createObjectURL(file),
      category,
      status: 'queued' as const,
      progress: 0,
    }));
    setQueue((current) => [...current, ...items]);
    setError('');
  };

  const startQueuedUploads = async () => {
    if (batchRunning) return;
    const pending = queueRef.current.filter((item) => item.status === 'queued');
    let cursor = 0;
    setBatchRunning(true);
    const workers = Array.from({ length: Math.min(CONCURRENCY, pending.length) }, async () => {
      while (cursor < pending.length) {
        const item = pending[cursor];
        cursor += 1;
        await processUpload(item);
      }
    });
    try {
      await Promise.all(workers);
      await loadImages();
    } finally {
      setBatchRunning(false);
    }
  };

  const retryUpload = async (item: UploadItem) => {
    await processUpload(item);
    await loadImages();
  };

  const cancelUpload = (id: string) => {
    controllers.current.get(id)?.abort();
  };

  const removeQueueItem = (item: UploadItem) => {
    if (item.status === 'uploading' || item.status === 'optimizing') return;
    URL.revokeObjectURL(item.preview);
    setQueue((current) => current.filter((entry) => entry.id !== item.id));
  };

  const replaceImage = async (image: LibraryImage, file: File) => {
    setError('');
    setNotice('');
    const preview = URL.createObjectURL(file);
    setReplacing((current) => ({ ...current, [image.path]: { preview, progress: 0 } }));
    try {
      const replacement = await uploadWebsiteImage(file, image.category, (progress) => {
        setReplacing((current) => ({
          ...current,
          [image.path]: { preview, progress },
        }));
      });
      const updatedReferences = await replaceImageReferences(image.url, replacement.url);
      if (!(await refreshSettings())) {
        throw new Error('Image references were saved, but the latest website settings could not be reloaded.');
      }
      setNotice(updatedReferences > 0
        ? `Replacement saved to ${updatedReferences} website reference(s). The previous file is retained until confirmed unused.`
        : 'Replacement uploaded to the library; no existing database references used the previous URL.');
      await loadImages();
    } catch (replaceError) {
      setError(replaceError instanceof Error ? replaceError.message : 'Could not replace the image.');
    } finally {
      URL.revokeObjectURL(preview);
      setReplacing((current) => {
        const next = { ...current };
        delete next[image.path];
        return next;
      });
    }
  };

  const removeImage = async (image: LibraryImage) => {
    if (!window.confirm(`Delete "${image.name}"? This is only allowed when no website content references it.`)) return;
    setError('');
    try {
      await deleteLibraryImage(image);
      setNotice('Unused image deleted.');
      setSelectedImage(null);
      await loadImages();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'Could not delete the image.');
    }
  };

  const copyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setNotice('Image URL copied.');
    } catch {
      setError('Could not access the clipboard. Copy the URL from image details instead.');
    }
  };

  const filteredImages = useMemo(() => {
    const lowerQuery = query.toLowerCase();
    return images
      .filter((image) => filterCategory === 'all' || image.category === filterCategory)
      .filter((image) => `${image.name} ${image.originalName}`.toLowerCase().includes(lowerQuery))
      .filter((image) => !dateFrom || (image.createdAt ?? '') >= dateFrom)
      .filter((image) => !dateTo || (image.createdAt ?? '').slice(0, 10) <= dateTo)
      .sort((a, b) => sort === 'filename'
        ? a.originalName.localeCompare(b.originalName)
        : sort === 'oldest'
          ? (a.createdAt ?? '').localeCompare(b.createdAt ?? '')
          : (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  }, [images, filterCategory, query, dateFrom, dateTo, sort]);

  const completedCount = queue.filter((item) => item.status === 'done').length;
  const activeQueue = queue.filter((item) => ['queued', 'optimizing', 'uploading', 'error'].includes(item.status));
  const totalProgress = activeQueue.length
    ? Math.round(queue.reduce((total, item) => total + item.progress, 0) / queue.length)
    : 0;

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    enqueueFiles(event.dataTransfer.files);
  };

  return (
    <section className="space-y-8">
      <header className="flex flex-col justify-between gap-4 border-b border-border/40 pb-6 sm:flex-row sm:items-end">
        <div>
          <p className="label-sm text-muted mb-2">CONTENT LIBRARY</p>
          <h1 className="font-serif text-4xl text-heading">Image Management</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted">Organize optimized assets for products, the homepage, categories, and editorial pages.</p>
        </div>
        <button type="button" onClick={() => { void loadImages(); void loadTargets(); }} disabled={loading || targetsLoading} className="inline-flex items-center gap-2 self-start border border-border px-4 py-2 text-sm disabled:opacity-50 sm:self-auto">
          <RefreshCw size={15} className={loading || targetsLoading ? 'animate-spin' : ''} />
          {loading || targetsLoading ? 'Refreshing…' : 'Refresh library'}
        </button>
      </header>

      <div
        onDragEnter={(event) => event.preventDefault()}
        onDragOver={(event) => event.preventDefault()}
        onDrop={handleDrop}
        className="rounded-sm border border-dashed border-border bg-card p-5 sm:p-8"
      >
        <div className="mx-auto flex max-w-3xl flex-col items-center text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-background-dark text-primary">
            <ImagePlus size={22} />
          </div>
          <h2 className="font-serif text-2xl text-heading">Drop images to add them to your library</h2>
          <p className="mt-2 text-sm text-muted">JPG, PNG, WebP, or GIF · up to 40 MB before optimization · up to 3 uploads at once</p>
          <div className="mt-5 flex w-full flex-col items-center gap-3 sm:w-auto sm:flex-row">
            <select
              aria-label="Upload image category"
              value={category}
              onChange={(event) => setCategory(event.target.value as ImageCategory)}
              className="w-full border border-border bg-card px-3 py-2 text-sm sm:w-auto"
            >
              {IMAGE_CATEGORIES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
            <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple className="hidden" onChange={(event) => {
              if (event.target.files) enqueueFiles(event.target.files);
              event.target.value = '';
            }} />
            <button type="button" onClick={() => fileInput.current?.click()} className="inline-flex w-full items-center justify-center gap-2 bg-button px-5 py-2.5 text-sm text-button-text sm:w-auto">
              <Upload size={15} /> Browse files
            </button>
          </div>
        </div>
      </div>

      {queue.length > 0 && (
        <section className="space-y-4 rounded-sm border border-border/50 bg-card p-4 sm:p-6">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="font-serif text-2xl text-heading">Upload queue</h2>
              <p className="text-sm text-muted">{completedCount} of {queue.length} complete · {totalProgress}% overall progress</p>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => void startQueuedUploads()} disabled={batchRunning || !queue.some((item) => item.status === 'queued')} className="inline-flex items-center gap-2 bg-button px-4 py-2 text-sm text-button-text disabled:opacity-40">
                <Upload size={14} /> {batchRunning ? 'Uploading…' : 'Upload queued'}
              </button>
              <button type="button" onClick={() => {
                queue.filter((item) => item.status === 'done').forEach((item) => URL.revokeObjectURL(item.preview));
                setQueue((current) => current.filter((item) => item.status !== 'done'));
              }} className="border border-border px-3 py-2 text-sm">Clear completed</button>
            </div>
          </div>
          <progress value={totalProgress} max="100" className="h-1.5 w-full accent-primary" />
          <div className="grid gap-3">
            {queue.map((item) => (
              <div key={item.id} className="flex gap-3 border border-border/40 p-3">
                <img src={item.preview} alt="" className="h-16 w-16 shrink-0 object-cover" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap justify-between gap-2">
                    <p className="truncate text-sm font-medium">{item.file.name}</p>
                    <span className="text-xs capitalize text-muted">{item.status === 'optimizing' ? 'Optimizing' : item.status}</span>
                  </div>
                  <p className="mt-1 text-xs text-muted">{formatFileSize(item.file.size)}{item.optimizedSize !== undefined ? ` → ${formatFileSize(item.optimizedSize)}` : ''}</p>
                  {(item.status === 'uploading' || item.status === 'done') && <progress value={item.progress} max="100" className="mt-2 h-1 w-full accent-primary" />}
                  {item.error && <p className="mt-1 text-xs text-red-600">{item.error}</p>}
                </div>
                {item.status === 'uploading' || item.status === 'optimizing' ? (
                  <button type="button" aria-label="Cancel upload" onClick={() => cancelUpload(item.id)} className="self-start p-1 text-muted hover:text-primary"><X size={16} /></button>
                ) : item.status === 'error' || item.status === 'cancelled' ? (
                  <button type="button" aria-label="Retry upload" onClick={() => void retryUpload(item)} className="self-start p-1 text-muted hover:text-primary"><RefreshCw size={16} /></button>
                ) : item.status === 'done' ? (
                  <Check size={17} className="self-start text-green-700" />
                ) : (
                  <button type="button" aria-label="Remove queued file" onClick={() => removeQueueItem(item)} className="self-start p-1 text-muted"><X size={16} /></button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {(error || notice) && (
        <div role={error ? 'alert' : 'status'} className={`flex items-start justify-between gap-4 border px-4 py-3 text-sm ${error ? 'border-red-300 bg-red-50 text-red-800' : 'border-green-200 bg-green-50 text-green-800'}`}>
          <span>{error || notice}</span>
          <button type="button" onClick={() => { setError(''); setNotice(''); }} aria-label="Dismiss message"><X size={16} /></button>
        </div>
      )}

      <section className="space-y-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <p className="label-sm text-muted mb-2">YOUR ASSETS · {filteredImages.length}</p>
            <h2 className="font-serif text-3xl text-heading">Image library</h2>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <label className="relative col-span-2 sm:col-span-1">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search filename" className="w-full border border-border bg-card py-2 pl-9 pr-3 text-sm sm:w-48" />
            </label>
            <select value={filterCategory} onChange={(event) => setFilterCategory(event.target.value)} aria-label="Filter by category" className="border border-border bg-card px-3 py-2 text-sm">
              <option value="all">All categories</option>
              {IMAGE_CATEGORIES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
            <select value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} aria-label="Sort images" className="border border-border bg-card px-3 py-2 text-sm">
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="filename">Filename</option>
            </select>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <span>Uploaded:</span>
          <input type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} aria-label="Uploaded from date" className="border border-border bg-card px-2 py-1.5" />
          <span>to</span>
          <input type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} aria-label="Uploaded to date" className="border border-border bg-card px-2 py-1.5" />
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted"><LoaderCircle size={18} className="animate-spin" /> Loading images</div>
        ) : filteredImages.length === 0 ? (
          <div className="border border-dashed border-border py-16 text-center text-sm text-muted">No images match these filters.</div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {filteredImages.map((image) => {
              const sourceUrl = replacing[image.path]?.preview ?? image.url;
              const imageUnavailable = failedImageUrls[image.path] === sourceUrl;
              return (
              <article key={image.path} className="group overflow-hidden border border-border/40 bg-card">
                <button type="button" onClick={() => {
                  setSelectedImage(image);
                  setSelectedTarget(targetOptions(image)[0]?.value ?? '');
                }} className="block aspect-[4/3] w-full overflow-hidden bg-background-dark" aria-label={`View ${image.originalName}`}>
                  {imageUnavailable ? (
                    <span role="img" aria-label={`${image.name} unavailable`} className="flex h-full w-full items-center justify-center px-3 text-center text-xs text-muted">
                      Image unavailable
                    </span>
                  ) : (
                    <img
                      src={sourceUrl}
                      alt={image.name}
                      loading="lazy"
                      decoding="async"
                      onLoad={(event) => {
                        const imageElement = event.currentTarget;
                        if (!replacing[image.path]) {
                          handleImageLoad(image, sourceUrl, imageElement);
                        }
                      }}
                      onError={() => handleImageError(image, sourceUrl)}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  )}
                </button>
                <div className="space-y-2 p-3">
                  <p className="truncate text-xs font-medium" title={image.originalName}>{image.originalName}</p>
                  <p className="truncate text-[11px] text-muted">{replacing[image.path] ? `Replacing · ${replacing[image.path].progress}%` : `${IMAGE_CATEGORIES.find((item) => item.id === image.category)?.label ?? 'Other'} · ${formatFileSize(image.size)}`}</p>
                  {replacing[image.path] && <progress value={replacing[image.path].progress} max="100" className="h-1 w-full accent-primary" />}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-muted">{dimensions[image.path] ?? 'Dimensions loading'}</span>
                    <div className="flex gap-1">
                      <button type="button" onClick={() => void copyUrl(image.url)} aria-label="Copy image URL" title="Copy URL" className="p-1.5 text-muted hover:text-primary"><Clipboard size={14} /></button>
                      <button type="button" disabled={Boolean(replacing[image.path])} onClick={() => replaceInputs.current.get(image.path)?.click()} aria-label="Replace image" title="Replace" className="p-1.5 text-muted hover:text-primary disabled:opacity-40"><RefreshCw size={14} /></button>
                      <input ref={(element) => {
                        if (element) replaceInputs.current.set(image.path, element);
                        else replaceInputs.current.delete(image.path);
                      }} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (file) void replaceImage(image, file);
                        event.target.value = '';
                      }} />
                      <button type="button" onClick={() => void removeImage(image)} aria-label="Delete image" title="Delete unused image" className="p-1.5 text-muted hover:text-red-600"><Trash2 size={14} /></button>
                    </div>
                  </div>
                </div>
              </article>
              );
            })}
          </div>
        )}
      </section>

      {selectedImage && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-4" onClick={() => setSelectedImage(null)}>
          <div role="dialog" aria-modal="true" aria-label="Image details" className="max-h-[90vh] w-full max-w-3xl overflow-auto bg-card p-4 sm:p-6" onClick={(event) => event.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-serif text-2xl text-heading">Image details</h2>
              <button type="button" onClick={() => setSelectedImage(null)} aria-label="Close image details"><X size={20} /></button>
            </div>
            {failedImageUrls[selectedImage.path] === selectedImage.url ? (
              <div role="img" aria-label={`${selectedImage.name} unavailable`} className="flex min-h-48 items-center justify-center bg-background-dark text-sm text-muted">
                This image could not be loaded.
              </div>
            ) : (
              <img
                src={selectedImage.url}
                alt={selectedImage.name}
                onLoad={(event) => handleImageLoad(selectedImage, selectedImage.url, event.currentTarget)}
                onError={() => handleImageError(selectedImage, selectedImage.url)}
                className="max-h-[55vh] w-full bg-background-dark object-contain"
              />
            )}
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div><dt className="text-xs uppercase text-muted">Filename</dt><dd className="break-all">{selectedImage.originalName}</dd></div>
              <div><dt className="text-xs uppercase text-muted">Category</dt><dd>{IMAGE_CATEGORIES.find((item) => item.id === selectedImage.category)?.label}</dd></div>
              <div><dt className="text-xs uppercase text-muted">File size</dt><dd>{formatFileSize(selectedImage.size)}</dd></div>
              <div><dt className="text-xs uppercase text-muted">Dimensions</dt><dd>{dimensions[selectedImage.path] ?? (selectedImage.width && selectedImage.height ? `${selectedImage.width} × ${selectedImage.height}` : 'Loading…')}</dd></div>
              <div className="col-span-2"><dt className="text-xs uppercase text-muted">Public image URL</dt><dd className="break-all">{selectedImage.url}</dd></div>
            </dl>
            <div className="mt-5 border-t border-border/50 pt-4">
              <label className="block text-xs uppercase tracking-wider text-muted" htmlFor="image-target">Connect to a website section</label>
              {targetOptions(selectedImage).length > 0 ? (
                <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                  <select
                    id="image-target"
                    value={selectedTarget}
                    onChange={(event) => setSelectedTarget(event.target.value)}
                    className="min-w-0 flex-1 border border-border bg-background px-3 py-2 text-sm"
                  >
                    {targetOptions(selectedImage).map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                  <button type="button" onClick={() => void assignImage(selectedImage)} className="bg-button px-4 py-2 text-sm text-button-text">Apply image</button>
                </div>
              ) : (
                <p className="mt-2 text-xs text-muted">This category is not linked to a configurable section yet. Use the relevant admin editor to assign it.</p>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => void copyUrl(selectedImage.url)} className="border border-border px-4 py-2 text-sm">Copy image URL</button>
              <button type="button" onClick={() => void removeImage(selectedImage)} className="inline-flex items-center gap-2 border border-red-300 px-4 py-2 text-sm text-red-700"><Trash2 size={14} /> Delete if unused</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
