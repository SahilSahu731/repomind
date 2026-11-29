import type { Job } from "./job";
export interface Queue { jobs: Job[] }
export const createQueue = (): Queue => ({ jobs: [] });
