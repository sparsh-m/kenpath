// Pure-Node JPEG/PNG EXIF, XMP, C2PA, and editing-tool inspection + location & reuse checks (AI14, T8).
// Absence of EXIF or C2PA never triggers a flag on its own.
import { inflateSync } from 'node:zlib';
import type postgres from 'postgres';
import type { Photo } from '@/lib/photos';

export type CaptureSource = 'in_app_camera' | 'file_fallback';

export type CaptureMetaInput = {
  source: CaptureSource;
  capturedAt: string | null;
  lng: number | null;
  lat: number | null;
  accuracyM: number | null;
};

export type AuthenticityFlagCode =
  | 'reused_photo'
  | 'location_mismatch'
  | 'ai_or_edited_marker'
  | 'c2pa_ai_claim';

export type AuthenticityFlag = {
  code: AuthenticityFlagCode;
  detail?: string;
};

export type ExifMeta = {
  format: 'jpeg' | 'png';
  make?: string;
  model?: string;
  software?: string;
  dateTimeOriginal?: string;
  gps?: { lat: number; lng: number };
  xmpCreatorTool?: string;
  digitalSourceType?: string;
  markersFound: string[];
};

export type PhotoCheckResult = {
  captureSource: CaptureSource;
  capturedAt: Date | null;
  captureLng: number | null;
  captureLat: number | null;
  captureAccuracyM: number | null;
  captureDistanceM: number | null;
  exifMeta: ExifMeta | null;
  c2paPresent: boolean;
  flags: AuthenticityFlag[];
};

const EDIT_OR_AI_SOFTWARE_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /\badobe\s*photoshop\b|\bphotoshop\b/i, label: 'Adobe Photoshop' },
  { re: /\badobe\s*lightroom\b|\blightroom\b/i, label: 'Adobe Lightroom' },
  { re: /\badobe\s*firefly\b|\bfirefly\b/i, label: 'Adobe Firefly' },
  { re: /\bgimp\b/i, label: 'GIMP' },
  { re: /\bsnapseed\b/i, label: 'Snapseed' },
  { re: /\bpicsart\b/i, label: 'PicsArt' },
  { re: /\bcanva\b/i, label: 'Canva' },
  { re: /\baffinity\s*photo\b/i, label: 'Affinity Photo' },
  { re: /\bpixelmator\b/i, label: 'Pixelmator' },
  { re: /\bfacetune\b/i, label: 'Facetune' },
  { re: /\bremini\b/i, label: 'Remini' },
  { re: /\bmidjourney\b/i, label: 'Midjourney' },
  { re: /\bdall-?e\b/i, label: 'DALL-E' },
  { re: /\bstable\s*diffusion\b|\bautomatic1111\b|\bcomfyui\b/i, label: 'Stable Diffusion / ComfyUI' },
  { re: /\bimagen\b|\bgemini\b/i, label: 'AI image tool' },
  { re: /\bchatgpt\b|\bopenai\b/i, label: 'OpenAI' },
  { re: /\bideogram\b|\bleonardo\.ai\b/i, label: 'AI image generator' },
];

const C2PA_AI_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /trainedAlgorithmicMedia/i, label: 'trainedAlgorithmicMedia' },
  { re: /compositeWithTrainedAlgorithmicMedia/i, label: 'compositeWithTrainedAlgorithmicMedia' },
  { re: /c2pa\.ai_generative_training|c2pa\.ai_generated/i, label: 'c2pa.ai_generated' },
  { re: /compositeSynthetic/i, label: 'compositeSynthetic' },
];

const BASE_LOCATION_THRESHOLD_M = 250;
const MAX_TEXT_SCAN_BYTES = 256 * 1024;
const MAX_PNG_CHUNKS = 256;
const MAX_JPEG_SEGMENTS = 128;

function cleanAscii(raw: string, max = 160): string | undefined {
  const cleaned = raw.replace(/\0+$/g, '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').trim();
  return cleaned ? cleaned.slice(0, max) : undefined;
}

function readU16(buf: Buffer, off: number, le: boolean): number | null {
  if (off < 0 || off + 2 > buf.length) return null;
  return le ? buf.readUInt16LE(off) : buf.readUInt16BE(off);
}

function readU32(buf: Buffer, off: number, le: boolean): number | null {
  if (off < 0 || off + 4 > buf.length) return null;
  return le ? buf.readUInt32LE(off) : buf.readUInt32BE(off);
}

function readIfdString(tiff: Buffer, valOff: number, count: number, inlineOffset: number): string | undefined {
  if (count <= 0 || count > 4096) return undefined;
  const start = count <= 4 ? inlineOffset : valOff;
  if (start < 0 || start + count > tiff.length) return undefined;
  return cleanAscii(tiff.subarray(start, start + count).toString('latin1'));
}

function readGpsDms(tiff: Buffer, valOff: number, count: number, le: boolean): number | null {
  if (count !== 3 || valOff < 0 || valOff + 24 > tiff.length) return null;
  const parts: number[] = [];
  for (let i = 0; i < 3; i++) {
    const num = readU32(tiff, valOff + i * 8, le);
    const den = readU32(tiff, valOff + i * 8 + 4, le);
    if (num === null || den === null || den === 0) return null;
    parts.push(num / den);
  }
  const dec = parts[0] + parts[1] / 60 + parts[2] / 3600;
  return Number.isFinite(dec) ? dec : null;
}

type TiffParsed = {
  make?: string;
  model?: string;
  software?: string;
  dateTimeOriginal?: string;
  gps?: { lat: number; lng: number };
};

function parseTiffExif(tiff: Buffer): TiffParsed {
  if (tiff.length < 8) return {};
  const endian = tiff.subarray(0, 2).toString('ascii');
  const le = endian === 'II';
  if (!le && endian !== 'MM') return {};
  const magic = readU16(tiff, 2, le);
  const ifd0Off = readU32(tiff, 4, le);
  if (magic !== 42 || ifd0Off === null || ifd0Off >= tiff.length) return {};

  const result: TiffParsed = {};
  let exifIfdOff: number | null = null;
  let gpsIfdOff: number | null = null;

  const parseIfd = (off: number, cb: (tag: number, type: number, count: number, valOff: number, inlineOff: number) => void) => {
    const entries = readU16(tiff, off, le);
    if (entries === null || entries > 256) return;
    for (let i = 0; i < entries; i++) {
      const entryOff = off + 2 + i * 12;
      if (entryOff + 12 > tiff.length) break;
      const tag = readU16(tiff, entryOff, le);
      const type = readU16(tiff, entryOff + 2, le);
      const count = readU32(tiff, entryOff + 4, le);
      const valOff = readU32(tiff, entryOff + 8, le);
      if (tag === null || type === null || count === null || valOff === null) continue;
      cb(tag, type, count, valOff, entryOff + 8);
    }
  };

  parseIfd(ifd0Off, (tag, type, count, valOff, inlineOff) => {
    if (tag === 0x010f && type === 2) result.make = readIfdString(tiff, valOff, count, inlineOff);
    else if (tag === 0x0110 && type === 2) result.model = readIfdString(tiff, valOff, count, inlineOff);
    else if (tag === 0x0131 && type === 2) result.software = readIfdString(tiff, valOff, count, inlineOff);
    else if (tag === 0x8769) exifIfdOff = valOff;
    else if (tag === 0x8825) gpsIfdOff = valOff;
  });

  if (exifIfdOff !== null && exifIfdOff < tiff.length) {
    parseIfd(exifIfdOff, (tag, type, count, valOff, inlineOff) => {
      if (tag === 0x9003 && type === 2) {
        result.dateTimeOriginal = readIfdString(tiff, valOff, count, inlineOff);
      }
    });
  }

  if (gpsIfdOff !== null && gpsIfdOff < tiff.length) {
    let latRef: string | undefined;
    let lngRef: string | undefined;
    let latVal: number | null = null;
    let lngVal: number | null = null;
    parseIfd(gpsIfdOff, (tag, type, count, valOff, inlineOff) => {
      if (tag === 0x0001 && type === 2) latRef = readIfdString(tiff, valOff, count, inlineOff);
      else if (tag === 0x0002 && type === 5) latVal = readGpsDms(tiff, valOff, count, le);
      else if (tag === 0x0003 && type === 2) lngRef = readIfdString(tiff, valOff, count, inlineOff);
      else if (tag === 0x0004 && type === 5) lngVal = readGpsDms(tiff, valOff, count, le);
    });
    if (latVal !== null && lngVal !== null) {
      const lat = latRef?.toUpperCase() === 'S' ? -latVal : latVal;
      const lng = lngRef?.toUpperCase() === 'W' ? -lngVal : lngVal;
      if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        result.gps = { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
      }
    }
  }

  return result;
}

function scanTextForMarkers(
  text: string,
  meta: ExifMeta,
  textBlobs: string[],
  setC2pa: () => void,
  maxBytes: number,
): number {
  if (maxBytes <= 0) return 0;
  const sample = text.slice(0, maxBytes);
  textBlobs.push(sample);

  const creatorMatch =
    sample.match(/<xmp:CreatorTool>([^<]+)<\/xmp:CreatorTool>/i) ||
    sample.match(/xmp:CreatorTool="([^"]+)"/i);
  if (creatorMatch?.[1] && !meta.xmpCreatorTool) {
    meta.xmpCreatorTool = cleanAscii(creatorMatch[1]);
  }

  const softMatch =
    sample.match(/<tiff:Software>([^<]+)<\/tiff:Software>/i) ||
    sample.match(/tiff:Software="([^"]+)"/i);
  if (softMatch?.[1] && !meta.software) {
    meta.software = cleanAscii(softMatch[1]);
  }

  const dstMatch =
    sample.match(/<iptcExt:DigitalSourceType>([^<]+)<\/iptcExt:DigitalSourceType>/i) ||
    sample.match(/DigitalSourceType="([^"]+)"/i);
  if (dstMatch?.[1] && !meta.digitalSourceType) {
    meta.digitalSourceType = cleanAscii(dstMatch[1], 240);
  }

  if (/\bc2pa\b|urn:c2pa|c2pa\.manifest/i.test(sample)) {
    setC2pa();
  }
  return Math.max(0, maxBytes - Buffer.byteLength(sample, 'utf8'));
}

function inspectJpeg(buf: Buffer): { exifMeta: ExifMeta | null; c2paPresent: boolean; textBlobs: string[] } {
  const meta: ExifMeta = { format: 'jpeg', markersFound: [] };
  const textBlobs: string[] = [];
  let c2paPresent = false;
  let remainingTextBudget = MAX_TEXT_SCAN_BYTES;
  let pos = 2; // skip FF D8

  for (let seg = 0; seg < MAX_JPEG_SEGMENTS && pos + 2 <= buf.length; seg++) {
    while (pos < buf.length && buf[pos] === 0xff) pos++;
    if (pos >= buf.length) break;
    const marker = buf[pos++];

    if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (pos + 2 > buf.length) break;

    const len = buf.readUInt16BE(pos);
    if (len < 2 || pos + len > buf.length) break;
    const payload = buf.subarray(pos + 2, pos + len);
    pos += len;

    if (marker === 0xe1) {
      // APP1
      if (payload.subarray(0, 6).equals(Buffer.from('Exif\0\0'))) {
        meta.markersFound.push('EXIF');
        const parsed = parseTiffExif(payload.subarray(6));
        if (parsed.make) meta.make = parsed.make;
        if (parsed.model) meta.model = parsed.model;
        if (parsed.software) meta.software = parsed.software;
        if (parsed.dateTimeOriginal) meta.dateTimeOriginal = parsed.dateTimeOriginal;
        if (parsed.gps) meta.gps = parsed.gps;
      } else if (payload.subarray(0, 29).toString('ascii') === 'http://ns.adobe.com/xap/1.0/\0') {
        meta.markersFound.push('XMP');
        remainingTextBudget = scanTextForMarkers(
          payload.subarray(29).toString('utf8'),
          meta,
          textBlobs,
          () => {
            c2paPresent = true;
          },
          remainingTextBudget,
        );
      }
    } else if (marker === 0xeb) {
      // APP11 (JUMBF / C2PA)
      const str = payload.subarray(0, Math.min(payload.length, Math.max(0, remainingTextBudget))).toString('utf8');
      if (/jumb|c2pa/i.test(str)) {
        meta.markersFound.push('C2PA_JUMBF');
        c2paPresent = true;
        if (remainingTextBudget > 0) {
          textBlobs.push(str);
          remainingTextBudget = Math.max(0, remainingTextBudget - Buffer.byteLength(str, 'utf8'));
        }
      }
    } else if (marker === 0xed) {
      // APP13 (Photoshop IRB)
      if (payload.subarray(0, 14).toString('ascii') === 'Photoshop 3.0\0') {
        meta.markersFound.push('PHOTOSHOP_IRB');
        textBlobs.push('Adobe Photoshop IRB');
      }
    } else if (marker === 0xfe) {
      // COM comment
      meta.markersFound.push('COM');
      remainingTextBudget = scanTextForMarkers(
        payload.toString('utf8'),
        meta,
        textBlobs,
        () => {
          c2paPresent = true;
        },
        remainingTextBudget,
      );
    }
  }

  const hasInfo =
    meta.markersFound.length > 0 ||
    Boolean(meta.make || meta.model || meta.software || meta.dateTimeOriginal || meta.gps || meta.xmpCreatorTool || meta.digitalSourceType);

  return { exifMeta: hasInfo ? meta : null, c2paPresent, textBlobs };
}

function inspectPng(buf: Buffer): { exifMeta: ExifMeta | null; c2paPresent: boolean; textBlobs: string[] } {
  const meta: ExifMeta = { format: 'png', markersFound: [] };
  const textBlobs: string[] = [];
  let c2paPresent = false;
  let remainingTextBudget = MAX_TEXT_SCAN_BYTES;
  let pos = 8; // skip PNG signature

  for (let i = 0; i < MAX_PNG_CHUNKS && pos + 12 <= buf.length; i++) {
    const len = buf.readUInt32BE(pos);
    const type = buf.subarray(pos + 4, pos + 8).toString('ascii');
    const dataStart = pos + 8;
    const dataEnd = dataStart + len;
    if (len > buf.length || dataEnd + 4 > buf.length) break;
    const data = buf.subarray(dataStart, dataEnd);
    pos = dataEnd + 4;

    if (type === 'IEND') break;

    if (type === 'eXIf') {
      meta.markersFound.push('EXIF');
      const parsed = parseTiffExif(data);
      if (parsed.make) meta.make = parsed.make;
      if (parsed.model) meta.model = parsed.model;
      if (parsed.software) meta.software = parsed.software;
      if (parsed.dateTimeOriginal) meta.dateTimeOriginal = parsed.dateTimeOriginal;
      if (parsed.gps) meta.gps = parsed.gps;
    } else if (type === 'caBX' || type === 'jumb') {
      meta.markersFound.push('C2PA');
      c2paPresent = true;
      if (remainingTextBudget > 0) {
        const chunkText = data.subarray(0, Math.min(data.length, remainingTextBudget)).toString('utf8');
        textBlobs.push(chunkText);
        remainingTextBudget = Math.max(0, remainingTextBudget - Buffer.byteLength(chunkText, 'utf8'));
      }
    } else if (type === 'tEXt') {
      meta.markersFound.push('tEXt');
      const nul = data.indexOf(0);
      if (nul > 0 && remainingTextBudget > 0) {
        const key = data.subarray(0, nul).toString('latin1');
        const val = data.subarray(nul + 1, Math.min(data.length, nul + 1 + remainingTextBudget)).toString('utf8');
        if (/^software$/i.test(key) && !meta.software) meta.software = cleanAscii(val);
        remainingTextBudget = scanTextForMarkers(
          `${key}: ${val}`,
          meta,
          textBlobs,
          () => {
            c2paPresent = true;
          },
          remainingTextBudget,
        );
      }
    } else if (type === 'zTXt') {
      meta.markersFound.push('zTXt');
      const nul = data.indexOf(0);
      if (nul > 0 && nul + 2 <= data.length && data[nul + 1] === 0 && remainingTextBudget > 0) {
        const key = data.subarray(0, nul).toString('latin1');
        try {
          const val = inflateSync(data.subarray(nul + 2), { maxOutputLength: remainingTextBudget }).toString('utf8');
          if (/^software$/i.test(key) && !meta.software) meta.software = cleanAscii(val);
          remainingTextBudget = scanTextForMarkers(
            `${key}: ${val}`,
            meta,
            textBlobs,
            () => {
              c2paPresent = true;
            },
            remainingTextBudget,
          );
        } catch {
          // Ignore malformed or over-budget compressed metadata chunks.
        }
      }
    } else if (type === 'iTXt') {
      meta.markersFound.push('iTXt');
      const nul1 = data.indexOf(0);
      if (nul1 > 0 && nul1 + 3 < data.length && remainingTextBudget > 0) {
        const key = data.subarray(0, nul1).toString('utf8');
        const compFlag = data[nul1 + 1];
        const compMethod = data[nul1 + 2];
        const nul2 = data.indexOf(0, nul1 + 3);
        const nul3 = nul2 >= 0 ? data.indexOf(0, nul2 + 1) : -1;
        if (nul3 >= 0) {
          const rawVal = data.subarray(nul3 + 1);
          try {
            const val =
              compFlag === 1 && compMethod === 0
                ? inflateSync(rawVal, { maxOutputLength: remainingTextBudget }).toString('utf8')
                : rawVal.subarray(0, remainingTextBudget).toString('utf8');
            if (/^software$/i.test(key) && !meta.software) meta.software = cleanAscii(val);
            remainingTextBudget = scanTextForMarkers(
              `${key}: ${val}`,
              meta,
              textBlobs,
              () => {
                c2paPresent = true;
              },
              remainingTextBudget,
            );
          } catch {
            // Ignore malformed or over-budget compressed iTXt chunks.
          }
        }
      }
    }
  }

  const hasInfo =
    meta.markersFound.length > 0 ||
    Boolean(meta.make || meta.model || meta.software || meta.dateTimeOriginal || meta.gps || meta.xmpCreatorTool || meta.digitalSourceType);

  return { exifMeta: hasInfo ? meta : null, c2paPresent, textBlobs };
}

/** Computes WGS-84 great-circle distance in metres between two coordinates. */
export function haversineMetres(lng1: number, lat1: number, lng2: number, lat2: number): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function validCoord(lng: unknown, lat: unknown): { lng: number; lat: number } | null {
  if (typeof lng !== 'number' || typeof lat !== 'number') return null;
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  if (lng < -180 || lng > 180 || lat < -90 || lat > 90) return null;
  return { lng, lat };
}

/** Parses optional JSON `captureMeta` array submitted alongside `photos` FormData. */
export function parseCaptureMeta(form: FormData, photoCount: number): CaptureMetaInput[] {
  const empty = (): CaptureMetaInput => ({
    source: 'file_fallback',
    capturedAt: null,
    lng: null,
    lat: null,
    accuracyM: null,
  });

  const raw = form.get('captureMeta');
  if (typeof raw !== 'string' || !raw.trim()) {
    return Array.from({ length: photoCount }, empty);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return Array.from({ length: photoCount }, empty);
  }
  if (!Array.isArray(parsed)) {
    return Array.from({ length: photoCount }, empty);
  }

  return Array.from({ length: photoCount }, (_, idx) => {
    const item = parsed[idx];
    if (!item || typeof item !== 'object') return empty();
    const rec = item as Record<string, unknown>;
    const source: CaptureSource = rec.source === 'in_app_camera' ? 'in_app_camera' : 'file_fallback';
    const coords = validCoord(rec.lng, rec.lat);
    const accuracyRaw = typeof rec.accuracyM === 'number' && Number.isFinite(rec.accuracyM) && rec.accuracyM >= 0
      ? Math.round(Math.min(rec.accuracyM, 100_000))
      : null;
    let capturedAt: string | null = null;
    if (typeof rec.capturedAt === 'string' && rec.capturedAt.trim()) {
      const d = new Date(rec.capturedAt);
      if (!Number.isNaN(d.getTime())) capturedAt = d.toISOString();
    }
    return {
      source,
      capturedAt,
      lng: coords?.lng ?? null,
      lat: coords?.lat ?? null,
      accuracyM: coords ? accuracyRaw : null,
    };
  });
}

/**
 * Inspects a JPEG or PNG buffer for EXIF, XMP, C2PA, and editing/AI markers, and compares
 * capture/EXIF GPS location against the complaint location (`AI14`, `T8`).
 * Absence of EXIF or C2PA never triggers a flag.
 */
export function inspectPhotoBuffer(params: {
  data: Buffer;
  contentType: 'image/jpeg' | 'image/png';
  capture: CaptureMetaInput;
  complaintLocation: { lng: number; lat: number };
}): PhotoCheckResult {
  const { data, contentType, capture, complaintLocation } = params;
  const parsed = contentType === 'image/jpeg' ? inspectJpeg(data) : inspectPng(data);
  const { exifMeta, c2paPresent, textBlobs } = parsed;

  const flags: AuthenticityFlag[] = [];
  const seenCodes = new Set<AuthenticityFlagCode>();
  const addFlag = (code: AuthenticityFlagCode, detail?: string) => {
    if (seenCodes.has(code)) return;
    seenCodes.add(code);
    flags.push(detail ? { code, detail } : { code });
  };

  // Check editing or AI software markers in EXIF Software, XMP CreatorTool, or text chunks.
  const searchPool = [
    exifMeta?.software,
    exifMeta?.xmpCreatorTool,
    ...textBlobs,
  ].filter((x): x is string => Boolean(x));

  for (const text of searchPool) {
    for (const pat of EDIT_OR_AI_SOFTWARE_PATTERNS) {
      if (pat.re.test(text)) {
        addFlag('ai_or_edited_marker', pat.label);
        break;
      }
    }
  }

  // Check C2PA / IPTC DigitalSourceType AI claims.
  const c2paPool = [exifMeta?.digitalSourceType, ...textBlobs].filter((x): x is string => Boolean(x));
  for (const text of c2paPool) {
    for (const pat of C2PA_AI_PATTERNS) {
      if (pat.re.test(text)) {
        addFlag('c2pa_ai_claim', pat.label);
        break;
      }
    }
  }

  // Evaluate client capture GPS and embedded EXIF GPS independently so forged captureMeta cannot hide EXIF mismatch (D92).
  let clientDistM: number | null = null;
  if (capture.lng !== null && capture.lat !== null) {
    clientDistM = Math.round(
      haversineMetres(capture.lng, capture.lat, complaintLocation.lng, complaintLocation.lat),
    );
    const threshold = Math.max(BASE_LOCATION_THRESHOLD_M, (capture.accuracyM ?? 0) + 150);
    if (clientDistM > threshold) {
      addFlag('location_mismatch', `${clientDistM}m`);
    }
  }

  let exifDistM: number | null = null;
  if (exifMeta?.gps) {
    exifDistM = Math.round(
      haversineMetres(exifMeta.gps.lng, exifMeta.gps.lat, complaintLocation.lng, complaintLocation.lat),
    );
    if (exifDistM > BASE_LOCATION_THRESHOLD_M) {
      addFlag('location_mismatch', `EXIF ${exifDistM}m`);
    }
  }

  const captureDistanceM =
    clientDistM !== null && exifDistM !== null
      ? Math.max(clientDistM, exifDistM)
      : (clientDistM ?? exifDistM);

  return {
    captureSource: capture.source,
    capturedAt: capture.capturedAt ? new Date(capture.capturedAt) : null,
    captureLng: capture.lng,
    captureLat: capture.lat,
    captureAccuracyM: capture.accuracyM,
    captureDistanceM,
    exifMeta,
    c2paPresent,
    flags,
  };
}

export const HOLD_FLAG_CODES: readonly AuthenticityFlagCode[] = [
  'reused_photo',
  'location_mismatch',
  'ai_or_edited_marker',
  'c2pa_ai_claim',
];

export function hasHoldAuthenticityFlag(flags: AuthenticityFlag[]): boolean {
  return flags.some((f) => HOLD_FLAG_CODES.includes(f.code));
}

export type PhotoCheckSummary = {
  id: string;
  capture_source: CaptureSource;
  captured_at: Date | null;
  capture_distance_m: number | null;
  capture_accuracy_m: number | null;
  exif_meta: ExifMeta | null;
  c2pa_present: boolean;
  ai_authenticity_flags: AuthenticityFlag[];
  reused_from_photo_id: string | null;
  reused_from_tracking: string | null;
};

type ReusedMatch = { photoId: string; trackingNumber: string; kind: string };

/** Looks up earlier uploads sharing the same SHA-256 digest via `complaint_photos_sha256_idx`. */
export async function findReusedHashes(
  sql: postgres.Sql,
  photos: Pick<Photo, 'sha256'>[],
): Promise<Map<string, ReusedMatch>> {
  if (photos.length === 0) return new Map();
  const hexes = [...new Set(photos.map((p) => p.sha256.toString('hex')))];
  const rows = await sql<{ sha256_hex: string; id: string; tracking_number: string; kind: string }[]>`
    SELECT DISTINCT ON (p.sha256)
           encode(p.sha256, 'hex') AS sha256_hex,
           p.id::text AS id,
           c.tracking_number,
           p.kind::text AS kind
      FROM complaint_photos p
      JOIN complaints c ON c.id = p.complaint_id
     WHERE p.sha256 = ANY(ARRAY(SELECT decode(h, 'hex') FROM unnest(${hexes}::text[]) AS h))
     ORDER BY p.sha256, p.created_at ASC, p.id ASC`;
  return new Map(rows.map((r) => [r.sha256_hex, { photoId: r.id, trackingNumber: r.tracking_number, kind: r.kind }]));
}

/**
 * Checks SHA-256 reuse against existing DB rows and earlier photos in the same batch,
 * then inserts `complaint_photos` rows with all AI14 metadata and flags.
 */
export async function persistCheckedPhotos(
  sql: postgres.Sql,
  params: {
    complaintId: string;
    kind: 'inspection' | 'completion';
    inspectionId?: string | null;
    completionId?: string | null;
    uploadedBy: string;
    photos: Photo[];
    checks: PhotoCheckResult[];
  },
): Promise<AuthenticityFlag[][]> {
  const existingMap = await findReusedHashes(sql, params.photos);
  const batchSeen = new Map<string, { photoId: string }>();
  const finalFlagsPerPhoto: AuthenticityFlag[][] = [];

  for (let i = 0; i < params.photos.length; i++) {
    const p = params.photos[i];
    const check = params.checks[i];
    const hex = p.sha256.toString('hex');
    const existing = existingMap.get(hex);
    const sameBatch = existing ? undefined : batchSeen.get(hex);

    const flags: AuthenticityFlag[] = [...check.flags];
    let reusedFromId: string | null = null;
    if (existing) {
      reusedFromId = existing.photoId;
      if (!flags.some((f) => f.code === 'reused_photo')) {
        flags.push({ code: 'reused_photo', detail: `${existing.trackingNumber} (${existing.kind})` });
      }
    } else if (sameBatch) {
      reusedFromId = sameBatch.photoId;
      if (!flags.some((f) => f.code === 'reused_photo')) {
        flags.push({ code: 'reused_photo', detail: 'duplicate_in_batch' });
      }
    }

    const capturePoint =
      check.captureLng !== null && check.captureLat !== null
        ? sql`ST_SetSRID(ST_Point(${check.captureLng}, ${check.captureLat}), 4326)`
        : null;

    await sql`
      INSERT INTO complaint_photos (
        id, complaint_id, content_type, bytes, sha256, kind, inspection_id, completion_id, uploaded_by,
        capture_source, captured_at, capture_location, capture_accuracy_m, capture_distance_m,
        exif_meta, c2pa_present, ai_authenticity_flags, reused_from_photo_id
      )
      VALUES (
        ${p.id}, ${params.complaintId}, ${p.type}, ${p.data.length}, ${p.sha256},
        ${params.kind}::photo_kind, ${params.inspectionId ?? null}, ${params.completionId ?? null}, ${params.uploadedBy},
        ${check.captureSource}, ${check.capturedAt}, ${capturePoint}, ${check.captureAccuracyM}, ${check.captureDistanceM},
        ${check.exifMeta === null ? null : sql.json(check.exifMeta as unknown as postgres.JSONValue)},
        ${check.c2paPresent},
        ${sql.json(flags as unknown as postgres.JSONValue)},
        ${reusedFromId}
      )`;

    if (!existing && !sameBatch) {
      batchSeen.set(hex, { photoId: p.id });
    }
    finalFlagsPerPhoto.push(flags);
  }

  return finalFlagsPerPhoto;
}
