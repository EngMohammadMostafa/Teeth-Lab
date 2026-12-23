import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { badRequest, type ErrorDetail } from './errors.js';

const MB = 1024 * 1024;

export interface UploadProfile {
  extensions: string[];
  maxBytes: number;
}

export const DOCUMENT_FILES: UploadProfile = { extensions: ['.pdf', '.jpg', '.jpeg', '.png'], maxBytes: 10 * MB };
export const MEDICAL_FILES: UploadProfile = {
  extensions: ['.stl', '.obj', '.ply', '.jpg', '.jpeg', '.png', '.pdf', '.dcm'],
  maxBytes: 100 * MB,
};
export const PHOTO_FILES: UploadProfile = { extensions: ['.jpg', '.jpeg', '.png', '.pdf'], maxBytes: 20 * MB };

export const MIME_BY_EXT: Record<string, string> = {
  '.stl': 'model/stl',
  '.obj': 'model/obj',
  '.ply': 'model/ply',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.pdf': 'application/pdf',
  '.dcm': 'application/dicom',
};

/** multer exposes names as latin1; restore Arabic and other UTF-8 names. */
function decodeName(name: string) {
  if ([...name].some((c) => c.charCodeAt(0) > 255)) return name;
  return Buffer.from(name, 'latin1').toString('utf8');
}

async function readChunk(file: string, length: number, position = 0) {
  const handle = await fsp.open(file, 'r');
  try {
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, position);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/** Content sniffing: a renamed executable must not pass as a scan or a licence. */
async function contentMatches(ext: string, file: string, size: number): Promise<boolean> {
  if (size === 0) return false;
  const head = await readChunk(file, 1024);
  const ascii = head.toString('latin1');
  switch (ext) {
    case '.pdf':
      return ascii.startsWith('%PDF-');
    case '.jpg':
    case '.jpeg':
      return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    case '.png':
      return head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    case '.ply':
      return ascii.startsWith('ply');
    case '.dcm':
      return (await readChunk(file, 4, 128)).toString('latin1') === 'DICM';
    case '.stl':
      if (head.length >= 84 && size === 84 + head.readUInt32LE(80) * 50) return true;
      return ascii.trimStart().startsWith('solid') && ascii.includes('facet');
    case '.obj':
      return !head.includes(0) && /^\s*(#|v |vn |vt |o |g |mtllib|usemtl)/m.test(ascii);
    default:
      return false;
  }
}

export interface UploadedFile {
  tmpPath: string;
  originalName: string;
  extension: string;
  mimeType: string;
  size: number;
}

export async function discard(files: UploadedFile[]) {
  await Promise.all(files.map((f) => fsp.rm(f.tmpPath, { force: true })));
}

/**
 * Accepts multipart files into the OS temp folder, validates type/size/content and
 * exposes them as `res.locals.files`. Temp files are removed when the response ends.
 */
export function upload(field: string, profile: UploadProfile, maxCount = 10) {
  const receive = multer({
    dest: os.tmpdir(),
    limits: { fileSize: profile.maxBytes, files: maxCount, fieldSize: 100_000, fields: 50 },
  }).array(field, maxCount);

  return (req: Request, res: Response, next: NextFunction) => {
    receive(req, res, async (error: unknown) => {
      const raw = (req.files as Express.Multer.File[] | undefined) ?? [];
      const files: UploadedFile[] = raw.map((f) => {
        const originalName = path.basename(decodeName(f.originalname));
        const extension = path.extname(originalName).toLowerCase();
        return {
          tmpPath: f.path,
          originalName,
          extension,
          mimeType: MIME_BY_EXT[extension] ?? 'application/octet-stream',
          size: f.size,
        };
      });
      res.locals.files = files;
      res.on('close', () => void discard(files));
      try {
        if (error instanceof multer.MulterError) {
          const message =
            error.code === 'LIMIT_FILE_SIZE'
              ? `حجم الملف يتجاوز الحد المسموح (${profile.maxBytes / MB} MB)`
              : error.code === 'LIMIT_UNEXPECTED_FILE'
                ? `حقل ملفات غير متوقع أو عدد الملفات يتجاوز ${maxCount}`
                : 'تعذر استلام الملفات';
          throw badRequest(message, [{ field, message }]);
        }
        if (error) throw error;
        const problems: ErrorDetail[] = [];
        for (const file of files) {
          if (!profile.extensions.includes(file.extension)) {
            problems.push({ field, message: `${file.originalName}: الصيغ المسموحة ${profile.extensions.join(', ')}` });
          } else if (!(await contentMatches(file.extension, file.tmpPath, file.size))) {
            problems.push({ field, message: `${file.originalName}: محتوى الملف لا يطابق صيغته أو أنه تالف` });
          }
        }
        if (problems.length) throw badRequest('ملفات غير صالحة', problems);
        next();
      } catch (e) {
        next(e);
      }
    });
  };
}

export const filesOf = (res: Response) => (res.locals.files as UploadedFile[] | undefined) ?? [];
