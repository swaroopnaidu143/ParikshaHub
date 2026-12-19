import {
  CreateBucketCommand, GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client,
} from '@aws-sdk/client-s3';
import { Readable } from 'node:stream';
import { z } from 'zod';
import { config } from '../config/runtime.js';

const bucket = 'pariksha-private';
const client = new S3Client({
  endpoint: 'http://' + config.OBJECT_HOST + ':' + config.OBJECT_PORT,
  region: 'us-east-1', forcePathStyle: true, maxAttempts: 2,
  credentials: { accessKeyId: config.OBJECT_USER, secretAccessKey: config.OBJECT_PASSWORD },
  requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
});

export async function prepareObjects() {
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
  } catch (error) {
    if (!(error instanceof Error) || !('name' in error) || !['NotFound', 'NoSuchBucket'].includes(error.name)) throw error;
    try {
      await client.send(new CreateBucketCommand({ Bucket: bucket }));
    } catch (createError) {
      if (!(createError instanceof Error) || !['BucketAlreadyOwnedByYou', 'BucketAlreadyExists'].includes(createError.name)) throw createError;
    }
  }
}

export const imageInput = z.object({
  mime: z.enum(['image/png', 'image/jpeg']),
  data: z.base64().min(16).max(10_000_000),
}).superRefine((input, ctx) => {
  const bytes = Buffer.from(input.data, 'base64');
  const matches = input.mime === 'image/png'
    ? bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
    : bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'));
  if (!matches) ctx.addIssue({ code: 'custom', message: 'Image signature does not match MIME type', path: ['data'] });
});

export async function putObject(key: string, data: Buffer, mime: string) {
  await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: data, ContentLength: data.length, ContentType: mime }));
}

export async function getObject(key: string) {
  const response = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if (!(response.Body instanceof Readable)) throw new Error('Object response has no readable stream');
  return response.Body;
}
