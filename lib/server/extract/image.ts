import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";

/**
 * image.ts - the image reader (2026-12-09 cleanup).
 *
 * Carved out of the old ffmpeg.ts when the audio/video decode workers left:
 * the browser cannot decode every container (tif/heic/avif/ico/…), so the
 * server reads those from a path on disk. libvips (sharp) decodes animated
 * GIF/WebP and multi-page TIFF with correct per-frame pixels; HEVC-in-HEIF
 * goes through the wasm libheif build (heic-decode). No FFmpeg process is
 * spawned — the media decoders are gone.
 */

/** Scratch space for decode jobs — always inside the codebase. */
const TMP_DIR = path.join(process.cwd(), ".data", "tmp");

/** Images are downscaled to this before they reach the model. */
const MAX_IMAGE_SIDE = 1280;

/** Multi-page/animated decode cap — a 500-frame GIF is not worth 500 images. */
const MAX_IMAGE_PAGES = 8;

export interface ImageDecode {
  dataUrl: string;
  /**
   * Extra pages/frames beyond the first. For images the `at` value is the
   * 1-based PAGE NUMBER, NOT seconds — do not read it as a timestamp. When the
   * cap bites, `at` values are spread (F67: the LAST page is always kept).
   */
  frames?: { dataUrl: string; at: number }[];
  /** TRUE page/frame count of the file when the decoder can declare it. */
  pages: number;
  /**
   * F68: pixel dimensions of the PRIMARY (first) image as the file declares
   * them — the container/decoded source, NEVER the downscaled delivery raster
   * (a 1080×4000 portrait ships ≤1280 but is still 1080×4000) and never a
   * thumbnail. The answer path quotes these verbatim so "what are the pixel
   * dimensions?" is a fact, not a vision estimate (fr-I4 said 1250×612 of a
   * 1280×720 HEIC).
   */
  width?: number;
  height?: number;
}

function tmpName(ext: string): string {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  return path.join(TMP_DIR, "m_" + randomBytes(6).toString("hex") + ext);
}

function toDataUrl(png: Buffer): string {
  return "data:image/png;base64," + png.toString("base64");
}

/**
 * F67: which page indices the cap keeps. Taking the FIRST `cap` pages hid the
 * end of every long animation (the live fr-I3 GIF has 24 frames — the last
 * frame's fact was undeliverable). An evenly spread subset ALWAYS includes the
 * first AND the last page, and every kept page carries its true 1-based
 * position, so "page N" / "the last frame" stay addressable.
 */
function pagePicks(n: number, cap: number): number[] {
  if (n <= cap) return Array.from({ length: n }, (_, i) => i);
  const idx = new Set<number>([0, n - 1]);
  for (let k = 1; k < cap - 1; k++) idx.add(Math.round((k * (n - 1)) / (cap - 1)));
  return [...idx].sort((a, b) => a - b);
}

/**
 * libvips (sharp) page decode — the F78-B primary image decoder.
 *
 * Measured against the audit fixtures (2026-11-21): libvips decodes animated
 * gif / animated webp / multi-page tiff with correct per-frame/page pixels,
 * caps, page ids and an honest page count. Returns null when libvips cannot
 * read the container at all — the caller falls through to the wasm HEIF
 * decoder.
 */
async function decodePagesWithSharp(
  src: string,
  maxPages: number,
  signal?: AbortSignal,
): Promise<{ pages: Buffer[]; idxs: number[]; declared: number; width?: number; height?: number } | null> {
  let sharp: any;
  try {
    const mod: any = await import("sharp");
    sharp = mod.default ?? mod;
  } catch {
    return null; // native binding absent
  }
  try {
    const meta = await sharp(src).metadata();
    const declared = Math.max(1, meta.pages ?? 1);
    const pages: Buffer[] = [];
    const idxs: number[] = [];
    for (const i of pagePicks(declared, maxPages)) {
      if (signal?.aborted) break;
      try {
        const png = await sharp(src, { page: i })
          .resize({ width: MAX_IMAGE_SIDE, height: MAX_IMAGE_SIDE, fit: "inside", withoutEnlargement: true })
          .flatten({ background: "#ffffff" })
          .png()
          .toBuffer();
        pages.push(png);
        idxs.push(i);
      } catch {
        break; // page N undecodable — keep what came before it
      }
    }
    return pages.length
      ? { pages, idxs, declared, width: meta.width, height: meta.height }
      : null;
  } catch {
    return null; // container not readable by libvips
  }
}

/**
 * HEVC-in-HEIF (real phone HEIC/HEIF): the vendored libheif has no libde265
 * plugin, so libvips reads the container's metadata but not the pixels. The
 * wasm libheif build (heic-decode) ships the HEVC decoder and decodes every
 * image in the container. ABGR planes are rasterised to PNG through sharp.
 */
async function decodePagesWithHeic(
  src: string,
  maxPages: number,
): Promise<{ pages: Buffer[]; idxs: number[]; declared: number; width?: number; height?: number } | null> {
  let decode: any;
  try {
    const mod: any = await import("heic-decode");
    decode = mod.default ?? mod;
  } catch {
    return null;
  }
  let buf: Buffer;
  try {
    buf = fs.readFileSync(src);
  } catch {
    return null;
  }
  try {
    // decode.all() returns LAZY handles {width, height, decode()} — the
    // pixels only exist after per-image decode(); the array carries dispose()
    // to free the wasm decoder. Reading .data directly yields undefined.
    const imgs: any = await decode.all({ buffer: buf });
    if (!imgs.length) return null;
    try {
      const sharpMod: any = await import("sharp");
      const s = sharpMod.default ?? sharpMod;
      const pages: Buffer[] = [];
      const idxs: number[] = [];
      let dims: { width: number; height: number } | undefined;
      for (const i of pagePicks(imgs.length, maxPages)) {
        const { width, height, data } = await imgs[i].decode();
        dims ??= { width, height }; // F68: the primary image's decoded raster
        pages.push(
          await s(Buffer.from(data.buffer, data.byteOffset, data.byteLength), {
            raw: { width, height, channels: 4 },
          })
            .resize({ width: MAX_IMAGE_SIDE, height: MAX_IMAGE_SIDE, fit: "inside", withoutEnlargement: true })
            .flatten({ background: "#ffffff" })
            .png()
            .toBuffer(),
        );
        idxs.push(i);
      }
      return { pages, idxs, declared: imgs.length, ...dims };
    } finally {
      try { imgs.dispose?.(); } catch { /* wasm free is best-effort */ }
    }
  } catch {
    return null; // not a HEIF container, or the wasm decoder refused it
  }
}

function pagesToDecode(
  pages: Buffer[],
  idxs: number[],
  declared: number,
  dims?: { width?: number; height?: number },
): ImageDecode {
  const [first, ...rest] = pages;
  // `at` is the page's TRUE 1-based position — spread subsets stay addressable.
  const frames = rest.map((p, i) => ({ dataUrl: toDataUrl(p), at: idxs[i + 1] + 1 }));
  return {
    dataUrl: toDataUrl(first),
    ...(frames.length ? { frames } : {}),
    pages: declared,
    ...(dims?.width && dims?.height ? { width: dims.width, height: dims.height } : {}),
  };
}

/**
 * ICO/CUR without FFmpeg: the container is a directory of size-variant images,
 * each stored as an embedded PNG blob or a raw DIB. libvips refuses the
 * container, so the reader parses the directory itself: the entry with the
 * LARGEST pixel area is the primary image (never a thumbnail). An embedded PNG
 * ships whole; a DIB gets the 14-byte "BM" file header so sharp's BMP reader
 * accepts it. Sizes declared 0 mean 256 (the ICO convention).
 */
async function decodeIco(src: string): Promise<ImageDecode | null> {
  let buf: Buffer;
  try {
    buf = fs.readFileSync(src);
  } catch {
    return null;
  }
  if (buf.length < 6 || buf.readUInt16LE(0) !== 0) return null; // reserved
  const type = buf.readUInt16LE(2);
  if (type !== 0 && type !== 1 && type !== 2) return null; // icon | cursor
  const count = buf.readUInt16LE(4);
  if (!count || buf.length < 6 + count * 16) return null;
  let best = -1;
  let bestArea = -1;
  for (let i = 0; i < count; i++) {
    const off = 6 + i * 16;
    const w = buf.readUInt8(off) || 256;
    const h = buf.readUInt8(off + 1) || 256;
    const bytes = buf.readUInt32LE(off + 8);
    const imgOff = buf.readUInt32LE(off + 12);
    if (imgOff + bytes > buf.length) continue;
    const area = w * h;
    if (area > bestArea) { bestArea = area; best = i; }
  }
  if (best < 0) return null;
  const off = 6 + best * 16;
  const w = buf.readUInt8(off) || 256;
  const h = buf.readUInt8(off + 1) || 256;
  const bytes = buf.readUInt32LE(off + 8);
  const imgOff = buf.readUInt32LE(off + 12);
  const data = buf.subarray(imgOff, imgOff + bytes);
  if (data.length > 8 && data.readUInt32BE(0) === 0x89504e47) {
    return { dataUrl: "data:image/png;base64," + data.toString("base64"), pages: 1, width: w, height: h };
  }
  // Raw DIB (BITMAPINFOHEADER): prepend the BMP file header so libvips reads it.
  if (data.length >= 4 && data.readUInt32LE(0) === 40) {
    const file = Buffer.concat([Buffer.from([0x42, 0x4d, 0x36, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x36, 0x00, 0x00, 0x00]), data]);
    const tmp = tmpName(".bmp");
    try {
      fs.writeFileSync(tmp, file);
      const png = await sharpPng(tmp);
      return png ? { dataUrl: toDataUrl(png), pages: 1, width: w, height: h } : null;
    } finally {
      try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
    }
  }
  return null;
}

/** One PNG raster of a readable file (no page selection). */
async function sharpPng(src: string): Promise<Buffer | null> {
  try {
    const mod: any = await import("sharp");
    const s = mod.default ?? mod;
    return await s(src)
      .resize({ width: MAX_IMAGE_SIDE, height: MAX_IMAGE_SIDE, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .png()
      .toBuffer();
  } catch {
    return null;
  }
}

/**
 * Decode an image the browser could not (tif/heic/avif/ico/…) to a PNG data
 * URL. Reads from a path on disk — the upload never round-trips through memory.
 *
 * I07: the old `-frames:v 1` threw away EVERY page after the first —
 * multi-page TIFFs (scanned documents!) and animated GIF/APNG reached the
 * model as a single frame with no announcement. Every page now comes back as
 * extra frames (bounded by MAX_IMAGE_PAGES; `pages` reports how many decoded,
 * so hitting the cap is visible rather than silent).
 *
 * F78-B decoder order: libvips first (correct animated-gif/animated-webp/
 * multi-page-tiff pixels), then the wasm HEIF decoder for HEVC pixels.
 */
export async function imageToDataUrlFromPath(
  src: string,
  opts: { signal?: AbortSignal } = {},
): Promise<ImageDecode> {
  const sharpPages = await decodePagesWithSharp(src, MAX_IMAGE_PAGES, opts.signal);
  if (sharpPages)
    return pagesToDecode(sharpPages.pages, sharpPages.idxs, sharpPages.declared, sharpPages);
  const heicPages = await decodePagesWithHeic(src, MAX_IMAGE_PAGES);
  if (heicPages)
    return pagesToDecode(heicPages.pages, heicPages.idxs, heicPages.declared, heicPages);
  const ico = await decodeIco(src);
  if (ico) return ico;
  throw new Error("Could not decode this image");
}

/** Buffer convenience wrapper (tests, small callers). */
export async function imageToDataUrl(buf: Buffer, ext: string): Promise<ImageDecode> {
  return (async () => {
    const src = tmpName("." + ext);
    try {
      fs.writeFileSync(src, buf);
      return await imageToDataUrlFromPath(src);
    } finally {
      try { fs.rmSync(src, { force: true }); } catch { /* ignore */ }
    }
  })();
}
