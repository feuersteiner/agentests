import { z } from 'zod';
import type { project } from './index.ts';

export const filesSchema = z.record(z.string(), z.union([z.string(), z.instanceof(Uint8Array)]));
export type Files = z.infer<typeof filesSchema>;
export type Project = Awaited<ReturnType<typeof project>>;
