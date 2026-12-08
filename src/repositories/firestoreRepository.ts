import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type QueryConstraint,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  CollectionName,
  ErpDataRepository,
  RepositoryFilter,
  TenantDocument,
  UnitOfWork,
} from './types';
import { stripUndefinedFields } from './utils';

type QueuedOp =
  | {
      kind: 'set';
      collectionName: CollectionName;
      id: string;
      data: Record<string, unknown>;
      merge?: boolean;
    }
  | {
      kind: 'update';
      collectionName: CollectionName;
      id: string;
      patch: Record<string, unknown>;
    }
  | {
      kind: 'delete';
      collectionName: CollectionName;
      id: string;
    };

function buildConstraints(filters: RepositoryFilter[]): QueryConstraint[] {
  return filters.map((f) => where(f.field, f.op, f.value));
}

class FirestoreUnitOfWork implements UnitOfWork {
  private ops: QueuedOp[] = [];

  set(
    collectionName: CollectionName,
    id: string,
    data: Record<string, unknown>,
    options?: { merge?: boolean }
  ): void {
    this.ops.push({
      kind: 'set',
      collectionName,
      id,
      data: stripUndefinedFields(data),
      merge: options?.merge,
    });
  }

  update(collectionName: CollectionName, id: string, patch: Record<string, unknown>): void {
    this.ops.push({
      kind: 'update',
      collectionName,
      id,
      patch: stripUndefinedFields(patch),
    });
  }

  delete(collectionName: CollectionName, id: string): void {
    this.ops.push({
      kind: 'delete',
      collectionName,
      id,
    });
  }

  async commit(): Promise<void> {
    if (this.ops.length === 0) return;
    const CHUNK_SIZE = 400;
    for (let i = 0; i < this.ops.length; i += CHUNK_SIZE) {
      const chunk = this.ops.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const op of chunk) {
        const ref = doc(db, op.collectionName, op.id);
        if (op.kind === 'set') {
          if (op.merge) {
            batch.set(ref, op.data, { merge: true });
          } else {
            batch.set(ref, op.data);
          }
        } else if (op.kind === 'update') {
          batch.update(ref, op.patch);
        } else {
          batch.delete(ref);
        }
      }
      try {
        await batch.commit();
      } catch (err) {
        const targets = chunk
          .map((o) => `${o.collectionName}/${o.id}`)
          .slice(0, 5)
          .join(', ');
        handleFirestoreError(err, OperationType.WRITE, targets || 'batch');
      }
    }
    this.ops = [];
  }
}

export class FirestoreErpRepository implements ErpDataRepository {
  readonly engine = 'firestore' as const;

  serverNow(): unknown {
    return serverTimestamp();
  }

  clearFieldValue(): unknown {
    return deleteField();
  }

  async getById<T = TenantDocument>(collectionName: CollectionName, id: string): Promise<T | null> {
    try {
      const snap = await getDoc(doc(db, collectionName, id));
      if (!snap.exists()) return null;
      return { id: snap.id, ...(snap.data() as Record<string, unknown>) } as unknown as T;
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `${collectionName}/${id}`);
    }
  }

  async listByOrg<T = TenantDocument>(
    collectionName: CollectionName,
    orgId: string,
    extraFilters: RepositoryFilter[] = []
  ): Promise<T[]> {
    try {
      const constraints = buildConstraints([{ field: 'orgId', op: '==', value: orgId }, ...extraFilters]);
      const snap = await getDocs(query(collection(db, collectionName), ...constraints));
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }) as unknown as T);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, collectionName);
    }
  }

  async findUniqueConflict(
    collectionName: CollectionName,
    orgId: string,
    fieldName: string,
    value: string,
    excludeId?: string
  ): Promise<TenantDocument | null> {
    const normalized = String(value || '').trim();
    if (!normalized) return null;
    const rows = await this.listByOrg<TenantDocument>(collectionName, orgId, [
      { field: fieldName, op: '==', value: normalized },
    ]);
    return (
      rows.find((row) => {
        if (excludeId && row.id === excludeId) return false;
        return !row.deletedAt;
      }) || null
    );
  }

  async upsert(
    collectionName: CollectionName,
    id: string,
    data: Record<string, unknown>,
    options?: { merge?: boolean }
  ): Promise<void> {
    try {
      const ref = doc(db, collectionName, id);
      const clean = stripUndefinedFields(data);
      if (options?.merge) {
        await setDoc(ref, clean, { merge: true });
      } else {
        await setDoc(ref, clean);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `${collectionName}/${id}`);
    }
  }

  async updateFields(
    collectionName: CollectionName,
    id: string,
    patch: Record<string, unknown>
  ): Promise<void> {
    try {
      await updateDoc(doc(db, collectionName, id), stripUndefinedFields(patch));
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${collectionName}/${id}`);
    }
  }

  async softDelete(
    collectionName: CollectionName,
    id: string,
    actorUid: string,
    reason: string
  ): Promise<void> {
    await this.updateFields(collectionName, id, {
      deletedAt: new Date().toISOString(),
      deletedBy: actorUid,
      deletionReason: reason || 'حذف من قبل المستخدم',
      updatedAt: serverTimestamp(),
    });
  }

  async restoreDeleted(collectionName: CollectionName, id: string): Promise<void> {
    await this.updateFields(collectionName, id, {
      deletedAt: null,
      deletedBy: null,
      deletionReason: null,
      updatedAt: serverTimestamp(),
    });
  }

  async hardDelete(collectionName: CollectionName, id: string): Promise<void> {
    try {
      await deleteDoc(doc(db, collectionName, id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `${collectionName}/${id}`);
    }
  }

  createUnitOfWork(): UnitOfWork {
    return new FirestoreUnitOfWork();
  }

  async runTransaction<R>(fn: (uow: UnitOfWork) => Promise<R> | R): Promise<R> {
    const uow = this.createUnitOfWork();
    const result = await fn(uow);
    await uow.commit();
    return result;
  }

  subscribeByOrg<T = TenantDocument>(
    collectionName: CollectionName,
    orgId: string,
    onData: (rows: T[]) => void,
    onError?: (err: unknown) => void
  ): () => void {
    return this.subscribeFiltered<T>(
      collectionName,
      [{ field: 'orgId', op: '==', value: orgId }],
      onData,
      onError
    );
  }

  subscribeFiltered<T = TenantDocument>(
    collectionName: CollectionName,
    filters: RepositoryFilter[],
    onData: (rows: T[]) => void,
    onError?: (err: unknown) => void,
    idField: string = 'id'
  ): () => void {
    const q = query(collection(db, collectionName), ...buildConstraints(filters));
    return onSnapshot(
      q,
      (snap) => {
        const docs = snap.docs.map(
          (d) =>
            ({
              [idField]: d.id,
              ...(d.data() as Record<string, unknown>),
            }) as unknown as T
        );
        onData(docs);
      },
      (err) => {
        if (onError) onError(err);
        else handleFirestoreError(err, OperationType.LIST, collectionName);
      }
    );
  }
}

export const firestoreErpRepository = new FirestoreErpRepository();
