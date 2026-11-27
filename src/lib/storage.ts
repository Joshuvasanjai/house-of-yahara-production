import { supabase } from '@/lib/supabase';
import { DetailedError, Upload } from 'tus-js-client';

export const WEBSITE_IMAGES_BUCKET = 'website-images';
export const MAX_IMAGE_SIZE = 40 * 1024 * 1024;
export const MAX_UPLOAD_SIZE = 10 * 1024 * 1024;
export const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export const IMAGE_CATEGORIES = [
  { id: 'product-images', label: 'Product Images', maxDimension: 2000 },
  { id: 'homepage-hero', label: 'Homepage Hero Images', maxDimension: 2400 },
  { id: 'promotional-banners', label: 'Promotional Banners', maxDimension: 2400 },
  { id: 'category-images', label: 'Category Images', maxDimension: 1600 },
  { id: 'gallery-images', label: 'Gallery Images', maxDimension: 2000 },
  { id: 'about-images', label: 'About Us Images', maxDimension: 2000 },
  { id: 'other-website', label: 'Other Website Images', maxDimension: 1800 },
] as const;

export type ImageCategory = (typeof IMAGE_CATEGORIES)[number]['id'];
export type UploadProgress = (progress: number) => void;
export type UploadStatus = 'optimizing' | 'uploading';
export type UploadedImage = {
  url: string;
  path: string;
  originalSize: number;
  optimizedSize: number;
  width: number;
  height: number;
  contentType: string;
};

const activeUploads = new Map<string, Promise<UploadedImage>>();

export function validateImageFile(file: File): string | null {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    return 'Choose a JPG, PNG, WebP, or GIF image.';
  }
  if (file.size > MAX_IMAGE_SIZE) {
    return 'The selected image is larger than 40 MB.';
  }
  return null;
}

async function optimizeImage(
  file: File,
  category: ImageCategory
): Promise<{ file: File; width: number; height: number }> {
  const validationError = validateImageFile(file);
  if (validationError) throw new Error(validationError);

  const bitmap = await createImageBitmap(file);
  const maxDimension =
    IMAGE_CATEGORIES.find((item) => item.id === category)?.maxDimension ?? 1800;
  const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const needsResize = scale < 1;
  const shouldCompress = file.size > 900 * 1024;
  const isGif = file.type === 'image/gif';

  if ((!needsResize && !shouldCompress) || isGif) {
    const originalWidth = bitmap.width;
    const originalHeight = bitmap.height;
    bitmap.close();
    if (file.size > MAX_UPLOAD_SIZE) {
      throw new Error('This image is too large for Storage and could not be reduced safely. Export a smaller image and retry.');
    }
    return { file, width: originalWidth, height: originalHeight };
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) {
    bitmap.close();
    throw new Error('Your browser could not process this image.');
  }
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const outputType = 'image/webp';
  const quality = file.type === 'image/png' ? 0.9 : 0.86;
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => result ? resolve(result) : reject(new Error('Image optimization failed.')),
      outputType,
      quality
    );
  });
  if (blob.size > MAX_UPLOAD_SIZE) {
    throw new Error('The optimized image still exceeds the 10 MB Storage limit.');
  }

  const optimized = new File(
    [blob],
    `${file.name.replace(/\.[^.]+$/, '')}.webp`,
    { type: outputType, lastModified: Date.now() }
  );
  return { file: optimized, width, height };
}

async function sha256(file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('');
}

function publicUrl(path: string): string {
  return supabase.storage.from(WEBSITE_IMAGES_BUCKET).getPublicUrl(path).data.publicUrl;
}

function verifyPublicImageUrl(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve();
    image.onerror = () => reject(new Error(
      'The image uploaded, but its public URL could not be loaded. Check the bucket visibility and Storage policies.'
    ));
    image.src = url;
  });
}

function uploadOnce(
  file: File,
  path: string,
  metadata: Record<string, string | number>,
  onProgress: UploadProgress,
  signal?: AbortSignal
): Promise<void> {
  if (file.size >= 6 * 1024 * 1024) {
    return uploadResumable(file, path, metadata, onProgress, signal);
  }

  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open(
      'POST',
      `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/object/${WEBSITE_IMAGES_BUCKET}/${path}`
    );

    void supabase.auth.getSession().then(({ data, error }) => {
      if (error || !data.session?.access_token) {
        reject(new Error('Sign in as an administrator before uploading images.'));
        return;
      }

      request.setRequestHeader('Authorization', `Bearer ${data.session.access_token}`);
      request.setRequestHeader('apikey', import.meta.env.VITE_SUPABASE_ANON_KEY);
      request.setRequestHeader('Cache-Control', 'max-age=31536000');
      request.setRequestHeader('x-upsert', 'true');
      request.setRequestHeader('Content-Type', file.type);
      const metadataBytes = new TextEncoder().encode(JSON.stringify(metadata));
      const metadataBinary = Array.from(metadataBytes, (byte) => String.fromCharCode(byte)).join('');
      request.setRequestHeader('x-metadata', btoa(metadataBinary));

      request.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          onProgress(Math.round((event.loaded / event.total) * 100));
        }
      };

      const onAbort = () => request.abort();
      const cleanup = () => signal?.removeEventListener('abort', onAbort);
      signal?.addEventListener('abort', onAbort, { once: true });

      request.onerror = () => {
        cleanup();
        const error = new Error('Network error while uploading the image.') as Error & { retryable?: boolean };
        error.retryable = true;
        reject(error);
      };
      request.onabort = () => {
        cleanup();
        reject(new DOMException('Upload cancelled.', 'AbortError'));
      };
      request.onload = () => {
        cleanup();
        if (request.status >= 200 && request.status < 300) {
          onProgress(100);
          resolve();
          return;
        }

        if (request.status === 409) {
          resolve();
          return;
        }

        let responseMessage: string | undefined;
        let responseCode: string | undefined;
        let responseStatusCode: string | undefined;
        try {
          const response = JSON.parse(request.responseText) as {
            message?: string;
            code?: string;
            statusCode?: string;
          };
          responseMessage = response.message;
          responseCode = response.code;
          responseStatusCode = response.statusCode;
        } catch {
          responseMessage = undefined;
        }

        if (request.status === 404 || responseCode === 'NoSuchBucket' || responseStatusCode === '404') {
          reject(new Error('The Supabase Storage bucket "website-images" was not found.'));
        } else if (
          request.status === 403 ||
          /row-level security|not authorized|unauthorized/i.test(responseMessage ?? '')
        ) {
          reject(new Error('Upload denied. Confirm your administrator account and Storage policies.'));
        } else if (request.status === 413) {
          reject(new Error('The optimized image exceeds the Storage upload limit.'));
        } else {
          const error = new Error(responseMessage || `Upload failed (${request.status}).`) as Error & { retryable?: boolean };
          error.retryable = request.status === 0 || request.status >= 500;
          reject(error);
        }
      };

      if (signal?.aborted) {
        onAbort();
        return;
      }
      request.send(file);
    }).catch(reject);
  });
}

function uploadResumable(
  file: File,
  path: string,
  metadata: Record<string, string | number>,
  onProgress: UploadProgress,
  signal?: AbortSignal
): Promise<void> {
  return new Promise((resolve, reject) => {
    let upload: Upload | undefined;
    let settled = false;
    const cleanup = () => signal?.removeEventListener('abort', abort);
    const finishError = (error: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const abort = () => {
      void upload?.abort(true).catch((error: unknown) => {
        console.error('Could not terminate the resumable upload.', error);
      });
      finishError(new DOMException('Upload cancelled.', 'AbortError'));
    };

    void supabase.auth.getSession().then(({ data, error }) => {
      if (settled) return;
      if (error || !data.session?.access_token) {
        finishError(new Error('Sign in as an administrator before uploading images.'));
        return;
      }

      upload = new Upload(file, {
        endpoint: `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/upload/resumable`,
        chunkSize: 6 * 1024 * 1024,
        retryDelays: [0, 1000, 3000, 5000],
        headers: {
          Authorization: `Bearer ${data.session.access_token}`,
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
          'x-upsert': 'true',
        },
        metadata: {
          bucketName: WEBSITE_IMAGES_BUCKET,
          objectName: path,
          contentType: file.type,
          cacheControl: '31536000',
          metadata: JSON.stringify(metadata),
        },
        removeFingerprintOnSuccess: true,
        onProgress: (sent, total) => onProgress(Math.round((sent / total) * 100)),
        onShouldRetry: (error) => {
          const status = error.originalResponse?.getStatus() ?? 0;
          return status === 0 || status >= 500;
        },
        onError: (uploadError) => {
          const detailed = uploadError instanceof DetailedError ? uploadError : undefined;
          const status = detailed?.originalResponse?.getStatus() ?? 0;
          const originalMessage = uploadError.message;
          const message = status === 404 || /bucket not found|nosuchbucket/i.test(originalMessage)
            ? 'The Supabase Storage bucket "website-images" was not found.'
            : status === 403 || /row-level security|not authorized|unauthorized/i.test(originalMessage)
              ? 'Upload denied. Confirm your administrator account and Storage policies.'
              : originalMessage;
          const error = new Error(message) as Error & { retryable?: boolean };
          error.retryable = status === 0 || status >= 500;
          finishError(error);
        },
        onSuccess: () => {
          if (settled) return;
          settled = true;
          cleanup();
          onProgress(100);
          resolve();
        },
      });

      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) {
        abort();
      } else {
        upload.start();
      }
    }).catch((sessionError: unknown) => {
      finishError(sessionError instanceof Error ? sessionError : new Error('Could not authenticate the upload.'));
    });
  });
}

export async function uploadWebsiteImage(
  originalFile: File,
  category: ImageCategory,
  onProgress: UploadProgress,
  signal?: AbortSignal,
  onStatus?: (status: UploadStatus) => void
): Promise<UploadedImage> {
  const validationError = validateImageFile(originalFile);
  if (validationError) throw new Error(validationError);
  onStatus?.('optimizing');
  const optimized = await optimizeImage(originalFile, category);
  const hash = await sha256(optimized.file);
  const extension = optimized.file.type === 'image/webp'
    ? 'webp'
    : optimized.file.type.split('/')[1];
  const path = `${category}/${hash}.${extension}`;
  const existingUpload = activeUploads.get(path);
  if (existingUpload) return existingUpload;

  const work = (async () => {
    onStatus?.('uploading');
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        await uploadOnce(
          optimized.file,
          path,
          {
            originalName: originalFile.name,
            originalSize: originalFile.size,
            width: optimized.width,
            height: optimized.height,
            category,
          },
          onProgress,
          signal
        );
        const url = publicUrl(path);
        await verifyPublicImageUrl(url);
        return {
          url,
          path,
          originalSize: originalFile.size,
          optimizedSize: optimized.file.size,
          width: optimized.width,
          height: optimized.height,
          contentType: optimized.file.type,
        };
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') throw error;
        const retryable = (error as Error & { retryable?: boolean }).retryable;
        if (!retryable || attempt === 3) throw error;
        await new Promise((resolve) => setTimeout(resolve, 400 * (2 ** attempt)));
      }
    }
    throw new Error('Upload failed after multiple attempts.');
  })();

  activeUploads.set(path, work);
  try {
    return await work;
  } finally {
    activeUploads.delete(path);
  }
}
