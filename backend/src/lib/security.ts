import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import type { UserRole } from '../db/enums.js';

export const hashPassword = (plain: string) => bcrypt.hash(plain, env.isTest ? 4 : 11);
export const verifyPassword = (plain: string, hash: string) => bcrypt.compare(plain, hash);
export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export const ACCESS_TTL_SECONDS = 3600;
export const REFRESH_TTL_DAYS = 7;

export interface AccessClaims {
  sub: string;
  role: UserRole;
  /** VERIFICATION: restricted session of a rejected applicant. */
  scope: 'FULL' | 'VERIFICATION';
}

export const signAccessToken = (userId: number, role: UserRole, scope: AccessClaims['scope']) =>
  jwt.sign({ role, scope }, env.JWT_ACCESS_SECRET, {
    subject: String(userId),
    expiresIn: ACCESS_TTL_SECONDS,
    algorithm: 'HS256',
  });

export const readAccessToken = (token: string) =>
  jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] }) as unknown as AccessClaims;

export const signRefreshToken = (userId: number) =>
  jwt.sign({}, env.JWT_REFRESH_SECRET, {
    subject: String(userId),
    jwtid: randomUUID(),
    expiresIn: `${REFRESH_TTL_DAYS}d`,
    algorithm: 'HS256',
  });

export const readRefreshToken = (token: string) =>
  jwt.verify(token, env.JWT_REFRESH_SECRET, { algorithms: ['HS256'] }) as { sub: string };

/** Short-lived signed URL used for verification documents (behaves like an S3 presigned URL). */
const fileSignature = (documentId: number, expires: number) =>
  createHmac('sha256', env.JWT_ACCESS_SECRET).update(`doc:${documentId}:${expires}`).digest('hex');

export function signedDocumentUrl(documentId: number) {
  const expires = Math.floor(Date.now() / 1000) + 15 * 60;
  return `/files/verification-documents/${documentId}?expires=${expires}&signature=${fileSignature(documentId, expires)}`;
}

export function isValidDocumentSignature(documentId: number, expires: number, signature: string) {
  if (!Number.isFinite(expires) || expires < Date.now() / 1000) return false;
  const expected = Buffer.from(fileSignature(documentId, expires));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
