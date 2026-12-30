'use client';

import { useRef, useState } from 'react';

const LIMIT = 150 * 1024;

const load = (file: File) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });

/** Shrinks a photo in the browser, so what is sent and stored stays small. */
async function shrink(file: File): Promise<string> {
  const img = await load(file);
  try {
    for (const [side, quality] of [[1200, 0.8], [1000, 0.72], [800, 0.65], [600, 0.55], [400, 0.5]]) {
      const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const c = canvas.getContext('2d')!;
      let url = '';
      for (const type of ['image/webp', 'image/jpeg']) {
        c.clearRect(0, 0, canvas.width, canvas.height);
        if (type === 'image/jpeg') {
          c.fillStyle = '#fff';
          c.fillRect(0, 0, canvas.width, canvas.height);
        }
        c.drawImage(img, 0, 0, canvas.width, canvas.height);
        url = canvas.toDataURL(type, quality);
        // A browser that cannot write WebP answers with a PNG.
        if (url.startsWith(`data:${type}`)) break;
      }
      if ((url.length * 3) / 4 < LIMIT) return url;
    }
  } finally {
    URL.revokeObjectURL(img.src);
  }
  throw new Error('too big');
}

/** Upload a product photo, or point at one that is already online. */
export function PhotoField({ initial }: { initial: string }) {
  const [url, setUrl] = useState(initial);
  const [photo, setPhoto] = useState('');
  const [error, setError] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const shown = photo || url;

  return (
    <div>
      <span className="label">Photo</span>
      <input type="hidden" name="photo" value={photo} />
      <input
        ref={file}
        type="file"
        accept="image/*"
        aria-label="Upload a product photo"
        className="sr-only"
        tabIndex={-1}
        onChange={async (e) => {
          const chosen = e.target.files?.[0];
          e.target.value = '';
          if (!chosen) return;
          setError('');
          try {
            setPhoto(await shrink(chosen));
          } catch {
            setError('That photo could not be read. Try a JPG or PNG.');
          }
        }}
      />
      <div className="flex items-center gap-3">
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element -- the store's own photo
          <img src={shown} alt="" className="h-20 w-20 shrink-0 rounded-xl border border-white/10 object-cover" />
        ) : null}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-ghost" onClick={() => file.current?.click()}>
            {shown ? 'Change photo' : 'Upload a photo'}
          </button>
          {shown ? (
            <button
              type="button"
              className="btn-ghost"
              onClick={() => {
                setPhoto('');
                setUrl('');
              }}
            >
              Remove
            </button>
          ) : null}
        </div>
      </div>
      {error ? <p role="alert" className="mt-2 text-xs text-red-300">{error}</p> : null}
      <label className="mt-3 block text-xs text-ink-300" htmlFor="imageUrl">
        Or the web address of a photo
      </label>
      <input
        id="imageUrl"
        name="imageUrl"
        type="url"
        value={url}
        onChange={(e) => {
          setUrl(e.target.value);
          setPhoto('');
        }}
        className="input mt-1"
        placeholder="https://…"
      />
    </div>
  );
}
