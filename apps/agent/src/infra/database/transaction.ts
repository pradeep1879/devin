import type { prisma } from "@repo/db";
export type Transaction = Parameters<Parameters<typeof prisma.$transaction>[0]>[0]; 
