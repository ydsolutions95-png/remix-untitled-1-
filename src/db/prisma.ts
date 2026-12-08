import { PrismaClient } from '@prisma/client';

declare global {
  var __prismaClient: PrismaClient | undefined;
}

export function isDatabaseConfigured(): boolean {
  const url = process.env.DATABASE_URL;
  return typeof url === 'string' && url.trim().length > 0;
}

export function createPrismaClient(): PrismaClient {
  if (!isDatabaseConfigured()) {
    throw new Error('DATABASE_URL environment variable is not configured.');
  }

  return new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });
}

export function getPrismaClient(): PrismaClient {
  if (!globalThis.__prismaClient) {
    globalThis.__prismaClient = createPrismaClient();
  }
  return globalThis.__prismaClient;
}

export async function checkDatabaseConnection(): Promise<{
  connected: boolean;
  latencyMs: number;
  error?: string;
}> {
  if (!isDatabaseConfigured()) {
    return {
      connected: false,
      latencyMs: 0,
      error: 'DATABASE_URL is not set',
    };
  }

  const startedAt = Date.now();
  try {
    const client = getPrismaClient();
    await client.$queryRaw`SELECT 1`;
    return {
      connected: true,
      latencyMs: Date.now() - startedAt,
    };
  } catch (err) {
    return {
      connected: false,
      latencyMs: Date.now() - startedAt,
      error: err instanceof Error ? err.message : 'Database connection check failed',
    };
  }
}

export async function disconnectPrisma(): Promise<void> {
  if (globalThis.__prismaClient) {
    await globalThis.__prismaClient.$disconnect();
    globalThis.__prismaClient = undefined;
  }
}
