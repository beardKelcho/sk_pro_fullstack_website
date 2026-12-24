import type { Request, Response } from 'express';
import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import mongoose from 'mongoose';
import { isStaging } from '../config/staging';
import { normalizeUploadType } from '../config/uploadTypes';
import { pathToUrl } from '../utils/pathNormalizer';

type Scope = 'private' | 'site' | 'library';
const bucketName = 'stagingMedia';
const api = 'https://sk-pro-staging-api.onrender.com/api';
export const libraryPrefix = api + '/media/file/';
export const siteUrl = (id: string) => api + '/site-images/public/' + id + '/image';

function bucket() {
  const db = mongoose.connection.db;
  if (!isStaging() || !db || db.databaseName !== 'skpro_staging') {
    throw new Error('Staging media requires the dedicated staging database');
  }
  return new mongoose.mongo.GridFSBucket(db, { bucketName });
}

export async function storeFile(file: Express.Multer.File, folder: string, scope: Scope) {
  const files = bucket();
  const ext = path.extname(file.originalname).toLowerCase();
  const id = new mongoose.Types.ObjectId();
  const filename = id.toHexString() + ext;
  const key = normalizeUploadType(folder) + '/' + filename;
  try {
    if (!/^\.(?:jpe?g|png|gif|webp|mp4|mov|avi|webm)$/.test(ext) &&
        !(scope === 'private' && /^\.(?:pdf|docx?|xlsx?|zip|rar)$/.test(ext))) {
      throw new Error('Invalid staging file type');
    }
    const stream = files.openUploadStreamWithId(id, key, {
      metadata: { scope, originalName: file.originalname, mimetype: file.mimetype, folder: normalizeUploadType(folder) },
    });
    const source = file.buffer ? Readable.from(file.buffer) : createReadStream(file.path);
    await pipeline(source, stream);
    return { path: key, filename, originalname: file.originalname, size: file.size,
      mimetype: file.mimetype, url: scope === 'library' ? libraryPrefix + filename : pathToUrl(key) };
  } catch (error) {
    // A failed write can leave partial chunks without a files record.
    await files.delete(id).catch(() => undefined);
    throw error;
  } finally {
    if (!file.buffer && file.path) await fs.unlink(file.path).catch(() => undefined);
  }
}

export async function listPrivateFiles(type: string, page: number, limit: number, search: string) {
  const files = bucket();
  const contains = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const query = {
    'metadata.scope': 'private',
    ...(type === 'all' ? {} : { 'metadata.folder': type }),
    ...(search ? { $or: [{ filename: contains }, { 'metadata.originalName': contains }] } : {}),
  };
  const [rows, total] = await Promise.all([
    files.find(query).sort({ uploadDate: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).toArray(),
    mongoose.connection.collection(bucketName + '.files').countDocuments(query),
  ]);
  return { total, page, limit, totalPages: Math.ceil(total / limit), files: rows.map(row => {
    const mimetype = String(row.metadata?.mimetype);
    return { filename: path.basename(row.filename), path: row.filename, url: pathToUrl(row.filename),
      size: row.length, uploadedAt: row.uploadDate, modifiedAt: row.uploadDate, mimetype,
      type: mimetype.startsWith('image/') ? 'image' : mimetype.startsWith('video/') ? 'video' : 'document' };
  }) };
}

export async function removeFile(key: string, scope: Scope) {
  const files = bucket();
  const row = await files.find({ filename: key, 'metadata.scope': scope }).next();
  if (!row) throw new Error('File not found');
  await files.delete(row._id);
}

// The caller checks the session or the public site record. Scope is never taken from a request.
export async function serveFile(req: Request, res: Response, key: string, scope: Scope) {
  const files = bucket();
  const row = await files.find({ filename: key, 'metadata.scope': scope }).next();
  if (!row) return res.sendStatus(404);
  res.set('Cache-Control', 'private, no-store');
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  res.set('Accept-Ranges', 'bytes');
  if (!/\.(?:pdf|png|jpe?g|webp|gif|mp4|webm|mov|avi)$/i.test(key)) res.attachment(path.basename(key));
  res.type(path.extname(key));
  let start = 0;
  let end = row.length;
  const ranges = req.range(row.length);
  if (ranges === -1) return res.status(416).set('Content-Range', 'bytes */' + row.length).end();
  if (Array.isArray(ranges) && ranges.type === 'bytes' && ranges.length === 1) {
    start = ranges[0].start;
    end = ranges[0].end + 1;
    res.status(206).set('Content-Range', 'bytes ' + start + '-' + (end - 1) + '/' + row.length);
  }
  res.set('Content-Length', String(end - start));
  if (req.method === 'HEAD' || !row.length) return res.end();
  await pipeline(files.openDownloadStream(row._id, { start, end }), res);
}

// Run once per staging process, never on a public health request.
let verified = false;
export const stagingStorageReady = () => verified;

export async function verifyStagingStorage() {
  verified = false;
  const files = bucket();
  const bytes = Buffer.from('SKpro staging storage check');
  const probe = files.openUploadStream('check', { metadata: { scope: 'probe' } });
  try {
    await pipeline(Readable.from(bytes), probe);
    const chunks: Buffer[] = [];
    for await (const chunk of files.openDownloadStream(probe.id)) chunks.push(chunk);
    if (!Buffer.concat(chunks).equals(bytes)) throw new Error('Staging storage verification failed');
  } finally {
    await files.delete(probe.id);
  }
  verified = true;
}
