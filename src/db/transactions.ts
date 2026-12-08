import { Prisma, PrismaClient } from '@prisma/client';
import { getPrismaClient } from './prisma';

export type PrismaTransactionClient = Prisma.TransactionClient;

export interface TransactionOptions {
  maxWait?: number;
  timeout?: number;
  isolationLevel?: Prisma.TransactionIsolationLevel;
}

export function translatePrismaError(error: unknown): Error {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      return new Error(
        'انتهاك قيد التفرد (Unique Constraint): السجل أو الرمز مسجل مسبقاً في قاعدة البيانات.',
        { cause: error }
      );
    }
    if (error.code === 'P2003') {
      return new Error(
        'انتهاك قيد المفتاح الأجنبي (Foreign Key): المرجع المرتبط غير موجود أو لا يمكن حذفه لارتباطه بعمليات.',
        { cause: error }
      );
    }
    if (error.code === 'P2025') {
      return new Error('السجل المطلوب غير موجود في قاعدة البيانات.', { cause: error });
    }
    return new Error(`خطأ في عملية قاعدة البيانات (${error.code}).`, { cause: error });
  }

  if (error instanceof Prisma.PrismaClientValidationError) {
    return new Error('بيانات الإدخال غير متوافقة مع مخطط قاعدة البيانات.', { cause: error });
  }

  if (error instanceof Prisma.PrismaClientInitializationError) {
    return new Error('تعذر الاتصال بخادم قاعدة البيانات PostgreSQL.', { cause: error });
  }

  if (error instanceof Error) {
    return error;
  }

  return new Error('حدث خطأ غير متوقع أثناء تنفيذ معاملة قاعدة البيانات.');
}

export async function withPrismaTransaction<T>(
  fn: (tx: PrismaTransactionClient) => Promise<T>,
  options: TransactionOptions = {},
  client: PrismaClient = getPrismaClient()
): Promise<T> {
  try {
    return await client.$transaction(fn, {
      maxWait: options.maxWait ?? 5000,
      timeout: options.timeout ?? 15000,
      isolationLevel: options.isolationLevel ?? Prisma.TransactionIsolationLevel.ReadCommitted,
    });
  } catch (err) {
    throw translatePrismaError(err);
  }
}

export async function runSerializableTransaction<T>(
  fn: (tx: PrismaTransactionClient) => Promise<T>,
  client: PrismaClient = getPrismaClient()
): Promise<T> {
  return withPrismaTransaction(
    fn,
    {
      maxWait: 5000,
      timeout: 20000,
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    },
    client
  );
}
