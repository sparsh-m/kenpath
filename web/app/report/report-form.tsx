'use client';

import {
  startTransition,
  useActionState,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type DragEvent,
  type FormEvent,
} from 'react';
import { button, errorBox, field } from '../ui';
import { submitComplaint, type ReportState } from './actions';
import { LocationPicker, type PickedPlace } from './location-picker';

const MAX_PHOTOS = 3;
const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png']);

type Labels = ComponentProps<typeof LocationPicker>['labels'] &
  Record<
    | 'photos'
    | 'descriptionLabel'
    | 'submitComplaint'
    | 'submitting'
    | 'reportStepRequired'
    | 'reportStepOptional'
    | 'reportStepPhotosTitle'
    | 'reportStepLocationTitle'
    | 'reportStepDescTitle'
    | 'reportDropTitle'
    | 'reportDropHint'
    | 'reportTakePhoto'
    | 'reportFromGallery'
    | 'reportPhotoCount'
    | 'reportRemovePhoto'
    | 'reportDescPlaceholder'
    | 'reportQuickChipsLabel'
    | 'reportChipPothole'
    | 'reportChipGarbage'
    | 'reportChipStreetlight'
    | 'reportChipWaterLeak'
    | 'reportChipDrainage'
    | 'reportMissingPhoto'
    | 'reportMissingLocation'
    | NonNullable<ReportState['error']>,
    string
  >;

type SelectedPhoto = { file: File; url: string; id: string };

function StepHeader({
  step,
  title,
  badge,
  meta,
  optional = false,
}: {
  step: number;
  title: string;
  badge: string;
  meta?: string;
  optional?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-3">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">
          {step}
        </span>
        <h2 className="text-base font-semibold text-slate-900">{title}</h2>
        {meta && <span className="text-xs font-medium tabular-nums text-slate-600">{meta}</span>}
      </div>
      <span
        className={`shrink-0 rounded-full px-2 py-1 text-xs font-medium ${
          optional ? 'bg-slate-100 text-slate-600' : 'bg-slate-900/10 text-slate-800'
        }`}
      >
        {badge}
      </span>
    </div>
  );
}

export function ReportForm({ labels }: { labels: Labels }) {
  const [state, action, pending] = useActionState<ReportState, FormData>(submitComplaint, {});
  const [photos, setPhotos] = useState<SelectedPhoto[]>([]);
  const [photoError, setPhotoError] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [description, setDescription] = useState('');
  const [hasLocation, setHasLocation] = useState(false);

  const galleryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const photosRef = useRef<SelectedPhoto[]>([]);
  photosRef.current = photos;

  useEffect(() => {
    return () => {
      for (const p of photosRef.current) URL.revokeObjectURL(p.url);
    };
  }, []);

  const addFiles = useCallback((incoming: FileList | File[]) => {
    const list = Array.from(incoming);
    if (list.length === 0) return;

    const valid = list.filter((f) => ALLOWED_TYPES.has(f.type) && f.size > 0 && f.size <= MAX_BYTES);
    const hasInvalid = valid.length !== list.length;

    setPhotos((prev) => {
      const remaining = Math.max(0, MAX_PHOTOS - prev.length);
      const next = valid.slice(0, remaining).map((file, i) => ({
        file,
        url: URL.createObjectURL(file),
        id: `${file.name}-${file.lastModified}-${Date.now()}-${i}`,
      }));
      if (hasInvalid || valid.length > remaining) setPhotoError(true);
      else setPhotoError(false);
      return [...prev, ...next];
    });
  }, []);

  const removePhoto = useCallback((id: string) => {
    setPhotos((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.url);
      return prev.filter((p) => p.id !== id);
    });
    setPhotoError(false);
  }, []);

  const onDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setDragging(false);
      addFiles(event.dataTransfer.files);
    },
    [addFiles],
  );

  const onLocationChange = useCallback((place: PickedPlace | null) => {
    setHasLocation(Boolean(place));
  }, []);

  const appendChip = (text: string) => {
    setDescription((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return text;
      if (trimmed.toLowerCase().includes(text.toLowerCase())) return prev;
      return `${trimmed}, ${text}`.slice(0, 1000);
    });
  };

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (photos.length === 0) {
      setPhotoError(true);
      return;
    }
    const data = new FormData(event.currentTarget);
    data.delete('photos');
    for (const p of photos) data.append('photos', p.file);
    const bad = photos.length > MAX_PHOTOS || photos.some((p) => p.file.size > MAX_BYTES);
    setPhotoError(bad);
    if (!bad) startTransition(() => action(data));
  }

  const chips = [
    labels.reportChipPothole,
    labels.reportChipGarbage,
    labels.reportChipStreetlight,
    labels.reportChipWaterLeak,
    labels.reportChipDrainage,
  ];
  const error = photoError ? 'needPhoto' : state.error;
  const missing: string[] = [];
  if (photos.length === 0) missing.push(labels.reportMissingPhoto);
  if (!hasLocation) missing.push(labels.reportMissingLocation);

  return (
    <form action={action} onSubmit={send} className="mt-6 space-y-6">
      {/* Step 1: Photos */}
      <section className="space-y-3">
        <StepHeader
          step={1}
          title={labels.reportStepPhotosTitle}
          badge={labels.reportStepRequired}
          meta={labels.reportPhotoCount.replace('{n}', String(photos.length))}
        />

        <input
          ref={galleryRef}
          type="file"
          accept="image/jpeg,image/png"
          multiple
          className="sr-only"
          aria-label={labels.reportFromGallery}
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          ref={cameraRef}
          type="file"
          accept="image/jpeg,image/png"
          capture="environment"
          className="sr-only"
          aria-label={labels.reportTakePhoto}
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = '';
          }}
        />

        {photos.length < MAX_PHOTOS && (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={`rounded-xl border-2 border-dashed p-4 text-center transition sm:p-6 ${
              dragging ? 'border-slate-900 bg-slate-100' : 'border-slate-300 bg-slate-50/70'
            }`}
          >
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-white text-slate-700 shadow-sm ring-1 ring-slate-200">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-5 w-5" aria-hidden="true">
                <path d="M4 7a2 2 0 0 1 2-2h2l1.5-2h5L16 5h2a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7Z" />
                <circle cx="12" cy="12" r="3.5" />
              </svg>
            </div>
            <p className="mt-3 text-sm font-medium text-slate-900">{labels.reportDropTitle}</p>
            <p className="mt-1 text-xs text-slate-600">{labels.reportDropHint}</p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => cameraRef.current?.click()}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white transition hover:bg-slate-800"
              >
                {labels.reportTakePhoto}
              </button>
              <button
                type="button"
                onClick={() => galleryRef.current?.click()}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-900 transition hover:bg-slate-50"
              >
                {labels.reportFromGallery}
              </button>
            </div>
          </div>
        )}

        {photos.length > 0 && (
          <ul className="grid grid-cols-3 gap-3">
            {photos.map((p, idx) => (
              <li key={p.id} className="relative overflow-hidden rounded-xl bg-slate-100">
                {/* eslint-disable-next-line @next/next/no-img-element -- local object URL preview */}
                <img src={p.url} alt={`${labels.photos} ${idx + 1}`} className="h-24 w-full object-cover sm:h-28" />
                <button
                  type="button"
                  onClick={() => removePhoto(p.id)}
                  aria-label={labels.reportRemovePhoto.replace('{n}', String(idx + 1))}
                  className="absolute top-1 right-1 flex h-7 w-7 items-center justify-center rounded-full bg-slate-900/85 text-sm font-bold text-white shadow transition hover:bg-slate-900"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Step 2: Location */}
      <section className="space-y-3 border-t border-slate-200 pt-6">
        <StepHeader step={2} title={labels.reportStepLocationTitle} badge={labels.reportStepRequired} />
        <LocationPicker labels={labels} hideHeading onLocationChange={onLocationChange} />
      </section>

      {/* Step 3: Description */}
      <section className="space-y-3 border-t border-slate-200 pt-6">
        <StepHeader step={3} title={labels.reportStepDescTitle} badge={labels.reportStepOptional} optional />
        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-600">{labels.reportQuickChipsLabel}</p>
          <div className="flex flex-wrap gap-2">
            {chips.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => appendChip(chip)}
                className="inline-flex min-h-8 items-center rounded-full border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 transition hover:border-slate-900 hover:bg-slate-50"
              >
                + {chip}
              </button>
            ))}
          </div>
        </div>
        <label className="block text-sm font-medium text-slate-800">
          <span className="sr-only">{labels.descriptionLabel}</span>
          <textarea
            name="description"
            rows={3}
            maxLength={1000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={labels.reportDescPlaceholder}
            className={`${field} py-2 text-sm`}
          />
        </label>
      </section>

      {error && (
        <p role="alert" className={errorBox}>
          {labels[error]}
        </p>
      )}

      <div className="space-y-2 pt-2">
        <button disabled={pending || missing.length > 0} className={`${button} w-full`}>
          {pending ? labels.submitting : labels.submitComplaint}
        </button>
        {missing.length > 0 && !pending && (
          <p className="text-center text-xs text-slate-600">{missing.join(' · ')}</p>
        )}
      </div>
    </form>
  );
}
