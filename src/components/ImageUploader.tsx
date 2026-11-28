import { useEffect, useRef, useState, type DragEvent } from 'react';
import { ImagePlus, Link2, LoaderCircle, Trash2, Upload } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { uploadWebsiteImage, type ImageCategory } from '@/lib/storage';

type ImageUploaderProps = {
  value: string;
  onChange: (url: string) => void;
  label?: string;
  compact?: boolean;
  category?: ImageCategory;
  onUploadingChange?: (uploading: boolean) => void;
  onUploadComplete?: (url: string) => Promise<void>;
};

export function ImageUploader({
  value,
  onChange,
  label = 'Image',
  compact = false,
  category = 'other-website',
  onUploadingChange,
  onUploadComplete,
}: ImageUploaderProps) {
  const { isAdmin } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [urlDraft, setUrlDraft] = useState('');
  const [uploading, setUploading] = useState(false);
  const [validatingUrl, setValidatingUrl] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<'optimizing' | 'uploading' | 'saving'>('optimizing');
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(0);
  const [previewUrl, setPreviewUrl] = useState('');
  const [sizeInfo, setSizeInfo] = useState('');

  useEffect(() => () => {
    if (previewUrl.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const uploadFile = async (file: File) => {
    setError('');
    if (!isAdmin) {
      setError('Only administrators can upload website images.');
      return;
    }
    if (uploading || validatingUrl) return;
    setProgress(0);
    setUploadStatus('optimizing');
    setSizeInfo('');
    const localPreview = URL.createObjectURL(file);
    setPreviewUrl(localPreview);
    setUploading(true);
    onUploadingChange?.(true);
    try {
      const uploaded = await uploadWebsiteImage(file, category, setProgress, undefined, setUploadStatus);
      if (onUploadComplete) {
        setUploadStatus('saving');
        await onUploadComplete(uploaded.url);
      }
      onChange(uploaded.url);
      setSizeInfo(
        `${(uploaded.originalSize / 1024 / 1024).toFixed(2)} MB → ${(uploaded.optimizedSize / 1024 / 1024).toFixed(2)} MB`
      );
      setPreviewUrl('');
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'The image could not be uploaded.');
      setPreviewUrl('');
    } finally {
      setUploading(false);
      onUploadingChange?.(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) void uploadFile(file);
  };

  const applyUrl = async () => {
    const url = urlDraft.trim();
    if (!url) return;
    try {
      const parsed = new URL(url);
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error();
      setValidatingUrl(true);
      onUploadingChange?.(true);
      await new Promise<void>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve();
        image.onerror = () => reject(new Error('The image URL could not be loaded.'));
        image.src = url;
      });
      onChange(url);
      setUrlDraft('');
      setError('');
    } catch (urlError) {
      setError(urlError instanceof Error && urlError.message === 'The image URL could not be loaded.'
        ? urlError.message
        : 'Enter a valid http or https image URL.');
    } finally {
      setValidatingUrl(false);
      onUploadingChange?.(false);
    }
  };

  return (
    <div className="space-y-2">
      <p className="text-xs text-gray-500 uppercase tracking-wider">{label}</p>
      <div
        className={`border border-dashed transition-colors ${
          dragging ? 'border-gray-900 bg-gray-50' : 'border-gray-300'
        } ${compact ? 'p-3' : 'p-4'}`}
        onDragEnter={(event) => { event.preventDefault(); setDragging(true); }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
      >
        {previewUrl || value ? (
          <div className="mb-3">
          <img
            src={previewUrl || value}
            alt=""
            className={`w-full ${compact ? 'h-28' : 'h-44'} object-cover bg-gray-100`}
            loading="lazy"
            onError={() => {
              if (!previewUrl && value) setError('This image URL could not be loaded. Upload a replacement or enter a working URL.');
            }}
          />
          </div>
        ) : (
          <div className={`flex items-center justify-center text-gray-400 ${compact ? 'h-28' : 'h-44'} bg-gray-50`}>
            <ImagePlus size={28} strokeWidth={1.25} />
          </div>
        )}

        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void uploadFile(file);
            event.target.value = '';
          }}
        />

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={uploading || validatingUrl}
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center gap-2 border border-gray-300 px-3 py-2 text-sm hover:border-gray-900 disabled:opacity-50"
          >
            {uploading ? <LoaderCircle size={15} className="animate-spin" /> : <Upload size={15} />}
            {uploading ? `${uploadStatus === 'optimizing' ? 'Optimizing' : 'Uploading'}...` : value ? 'Replace image' : 'Choose image'}
          </button>
          {value && (
            <button
              type="button"
              onClick={() => onChange('')}
              className="inline-flex items-center gap-2 px-3 py-2 text-sm text-red-600 hover:bg-red-50"
            >
              <Trash2 size={15} />
              Remove
            </button>
          )}
        </div>

        {uploading && (
          <div className="mt-3" aria-live="polite">
            <div className="mb-1 flex justify-between text-xs text-gray-500">
              <span>
                {uploadStatus === 'optimizing'
                  ? 'Optimizing image'
                  : uploadStatus === 'saving'
                    ? 'Saving website settings'
                    : 'Uploading image'}
              </span>
              <span>{progress}%</span>
            </div>
            <progress
              value={progress}
              max="100"
              className="h-2 w-full accent-gray-900"
            />
          </div>
        )}
        {sizeInfo && (
          <p className="mt-2 text-xs text-gray-500" role="status">
            Uploaded and optimized: {sizeInfo}.
            {onUploadComplete ? ' Website settings saved.' : ' Save this form to publish the change.'}
          </p>
        )}

        <div className="mt-3 flex gap-2">
          <div className="relative flex-1">
            <Link2 size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="url"
              value={urlDraft}
              onChange={(event) => setUrlDraft(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void applyUrl(); } }}
              placeholder="Paste image URL"
              className="w-full border border-gray-300 py-2 pl-9 pr-3 text-sm outline-none focus:border-gray-900"
            />
          </div>
          <button type="button" onClick={() => void applyUrl()} disabled={uploading || validatingUrl} className="border border-gray-300 px-3 text-sm hover:border-gray-900 disabled:opacity-50">
            {validatingUrl ? 'Checking...' : 'Apply'}
          </button>
        </div>
      </div>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
    </div>
  );
}
