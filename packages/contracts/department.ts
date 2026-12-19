import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { config } from '../config/runtime.js';

export const departmentPayload = z.object({
  key: z.string().regex(/^department:[0-9]+:demo-department$/),
  revision: z.number().int().positive(),
  reason: z.string().min(1).max(500),
}).refine(value => value.key === 'department:' + value.revision + ':demo-department');

export function signDepartment(payload: z.infer<typeof departmentPayload>) {
  return createHmac('sha256', config.DEPARTMENT_SECRET)
    .update(JSON.stringify([payload.key, payload.revision, payload.reason])).digest('hex');
}
