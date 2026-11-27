import { supabase } from '@/lib/supabase';
import {
  IMAGE_CATEGORIES,
  WEBSITE_IMAGES_BUCKET,
  type ImageCategory,
} from '@/lib/storage';

export type LibraryImage = {
  path: string;
  name: string;
  originalName: string;
  url: string;
  category: ImageCategory;
  createdAt: string | null;
  size: number | null;
  contentType: string | null;
  width: number | null;
  height: number | null;
};

function throwOnError(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

function requireRows<T>(rows: T[] | null, message: string): T[] {
  if (!rows) throw new Error(message);
  return rows;
}

export async function listLibraryImages(): Promise<LibraryImage[]> {
  const categoryPaths = [
    ...IMAGE_CATEGORIES.map(({ id }) => ({ path: id, category: id })),
    { path: 'admin', category: 'other-website' as const },
  ];
  const results = await Promise.all(categoryPaths.map(async ({ path, category }) => {
    const categoryImages: LibraryImage[] = [];
    for (let offset = 0; ; offset += 100) {
      const { data, error } = await supabase.storage
        .from(WEBSITE_IMAGES_BUCKET)
        .list(path, {
          limit: 100,
          offset,
          sortBy: { column: 'created_at', order: 'desc' },
        });
      throwOnError(error);
      const files = (data ?? []).filter((file) => file.id || file.metadata);
      categoryImages.push(...files.map((file) => {
        const objectPath = `${path}/${file.name}`;
        const metadata = file.metadata as Record<string, unknown> | null;
        const { data: publicUrl } = supabase.storage
          .from(WEBSITE_IMAGES_BUCKET)
          .getPublicUrl(objectPath);
        return {
          path: objectPath,
          name: file.name,
          originalName: typeof metadata?.originalName === 'string' ? metadata.originalName : file.name,
          url: publicUrl.publicUrl,
          category,
          createdAt: file.created_at ?? null,
          size: typeof metadata?.size === 'number' ? metadata.size : null,
          contentType: typeof metadata?.mimetype === 'string' ? metadata.mimetype : null,
          width: typeof metadata?.width === 'number' ? metadata.width : null,
          height: typeof metadata?.height === 'number' ? metadata.height : null,
        } satisfies LibraryImage;
      }));
      if (files.length < 100) break;
    }
    return categoryImages;
  }));
  return results.flat().sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

function countUrlInValue(value: unknown, url: string): number {
  if (value === url) return 1;
  if (Array.isArray(value)) return value.reduce((count, item) => count + countUrlInValue(item, url), 0);
  if (typeof value === 'object' && value !== null) {
    return Object.values(value).reduce((count, item) => count + countUrlInValue(item, url), 0);
  }
  return 0;
}

export async function getImageUsage(url: string): Promise<string[]> {
  const usage: string[] = [];
  const [products, categories, collectionPrimary, collectionSecondary, orderItems, settings] = await Promise.all([
    supabase.from('product_images').select('id').eq('image_url', url),
    supabase.from('categories').select('id').eq('image_url', url),
    supabase.from('collections').select('id').eq('image_url', url),
    supabase.from('collections').select('id').eq('secondary_image_url', url),
    supabase.from('order_items').select('id').eq('product_image', url),
    supabase.from('website_settings').select('settings').eq('id', 1).maybeSingle(),
  ]);
  throwOnError(products.error);
  throwOnError(categories.error);
  throwOnError(collectionPrimary.error);
  throwOnError(collectionSecondary.error);
  throwOnError(orderItems.error);
  throwOnError(settings.error);
  if (products.data?.length) usage.push(`${products.data.length} product image reference(s)`);
  if (categories.data?.length) usage.push(`${categories.data.length} category image reference(s)`);
  const collectionCount = (collectionPrimary.data?.length ?? 0) + (collectionSecondary.data?.length ?? 0);
  if (collectionCount) usage.push(`${collectionCount} collection image reference(s)`);
  if (orderItems.data?.length) usage.push(`${orderItems.data.length} order history reference(s)`);
  if (settings.data?.settings && countUrlInValue(settings.data.settings, url)) {
    usage.push('Website settings reference');
  }
  return usage;
}

function replaceUrl(value: unknown, oldUrl: string, newUrl: string): unknown {
  if (value === oldUrl) return newUrl;
  if (Array.isArray(value)) return value.map((item) => replaceUrl(item, oldUrl, newUrl));
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, replaceUrl(item, oldUrl, newUrl)])
    );
  }
  return value;
}

export async function replaceImageReferences(oldUrl: string, newUrl: string): Promise<number> {
  const [productRows, categoryRows, collectionRows, secondaryCollectionRows, settingsResult] = await Promise.all([
    supabase.from('product_images').select('id').eq('image_url', oldUrl),
    supabase.from('categories').select('id').eq('image_url', oldUrl),
    supabase.from('collections').select('id').eq('image_url', oldUrl),
    supabase.from('collections').select('id').eq('secondary_image_url', oldUrl),
    supabase.from('website_settings').select('settings').eq('id', 1).maybeSingle(),
  ]);
  throwOnError(productRows.error);
  throwOnError(categoryRows.error);
  throwOnError(collectionRows.error);
  throwOnError(secondaryCollectionRows.error);
  throwOnError(settingsResult.error);
  const productMatches = requireRows(productRows.data, 'Could not verify product image references.');
  const categoryMatches = requireRows(categoryRows.data, 'Could not verify category image references.');
  const collectionMatches = requireRows(collectionRows.data, 'Could not verify collection image references.');
  const secondaryCollectionMatches = requireRows(secondaryCollectionRows.data, 'Could not verify collection image references.');

  const operations = await Promise.all([
    supabase.from('product_images').update({ image_url: newUrl }).eq('image_url', oldUrl).select('id'),
    supabase.from('categories').update({ image_url: newUrl }).eq('image_url', oldUrl).select('id'),
    supabase.from('collections').update({ image_url: newUrl }).eq('image_url', oldUrl).select('id'),
    supabase.from('collections').update({ secondary_image_url: newUrl }).eq('secondary_image_url', oldUrl).select('id'),
  ]);
  for (const result of operations) throwOnError(result.error);
  const updatedRows = operations.map((result) =>
    requireRows(result.data, 'Could not verify that all image references were updated.')
  );
  const expectedCounts = [
    productMatches.length,
    categoryMatches.length,
    collectionMatches.length,
    secondaryCollectionMatches.length,
  ];
  for (let index = 0; index < operations.length; index += 1) {
    if (updatedRows[index].length !== expectedCounts[index]) {
      throw new Error('Some image references were not updated. Check administrator permissions and retry.');
    }
  }

  let updatedCount = updatedRows.reduce((count, rows) => count + rows.length, 0);
  const { data } = settingsResult;
  const settingsReferenceCount = data?.settings
    ? countUrlInValue(data.settings, oldUrl)
    : 0;
  if (data?.settings && settingsReferenceCount > 0) {
    const updatedSettings = replaceUrl(data.settings, oldUrl, newUrl);
    const { data: savedSettings, error: saveError } = await supabase
      .from('website_settings')
      .update({ settings: updatedSettings })
      .eq('id', 1)
      .select('id,settings')
      .single();
    throwOnError(saveError);
    if (!savedSettings) throw new Error('The updated website settings could not be retrieved.');
    if (countUrlInValue(savedSettings.settings, oldUrl) > 0) {
      throw new Error('Website settings still reference the previous image URL.');
    }
    updatedCount += settingsReferenceCount;
  }

  return updatedCount;
}

export async function deleteLibraryImage(image: LibraryImage): Promise<void> {
  const usage = await getImageUsage(image.url);
  if (usage.length > 0) {
    throw new Error(`This image is still in use: ${usage.join(', ')}. Replace its references before deleting it.`);
  }
  const { error } = await supabase.storage
    .from(WEBSITE_IMAGES_BUCKET)
    .remove([image.path]);
  throwOnError(error);
}

export function formatFileSize(bytes: number | null): string {
  if (bytes === null) return 'Size unavailable';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}
