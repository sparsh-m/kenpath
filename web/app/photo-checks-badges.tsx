import type { PhotoCheckSummary } from '@/lib/photo-checks';

export type PhotoCheckLabels = Record<
  | 'captureSourceCamera'
  | 'captureSourceFile'
  | 'captureDistanceMetres'
  | 'c2paPresentTag'
  | 'exifDeviceLabel'
  | 'photoFlag_reused_photo'
  | 'photoFlag_location_mismatch'
  | 'photoFlag_ai_or_edited_marker'
  | 'photoFlag_c2pa_ai_claim'
  | 'reusedFromLabel'
  | 'duplicateInBatch',
  string
>;

export function PhotoAuthenticityMeta({
  photo,
  labels,
}: {
  photo: PhotoCheckSummary;
  labels: PhotoCheckLabels;
}) {
  const flags = Array.isArray(photo.ai_authenticity_flags) ? photo.ai_authenticity_flags : [];
  const hasMismatch = flags.some((f) => f.code === 'location_mismatch');
  const exif = photo.exif_meta;
  const deviceParts = [exif?.make, exif?.model].filter(Boolean).join(' ');

  return (
    <div className="space-y-1 text-xs">
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={`rounded-full px-2 py-0.5 ${
            photo.capture_source === 'in_app_camera'
              ? 'bg-emerald-100 text-emerald-900'
              : 'bg-slate-100 text-slate-700'
          }`}
        >
          {photo.capture_source === 'in_app_camera' ? labels.captureSourceCamera : labels.captureSourceFile}
        </span>

        {photo.capture_distance_m !== null && (
          <span
            className={`rounded-full px-2 py-0.5 ${
              hasMismatch ? 'bg-red-100 font-semibold text-red-800' : 'bg-slate-100 text-slate-700'
            }`}
          >
            {labels.captureDistanceMetres.replace('{n}', String(Math.round(photo.capture_distance_m)))}
          </span>
        )}

        {photo.c2pa_present && (
          <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-indigo-900">{labels.c2paPresentTag}</span>
        )}

        {deviceParts && (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">
            {labels.exifDeviceLabel}: {deviceParts}
          </span>
        )}
      </div>

      {flags.length > 0 && (
        <ul className="space-y-1">
          {flags.map((f, idx) => {
            const key = `photoFlag_${f.code}` as keyof PhotoCheckLabels;
            const label = labels[key] ?? f.code;
            const detailText =
              f.code === 'reused_photo' && f.detail === 'duplicate_in_batch'
                ? labels.duplicateInBatch
                : f.detail;
            const extra =
              f.code === 'reused_photo' && photo.reused_from_tracking
                ? ` (${labels.reusedFromLabel}: ${photo.reused_from_tracking})`
                : detailText
                  ? ` (${detailText})`
                  : '';
            return (
              <li
                key={`${f.code}-${idx}`}
                className="rounded border border-red-300 bg-red-50 px-2 py-1 font-medium text-red-900"
              >
                {label}
                {extra}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
