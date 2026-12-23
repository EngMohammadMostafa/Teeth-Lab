import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { env } from '../config/env.js';

export interface Storage {
  /** Moves a temporary upload into permanent storage and returns its key. */
  save(tmpPath: string, folder: string, originalName: string, mimeType: string): Promise<string>;
  read(key: string): Promise<Readable>;
  remove(key: string): Promise<void>;
}

const newKey = (folder: string, originalName: string) =>
  `${folder}/${randomUUID()}${path.extname(originalName).toLowerCase()}`;

class LocalStorage implements Storage {
  constructor(private readonly root: string) {}

  private resolve(key: string) {
    const full = path.resolve(this.root, key);
    if (!full.startsWith(this.root + path.sep)) throw new Error('Invalid storage key');
    return full;
  }

  async save(tmpPath: string, folder: string, originalName: string) {
    const key = newKey(folder, originalName);
    const target = this.resolve(key);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.copyFile(tmpPath, target);
    await fsp.rm(tmpPath, { force: true });
    return key;
  }

  async read(key: string) {
    const full = this.resolve(key);
    await fsp.access(full);
    return fs.createReadStream(full);
  }

  async remove(key: string) {
    await fsp.rm(this.resolve(key), { force: true });
  }
}

/** S3 (or S3-compatible) driver. Enable with STORAGE_DRIVER=s3 after `npm i @aws-sdk/client-s3`. */
class S3Storage implements Storage {
  private sdk?: Promise<{ client: any; mod: any }>;

  private load() {
    const moduleName = '@aws-sdk/client-s3';
    this.sdk ??= import(moduleName).then((mod: any) => ({
      mod,
      client: new mod.S3Client({
        region: env.S3_REGION,
        endpoint: env.S3_ENDPOINT,
        forcePathStyle: Boolean(env.S3_ENDPOINT),
      }),
    }));
    return this.sdk;
  }

  async save(tmpPath: string, folder: string, originalName: string, mimeType: string) {
    const { client, mod } = await this.load();
    const key = newKey(folder, originalName);
    const { size } = await fsp.stat(tmpPath);
    await client.send(new mod.PutObjectCommand({
      Bucket: env.S3_BUCKET,
      Key: key,
      Body: fs.createReadStream(tmpPath),
      ContentLength: size,
      ContentType: mimeType,
    }));
    await fsp.rm(tmpPath, { force: true });
    return key;
  }

  async read(key: string) {
    const { client, mod } = await this.load();
    const out = await client.send(new mod.GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
    return out.Body as Readable;
  }

  async remove(key: string) {
    const { client, mod } = await this.load();
    await client.send(new mod.DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
  }
}

export const storage: Storage =
  env.STORAGE_DRIVER === 's3' ? new S3Storage() : new LocalStorage(env.uploadDir);
