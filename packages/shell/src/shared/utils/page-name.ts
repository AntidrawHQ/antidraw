import { z } from "zod";

export const pageName = z.string().trim().min(1).max(100);
