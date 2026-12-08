import { ORG_ID } from '../../data/seedData';
import { auth, handleFirestoreError, OperationType } from '../../lib/firebase';
import {
  CollectionName,
  getActiveRepository,
  setApiRepositoryOrgScope,
  stripUndefinedFields,
} from '../../repositories';
import { Company, SystemSettings } from '../../types/accounting';
import {
  extractCollectorBrokerId,
  generateUuid,
  isCollectorCashboxId,
  resolveSystemSettings,
  roundDecimal,
} from '../../utils/format';

export const CURRENT_SCHEMA_VERSION = 2;

let activeOrgId = ORG_ID;
let activeBranchId = '';
let activeActor: { uid: string; name: string; email?: string } | null = null;
const accountResolutionCache = new Map<string, { id: string; code: string; name: string }>();

export function setActiveActor(actor: { uid: string; name: string; email?: string } | null) {
  activeActor = actor;
}

export function getActiveActor(): { uid: string; name: string; email?: string } | null {
  return activeActor;
}

export function setActiveTenantScope(orgId: string, branchId?: string) {
  const nextOrg = orgId && orgId.trim() ? orgId.trim() : ORG_ID;
  if (nextOrg !== activeOrgId) {
    accountResolutionCache.clear();
  }
  activeOrgId = nextOrg;
  setApiRepositoryOrgScope(nextOrg);
  if (branchId !== undefined) {
    activeBranchId = branchId;
  }
}

export function getActiveOrgId(): string {
  return activeOrgId || ORG_ID;
}

export function getActiveBranchId(): string {
  return activeBranchId || '';
}

export function assertPositiveDecimal(value: unknown, labelAr: string, scale = 2): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error(`قيمة "${labelAr}" يجب أن تكون رقماً موجباً أكبر من الصفر.`);
  }
  return roundDecimal(num, scale);
}

export function assertNonNegativeDecimal(value: unknown, labelAr: string, scale = 2): number {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error(`قيمة "${labelAr}" لا يمكن أن تكون سالبة.`);
  }
  return roundDecimal(num, scale);
}

export async function assertUniqueField(
  collectionName: string,
  orgId: string,
  fieldName: string,
  value: string | undefined,
  excludeId: string | undefined,
  labelAr: string
): Promise<void> {
  const normalized = value ? String(value).trim() : '';
  if (!normalized) return;
  const conflict = await getActiveRepository().findUniqueConflict(
    collectionName as CollectionName,
    orgId,
    fieldName,
    normalized,
    excludeId
  );
  if (conflict) {
    throw new Error(`قيد التكرار (Unique Constraint): "${labelAr}" (${normalized}) مستخدم مسبقاً في هذه الشركة.`);
  }
}

export async function assertInvoiceRefNoSameSupplierOnly(
  orgId: string,
  refNo: string | undefined,
  farmerId: string | undefined,
  excludeId: string | undefined
): Promise<void> {
  const normalized = refNo ? String(refNo).trim() : '';
  if (!normalized) return;
  const rows = await getActiveRepository().listByOrg<Record<string, unknown>>(
    'invoices',
    orgId,
    [{ field: 'refNo', op: '==', value: normalized }]
  );
  const conflict = rows.find((r) => {
    if (r.deletedAt) return false;
    if (excludeId && r.id === excludeId) return false;
    return String(r.farmerId || '') !== String(farmerId || '');
  });
  if (conflict) {
    throw new Error(
      `رقم الفاتورة (${normalized}) مستخدم مسبقاً لمورد آخر (${String(conflict.farmerName || '')}). يُسمح بتكرار رقم الفاتورة لنفس المورد فقط.`
    );
  }
}

export async function assertForeignKey(
  collectionName: string,
  docId: string | undefined,
  orgId: string,
  labelAr: string
): Promise<Record<string, unknown>> {
  const cleanId = docId ? String(docId).trim() : '';
  if (!cleanId) {
    throw new Error(`المرجع المطلوب (Foreign Key) لـ "${labelAr}" غير محدد.`);
  }
  const data = await getActiveRepository().getById<Record<string, unknown>>(
    collectionName as CollectionName,
    cleanId
  );
  if (!data) {
    throw new Error(`انتهاك سلامة المرجع (Foreign Key): سجل "${labelAr}" غير موجود.`);
  }
  if (data.orgId !== orgId) {
    throw new Error(`انتهاك عزل الشركات (Tenant Isolation): سجل "${labelAr}" لا ينتمي للشركة النشطة.`);
  }
  if (data.deletedAt) {
    throw new Error(`انتهاك سلامة المرجع: سجل "${labelAr}" محذوف منطقياً ولا يمكن ربطه بمعاملة جديدة.`);
  }
  return data;
}

export async function assertCashboxOrCollectorForeignKey(
  cashboxOrCollectorId: string | undefined,
  orgId: string,
  showCollectorsInCashboxes: boolean,
  labelAr = 'الصندوق / المتحصل'
): Promise<{ kind: 'cashbox' | 'collector'; record: Record<string, unknown>; brokerId?: string }> {
  const cleanId = cashboxOrCollectorId ? String(cashboxOrCollectorId).trim() : '';
  if (!cleanId) {
    throw new Error(`المرجع المطلوب لـ "${labelAr}" غير محدد.`);
  }
  if (isCollectorCashboxId(cleanId)) {
    const brokerId = extractCollectorBrokerId(cleanId);
    const broker = await assertForeignKey('brokers', brokerId, orgId, 'المتحصل');
    if (broker.role !== 'متحصل') {
      throw new Error(`الطرف "${String(broker.name || brokerId)}" ليس مسجلاً بدور متحصل.`);
    }
    if (!showCollectorsInCashboxes) {
      throw new Error('عرض المتحصلين ضمن الصناديق النقدية معطّل في إعدادات النظام.');
    }
    return { kind: 'collector', record: broker, brokerId };
  }
  const cb = await assertForeignKey('cashboxes', cleanId, orgId, labelAr);
  return { kind: 'cashbox', record: cb };
}

export async function assertCreditBuyerForeignKey(
  partyId: string | undefined,
  orgId: string,
  labelAr: string
): Promise<Record<string, unknown>> {
  const cleanId = partyId ? String(partyId).trim() : '';
  if (!cleanId) {
    throw new Error(`المرجع المطلوب (Foreign Key) لـ "${labelAr}" غير محدد.`);
  }
  const repo = getActiveRepository();
  const customer = await repo.getById<Record<string, unknown>>('customers', cleanId);
  if (customer) {
    if (customer.orgId !== orgId) {
      throw new Error(`انتهاك عزل الشركات (Tenant Isolation): سجل "${labelAr}" لا ينتمي للشركة النشطة.`);
    }
    if (customer.deletedAt) {
      throw new Error(`انتهاك سلامة المرجع: سجل "${labelAr}" محذوف منطقياً ولا يمكن ربطه بمعاملة جديدة.`);
    }
    return customer;
  }

  const farmer = await repo.getById<Record<string, unknown>>('farmers', cleanId);
  if (farmer) {
    if (farmer.orgId !== orgId) {
      throw new Error(`انتهاك عزل الشركات (Tenant Isolation): سجل "${labelAr}" لا ينتمي للشركة النشطة.`);
    }
    if (farmer.deletedAt) {
      throw new Error(`انتهاك سلامة المرجع: سجل "${labelAr}" محذوف منطقياً ولا يمكن ربطه بمعاملة جديدة.`);
    }
    if (farmer.isAlsoCustomer !== true) {
      throw new Error(`المورد "${labelAr}" غير مفعّل كـ "مورد عميل" ولا يمكن البيع له كعميل آجل.`);
    }
    return farmer;
  }

  throw new Error(`انتهاك سلامة المرجع (Foreign Key): سجل "${labelAr}" غير موجود.`);
}

export async function getCompanySettingsForOrg(orgId: string): Promise<SystemSettings> {
  const comp = await getActiveRepository().getById<Partial<Company>>('companies', orgId);
  return resolveSystemSettings(comp);
}

export async function resolveTenantAccount(
  orgId: string,
  code: string,
  defaultId: string,
  defaultName: string
): Promise<{ id: string; code: string; name: string }> {
  if (orgId === ORG_ID) {
    return { id: defaultId, code, name: defaultName };
  }
  const cacheKey = `${orgId}:${code}`;
  const cached = accountResolutionCache.get(cacheKey);
  if (cached) return cached;

  const docs = await getActiveRepository().listByOrg<{ id: string; name?: string; deletedAt?: string | null }>(
    'chart_accounts',
    orgId,
    [{ field: 'code', op: '==', value: code }]
  );
  const activeDoc = docs.find((d) => !d.deletedAt);
  const resolved = activeDoc
    ? {
        id: activeDoc.id,
        code,
        name: String(activeDoc.name || defaultName),
      }
    : { id: defaultId, code, name: defaultName };
  accountResolutionCache.set(cacheKey, resolved);
  return resolved;
}

export async function resolveCashboxAccountingAccount(
  cashboxId: string | undefined,
  orgId: string,
  settings: SystemSettings
): Promise<{
  account: { id: string; code: string; name: string };
  isCollector: boolean;
  collectorBrokerId?: string;
  collectorName?: string;
  cashboxName?: string;
}> {
  const repo = getActiveRepository();
  const cleanId = cashboxId ? String(cashboxId).trim() : '';

  if (cleanId && isCollectorCashboxId(cleanId)) {
    const brokerId = extractCollectorBrokerId(cleanId);
    const broker = await repo.getById<Record<string, unknown>>('brokers', brokerId);
    const accBrk = await resolveTenantAccount(orgId, '1103', 'acc_1103', 'سلف وعهد الدلالين والموظفين');
    return {
      account: accBrk,
      isCollector: true,
      collectorBrokerId: brokerId,
      collectorName: broker?.name ? String(broker.name) : undefined,
    };
  }

  let cashboxName: string | undefined;
  let candidateAccountId = settings.mainCashboxAccountId || '';

  if (cleanId) {
    const cb = await repo.getById<Record<string, unknown>>('cashboxes', cleanId);
    if (cb && cb.orgId === orgId && !cb.deletedAt) {
      cashboxName = cb.name ? String(cb.name) : undefined;
      if (typeof cb.chartAccountId === 'string' && cb.chartAccountId.trim()) {
        candidateAccountId = cb.chartAccountId.trim();
      }
    }
  }

  if (candidateAccountId) {
    const acc = await repo.getById<Record<string, unknown>>('chart_accounts', candidateAccountId);
    if (acc && acc.orgId === orgId && !acc.deletedAt && acc.isGroup !== true) {
      return {
        account: {
          id: String(acc.id),
          code: String(acc.code || '1101'),
          name: String(acc.name || 'الصناديق والنقدية'),
        },
        isCollector: false,
        cashboxName,
      };
    }
  }

  const fallback = await resolveTenantAccount(orgId, '1101', 'acc_1101', 'الصناديق والنقدية');
  return { account: fallback, isCollector: false, cashboxName };
}

export function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  return stripUndefinedFields(obj);
}

export function getActorInfo() {
  if (activeActor) {
    return {
      uid: activeActor.uid,
      name: activeActor.name || activeActor.email || 'مستخدم النظام',
    };
  }
  const user = auth.currentUser;
  if (!user) throw new Error('المستخدم غير مسجل الدخول');
  return {
    uid: user.uid,
    name: user.displayName || user.email || 'مستخدم النظام',
  };
}

export function rethrowServiceError(
  error: unknown,
  operation: OperationType,
  path: string
): never {
  if (getActiveRepository().engine === 'firestore') {
    if (error instanceof Error && error.message.startsWith('{') && error.message.includes('"operationType"')) {
      throw error;
    }
    handleFirestoreError(error, operation, path);
  }
  throw error instanceof Error ? error : new Error(String(error));
}

export async function recordAuditLog(params: {
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  reason?: string;
  beforeSnapshot?: string;
  afterSnapshot?: string;
  orgId?: string;
}) {
  const actor = getActorInfo();
  const logId = generateUuid();
  const tenantOrgId = params.orgId || getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  try {
    await repo.upsert(
      'audit_logs',
      logId,
      stripUndefined({
        id: logId,
        orgId: tenantOrgId,
        branchId: branchId || undefined,
        actorUid: actor.uid,
        actorName: actor.name,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId,
        summary: params.summary.slice(0, 490),
        reason: params.reason ? params.reason.slice(0, 290) : undefined,
        beforeSnapshot: params.beforeSnapshot?.slice(0, 1500),
        afterSnapshot: params.afterSnapshot?.slice(0, 1500),
        createdAt: repo.serverNow(),
      })
    );
  } catch (err) {
    rethrowServiceError(err, OperationType.CREATE, `audit_logs/${logId}`);
  }
}
