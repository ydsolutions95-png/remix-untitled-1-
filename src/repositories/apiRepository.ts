import {
  CollectionName,
  ErpDataRepository,
  RepositoryFilter,
  TenantDocument,
  UnitOfWork,
} from './types';
import { stripUndefinedFields } from './utils';

// Kept strictly in JS memory (never written to localStorage or sessionStorage)
let inMemoryApiToken: string | null = null;
let fallbackOrgScope = 'farmer_trust_main';

export function setApiAuthToken(token: string | null): void {
  inMemoryApiToken = token && token.trim() ? token.trim() : null;
}

export function getApiAuthToken(): string | null {
  return inMemoryApiToken;
}

export function setApiRepositoryOrgScope(orgId: string): void {
  if (orgId && orgId.trim()) {
    fallbackOrgScope = orgId.trim();
  }
}

type QueuedApiOp =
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

async function apiJsonRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getApiAuthToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const response = await fetch(path, {
    ...init,
    headers,
  });
  const text = await response.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = { error: text };
    }
  }
  if (!response.ok) {
    const err = new Error(
      typeof parsed.error === 'string' && parsed.error
        ? parsed.error
        : `تعذر إتمام الطلب (${response.status}).`
    ) as Error & { status?: number };
    err.status = response.status;
    throw err;
  }
  return parsed as T;
}

class ApiUnitOfWork implements UnitOfWork {
  private ops: QueuedApiOp[] = [];

  constructor(private readonly onCommitNotify: (collections: Set<CollectionName>) => void) {}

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
      merge: Boolean(options?.merge),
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
    const touched = new Set<CollectionName>();
    const CHUNK_SIZE = 400;
    for (let i = 0; i < this.ops.length; i += CHUNK_SIZE) {
      const chunk = this.ops.slice(i, i + CHUNK_SIZE);
      for (const op of chunk) touched.add(op.collectionName);
      await apiJsonRequest<{ ok: boolean }>('/api/erp/batch', {
        method: 'POST',
        body: JSON.stringify({ ops: chunk }),
      });
    }
    this.ops = [];
    this.onCommitNotify(touched);
  }
}

export class ApiErpRepository implements ErpDataRepository {
  readonly engine = 'api' as const;
  private listeners = new Map<CollectionName, Set<() => void>>();

  private notifyListeners(collections: Set<CollectionName>): void {
    for (const col of collections) {
      const set = this.listeners.get(col);
      if (!set) continue;
      for (const cb of set) {
        cb();
      }
    }
  }

  notifyAll(): void {
    for (const set of this.listeners.values()) {
      for (const cb of set) cb();
    }
  }

  serverNow(): unknown {
    return new Date().toISOString();
  }

  clearFieldValue(): unknown {
    return null;
  }

  async getById<T = TenantDocument>(collectionName: CollectionName, id: string): Promise<T | null> {
    try {
      const res = await apiJsonRequest<{ data: T }>(
        `/api/erp/${encodeURIComponent(collectionName)}/${encodeURIComponent(id)}`
      );
      return res.data ?? null;
    } catch (err) {
      if ((err as { status?: number })?.status === 404) {
        return null;
      }
      throw err;
    }
  }

  async listByOrg<T = TenantDocument>(
    collectionName: CollectionName,
    orgId: string,
    extraFilters: RepositoryFilter[] = []
  ): Promise<T[]> {
    const params = new URLSearchParams({ orgId });
    if (extraFilters.length > 0) {
      params.set('filters', JSON.stringify(extraFilters));
    }
    const res = await apiJsonRequest<{ data: T[] }>(
      `/api/erp/${encodeURIComponent(collectionName)}?${params.toString()}`
    );
    return Array.isArray(res.data) ? res.data : [];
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
    await apiJsonRequest<{ ok: boolean }>(`/api/erp/${encodeURIComponent(collectionName)}`, {
      method: 'POST',
      body: JSON.stringify({
        id,
        data: stripUndefinedFields(data),
        merge: Boolean(options?.merge),
      }),
    });
    this.notifyListeners(new Set([collectionName]));
  }

  async updateFields(
    collectionName: CollectionName,
    id: string,
    patch: Record<string, unknown>
  ): Promise<void> {
    await apiJsonRequest<{ ok: boolean }>(
      `/api/erp/${encodeURIComponent(collectionName)}/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ patch: stripUndefinedFields(patch) }),
      }
    );
    this.notifyListeners(new Set([collectionName]));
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
    });
  }

  async restoreDeleted(collectionName: CollectionName, id: string): Promise<void> {
    await this.updateFields(collectionName, id, {
      deletedAt: null,
      deletedBy: null,
      deletionReason: null,
    });
  }

  async hardDelete(collectionName: CollectionName, id: string): Promise<void> {
    await apiJsonRequest<{ ok: boolean }>(
      `/api/erp/${encodeURIComponent(collectionName)}/${encodeURIComponent(id)}?hard=1`,
      { method: 'DELETE' }
    );
    this.notifyListeners(new Set([collectionName]));
  }

  createUnitOfWork(): UnitOfWork {
    return new ApiUnitOfWork((cols) => this.notifyListeners(cols));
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
    let active = true;
    const orgFilter = filters.find(
      (f) => (f.field === 'orgId' && f.op === '==') || (f.field === 'allowedOrgIds' && f.op === 'array-contains')
    );
    const targetOrgId = orgFilter?.value ? String(orgFilter.value) : fallbackOrgScope;
    const extraFilters = filters.filter((f) => f.field !== 'orgId');

    const fetchAndEmit = async () => {
      if (!active || !getApiAuthToken()) return;
      try {
        const rows = await this.listByOrg<Record<string, unknown>>(
          collectionName,
          targetOrgId,
          extraFilters
        );
        if (!active) return;
        const mapped = rows.map((row) => {
          const item = { ...row };
          if (idField !== 'id' && item.id && !item[idField]) {
            item[idField] = item.id;
          }
          return item as unknown as T;
        });
        onData(mapped);
      } catch (err) {
        if (active && onError) onError(err);
      }
    };

    const set = this.listeners.get(collectionName) || new Set<() => void>();
    set.add(fetchAndEmit);
    this.listeners.set(collectionName, set);

    void fetchAndEmit();

    let lastVisibilityRefresh = 0;
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        const now = Date.now();
        if (now - lastVisibilityRefresh > 5000) {
          lastVisibilityRefresh = now;
          void fetchAndEmit();
        }
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }

    return () => {
      active = false;
      set.delete(fetchAndEmit);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
    };
  }
}

export const apiErpRepository = new ApiErpRepository();
