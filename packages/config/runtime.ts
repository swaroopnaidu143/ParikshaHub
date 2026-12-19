import { z } from 'zod';

export const serviceNames = ['application', 'allocation', 'examination', 'results', 'notifications', 'simulator'] as const;
export const roles = ['candidate', 'board', 'finance', 'scanner', 'expert', 'reviewer', 'department'] as const;
export type UserRole = typeof roles[number];
export type Actor = { id: string; role: UserRole };

export const config = z.object({
  ROLE: z.enum([...serviceNames, 'allocation-worker', 'notification-worker', 'admit-card-worker', 'scoring-worker', 'gateway']),
  ASSESSMENT_MODE: z.stringbool().default(false),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.url().optional(),
  AMQP_URL: z.url(),
  REDIS_URL: z.url(),
  INTERNAL_TOKEN: z.string().min(20),
  PAYMENT_SECRET: z.string().min(20),
  DEPARTMENT_SECRET: z.string().min(20).default('pariksha-local-department-2026'),
  OBJECT_HOST: z.string().min(1),
  OBJECT_PORT: z.coerce.number().int().positive(),
  OBJECT_USER: z.string().min(1),
  OBJECT_PASSWORD: z.string().min(8),
  APP_URL: z.url(),
  PUBLIC_URL: z.url().default('http://localhost:8097'),
  PROVIDER_URL: z.url(),
}).parse(process.env);

if (config.ROLE !== 'gateway' && !config.DATABASE_URL) {
  throw new Error('DATABASE_URL is required for service processes');
}

export function log(message: string, fields: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ time: new Date().toISOString(), service: config.ROLE, message, ...fields }));
}
