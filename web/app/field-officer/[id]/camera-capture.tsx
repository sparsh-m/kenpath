'use client';

import { useEffect, useRef, useState } from 'react';
import { field, plainButton } from '../../ui';

export type CameraCaptureLabels = Record<
  | 'inputLabel'
  | 'openCamera'
  | 'captureFrame'
  | 'closeCamera'
  | 'cameraUnavailable'
  | 'gpsReady'
  | 'gpsUnavailable'
  | 'cameraCapturedTag'
  | 'fileFallbackTag'
  | 'removeSelectedPhoto',
  string
>;

type CapturedItem = {
  key: string;
  file: File;
  previewUrl: string;
  source: 'in_app_camera' | 'file_fallback';
  capturedAt: string;
  lng: number | null;
  lat: number | null;
  accuracyM: number | null;
};

type GpsFix = { lng: number | null; lat: number | null; accuracyM: number | null };

function requestGps(): Promise<GpsFix> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve({ lng: null, lat: null, accuracyM: null });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        resolve({
          lng: Number(coords.longitude.toFixed(6)),
          lat: Number(coords.latitude.toFixed(6)),
          accuracyM: Number.isFinite(coords.accuracy) ? Math.round(coords.accuracy) : null,
        });
      },
      () => resolve({ lng: null, lat: null, accuracyM: null }),
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 30_000 },
    );
  });
}

export function CameraCapture({
  maxPhotos,
  required = false,
  resetSignal = 0,
  syncSignal = 0,
  labels,
}: {
  maxPhotos: number;
  required?: boolean;
  resetSignal?: number;
  syncSignal?: number;
  labels: CameraCaptureLabels;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mountedRef = useRef(true);
  const capturingRef = useRef(false);

  const [items, setItems] = useState<CapturedItem[]>([]);
  const itemsRef = useRef<CapturedItem[]>([]);
  itemsRef.current = items;

  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'ready' | 'unavailable'>('idle');
  const gpsRef = useRef<GpsFix>({ lng: null, lat: null, accuracyM: null });

  function syncInputFiles(currentItems: CapturedItem[]) {
    if (!fileInputRef.current || typeof DataTransfer === 'undefined') return;
    const dt = new DataTransfer();
    for (const item of currentItems) dt.items.add(item.file);
    fileInputRef.current.files = dt.files;
  }

  function stopCamera() {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    if (mountedRef.current) setCameraOpen(false);
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) track.stop();
        streamRef.current = null;
      }
      for (const it of itemsRef.current) URL.revokeObjectURL(it.previewUrl);
    };
  }, []);

  useEffect(() => {
    if (resetSignal > 0) {
      setItems((prev) => {
        for (const it of prev) URL.revokeObjectURL(it.previewUrl);
        return [];
      });
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }, [resetSignal]);

  useEffect(() => {
    syncInputFiles(items);
  }, [items, syncSignal]);

  useEffect(() => {
    const el = fileInputRef.current;
    if (!el) return;
    const onNativeCancel = () => syncInputFiles(itemsRef.current);
    el.addEventListener('cancel', onNativeCancel);
    return () => el.removeEventListener('cancel', onNativeCancel);
  }, []);

  async function openCamera() {
    setCameraError(false);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(true);
      return;
    }
    try {
      const gpsPromise = requestGps().then((fix) => {
        if (!mountedRef.current) return fix;
        gpsRef.current = fix;
        setGpsStatus(fix.lng !== null && fix.lat !== null ? 'ready' : 'unavailable');
        return fix;
      });
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      if (!mountedRef.current) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (mountedRef.current && videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
      await gpsPromise;
    } catch {
      if (mountedRef.current) setCameraError(true);
      stopCamera();
    }
  }

  async function captureFrame() {
    const video = videoRef.current;
    if (!video || capturingRef.current || itemsRef.current.length >= maxPhotos) return;
    capturingRef.current = true;
    setCapturing(true);
    try {
      const width = video.videoWidth || 1280;
      const height = video.videoHeight || 720;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, width, height);

      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
      if (!blob || !mountedRef.current) return;

      const fix = gpsRef.current.lng !== null ? gpsRef.current : await requestGps();
      if (!mountedRef.current) return;
      gpsRef.current = fix;
      setGpsStatus(fix.lng !== null && fix.lat !== null ? 'ready' : 'unavailable');

      const nowIso = new Date().toISOString();
      const file = new File([blob], `camera-${Date.now()}.jpg`, { type: 'image/jpeg' });
      const previewUrl = URL.createObjectURL(blob);

      setItems((prev) => {
        if (prev.length >= maxPhotos) {
          URL.revokeObjectURL(previewUrl);
          return prev;
        }
        return [
          ...prev,
          {
            key: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
            file,
            previewUrl,
            source: 'in_app_camera',
            capturedAt: nowIso,
            lng: fix.lng,
            lat: fix.lat,
            accuracyM: fix.accuracyM,
          },
        ];
      });
    } finally {
      capturingRef.current = false;
      if (mountedRef.current) setCapturing(false);
    }
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const chosen = Array.from(e.target.files ?? []);
    if (chosen.length === 0) {
      // OS Cancel can clear input.files; restore existing items.
      syncInputFiles(itemsRef.current);
      return;
    }

    const nowIso = new Date().toISOString();
    setItems((prev) => {
      const room = Math.max(0, maxPhotos - prev.length);
      if (room === 0) return prev;
      const added: CapturedItem[] = chosen.slice(0, room).map((file, idx) => ({
        key: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2)}-${file.name}`,
        file,
        previewUrl: URL.createObjectURL(file),
        source: 'file_fallback',
        capturedAt: nowIso,
        lng: null,
        lat: null,
        accuracyM: null,
      }));
      return [...prev, ...added];
    });
  }

  function removeItem(key: string) {
    setItems((prev) => {
      const removed = prev.find((p) => p.key === key);
      if (removed) URL.revokeObjectURL(removed.previewUrl);
      return prev.filter((p) => p.key !== key);
    });
  }

  const serializedMeta = JSON.stringify(
    items.map((it) => ({
      source: it.source,
      capturedAt: it.capturedAt,
      lng: it.lng,
      lat: it.lat,
      accuracyM: it.accuracyM,
    })),
  );

  return (
    <div className="space-y-2">
      <label className="block">
        {labels.inputLabel}
        <input
          ref={fileInputRef}
          name="photos"
          type="file"
          accept="image/jpeg,image/png"
          capture="environment"
          multiple
          required={required && items.length === 0}
          onChange={handleFileSelect}
          className={`${field} py-2`}
        />
      </label>

      <input type="hidden" name="captureMeta" value={serializedMeta} />

      <div className="flex flex-wrap items-center gap-2">
        {!cameraOpen ? (
          <button
            type="button"
            onClick={openCamera}
            disabled={items.length >= maxPhotos}
            className={`${plainButton} text-sm disabled:opacity-50`}
          >
            {labels.openCamera}
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={captureFrame}
              disabled={capturing || items.length >= maxPhotos}
              className={`${plainButton} border-slate-900 bg-slate-900 text-sm text-white disabled:opacity-50`}
            >
              {labels.captureFrame}
            </button>
            <button type="button" onClick={stopCamera} className={`${plainButton} text-sm`}>
              {labels.closeCamera}
            </button>
          </>
        )}
        {gpsStatus === 'ready' && <span className="text-xs text-green-800">{labels.gpsReady}</span>}
        {gpsStatus === 'unavailable' && <span className="text-xs text-slate-600">{labels.gpsUnavailable}</span>}
      </div>

      {cameraError && <p className="text-xs text-amber-800">{labels.cameraUnavailable}</p>}

      {cameraOpen && (
        <div className="overflow-hidden rounded-lg border border-slate-300 bg-black">
          <video ref={videoRef} autoPlay playsInline muted className="max-h-72 w-full object-contain" />
        </div>
      )}

      {items.length > 0 && (
        <ul className="grid gap-2 sm:grid-cols-3">
          {items.map((it) => (
            <li key={it.key} className="space-y-1 rounded-md border border-slate-200 bg-slate-50 p-2 text-xs">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={it.previewUrl} alt={it.file.name} className="h-28 w-full rounded object-cover" />
              <p className="font-medium text-slate-700">
                {it.source === 'in_app_camera' ? labels.cameraCapturedTag : labels.fileFallbackTag}
              </p>
              <button
                type="button"
                onClick={() => removeItem(it.key)}
                className="w-full rounded border border-red-300 bg-white px-2 py-1 text-red-700"
              >
                {labels.removeSelectedPhoto}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
