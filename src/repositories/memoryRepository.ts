import {
  CollectionName,
  ErpDataRepository,
  RepositoryFilter,
  TenantDocument,
  UnitOfWork,
} from './types';
import { stripUndefinedFields } from './utils';

function cloneDoc<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T;
}

function matchesFilters(doc: Record<string, unknown>, filters: RepositoryFilter[]): boolean {
  for (const f of filters) {
    const val = doc[f.field];
    if (f.op === '==') {
      if (val !== f.value) return false;
    } else if (f.op === 'in') {
      if (!Array.isArray(f.value) || !f.value.includes(val)) return false;
    } else if (f.op === 'array-contains') {
      if (!Array.isArray(val) || !val.includes(f.value)) return false;
    }
  }
  return true;
}

type MemoryOp =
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

export class InMemoryErpRepository implements ErpDataRepository {
  readonly engine = 'memory' as const;
  private store = new Map<string, Map<string, Record<string, unknown>>>();
  private listeners = new Set<() => void>();

  private getCol(name: CollectionName): Map<string, Record<string, unknown>> {
    let col = this.store.get(name);
    if (!col) {
      col = new Map();
      this.store.set(name, col);
    }
    return col;
  }

  private emit(): void {
    for (const cb of this.listeners) cb();
  }

  serverNow(): unknown {
    return new Date().toISOString();
  }

  clearFieldValue(): unknown {
    return null;
  }

  async getById<T = TenantDocument>(collectionName: CollectionName, id: string): Promise<T | null> {
    const doc = this.getCol(collectionName).get(id);
    return doc ? (cloneDoc(doc) as unknown as T) : null;
  }

  async listByOrg<T = TenantDocument>(
    collectionName: CollectionName,
    orgId: string,
    extraFilters: RepositoryFilter[] = []
  ): Promise<T[]> {
    const allFilters: RepositoryFilter[] = [{ field: 'orgId', op: '==', value: orgId }, ...extraFilters];
    const results: T[] = [];
    for (const doc of this.getCol(collectionName).values()) {
      if (matchesFilters(doc, allFilters)) {
        results.push(cloneDoc(doc) as unknown as T);
      }
    }
    return results;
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
    const col = this.getCol(collectionName);
    const clean = stripUndefinedFields(data);
    if (options?.merge && col.has(id)) {
      col.set(id, { ...cloneDoc(col.get(id)!), ...cloneDoc(clean), id });
    } else {
      col.set(id, { ...cloneDoc(clean), id });
    }
    this.emit();
  }

  async updateFields(
    collectionName: CollectionName,
    id: string,
    patch: Record<string, unknown>
  ): Promise<void> {
    const col = this.getCol(collectionName);
    const existing = col.get(id);
    if (!existing) {
      throw new Error(`Document ${collectionName}/${id} not found`);
    }
    col.set(id, { ...cloneDoc(existing), ...cloneDoc(stripUndefinedFields(patch)) });
    this.emit();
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
      updatedAt: this.serverNow(),
    });
  }

  async restoreDeleted(collectionName: CollectionName, id: string): Promise<void> {
    await this.updateFields(collectionName, id, {
      deletedAt: null,
      deletedBy: null,
      deletionReason: null,
      updatedAt: this.serverNow(),
    });
  }

  async hardDelete(collectionName: CollectionName, id: string): Promise<void> {
    this.getCol(collectionName).delete(id);
    this.emit();
  }

  createUnitOfWork(): UnitOfWork {
    const ops: MemoryOp[] = [];
    const repo = this;
    return {
      set(collectionName, id, data, options) {
        ops.push({ kind: 'set', collectionName, id, data: stripUndefinedFields(data), merge: options?.merge });
      },
      update(collectionName, id, patch) {
        ops.push({ kind: 'update', collectionName, id, patch: stripUndefinedFields(patch) });
      },
      delete(collectionName, id) {
        ops.push({ kind: 'delete', collectionName, id });
      },
      async commit() {
        // Snapshot for atomic rollback if any op fails
        const backup = new Map<string, Map<string, Record<string, unknown>>>();
        for (const [k, m] of repo.store.entries()) {
          const copy = new Map<string, Record<string, unknown>>();
          for (const [docId, docVal] of m.entries()) {
            copy.set(docId, cloneDoc(docVal));
          }
          backup.set(k, copy);
        }
        try {
          for (const op of ops) {
            if (op.kind === 'set') {
              await repo.upsert(op.collectionName, op.id, op.data, { merge: op.merge });
            } else if (op.kind === 'update') {
              await repo.updateFields(op.collectionName, op.id, op.patch);
            } else {
              await repo.hardDelete(op.collectionName, op.id);
            }
          }
        } catch (err) {
          repo.store = backup;
          repo.emit();
          throw err;
        }
      },
    };
  }

  async runTransaction<R>(fn: (uow: UnitOfWork) => Promise<R> | R): Promise<R> {
    const uow = this.createUnitOfWork();
    const res = await fn(uow);
    await uow.commit();
    return res;
  }

  subscribeByOrg<T = TenantDocument>(
    collectionName: CollectionName,
    orgId: string,
    onData: (rows: T[]) => void
  ): () => void {
    return this.subscribeFiltered<T>(
      collectionName,
      [{ field: 'orgId', op: '==', value: orgId }],
      onData
    );
  }

  subscribeFiltered<T = TenantDocument>(
    collectionName: CollectionName,
    filters: RepositoryFilter[],
    onData: (rows: T[]) => void,
    _onError?: (err: unknown) => void,
    idField: string = 'id'
  ): () => void {
    const push = () => {
      const rows: T[] = [];
      for (const [docId, doc] of this.getCol(collectionName).entries()) {
        if (matchesFilters(doc, filters)) {
          rows.push({ ...cloneDoc(doc), [idField]: docId } as unknown as T);
        }
      }
      onData(rows);
    };
    push();
    this.listeners.add(push);
    return () => {
      this.listeners.delete(push);
    };
  }
}
