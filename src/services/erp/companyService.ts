import { buildSeedData, ORG_ID } from '../../data/seedData';
import { OperationType } from '../../lib/firebase';
import { CollectionName, getActiveRepository } from '../../repositories';
import {
  Branch,
  Company,
  SchemaMigration,
  SystemSettings,
} from '../../types/accounting';
import {
  DEFAULT_BACKUP_SCHEDULE,
  DEFAULT_INVOICE_EXPENSE_RULES,
  generateUuid,
  normalizeBackupSchedule,
  normalizeInvoiceExpenseRules,
  roundMoney,
} from '../../utils/format';
import {
  assertForeignKey,
  assertNonNegativeDecimal,
  assertUniqueField,
  CURRENT_SCHEMA_VERSION,
  getActiveBranchId,
  getActiveOrgId,
  getActorInfo,
  recordAuditLog,
  rethrowServiceError,
  stripUndefined,
} from './tenant';

export const BACKUP_COLLECTIONS = [
  'currencies',
  'measure_units',
  'produce_items',
  'supplier_groups',
  'customer_groups',
  'account_groups',
  'chart_accounts',
  'cashboxes',
  'farmers',
  'customers',
  'brokers',
  'consignments',
  'inventory_movements',
  'invoices',
  'loans',
  'settlements',
  'vouchers',
  'cashbox_closures',
  'journal_entries',
  'warehouses',
  'warehouse_locations',
  'product_unit_conversions',
  'inventory_cost_layers',
  'stock_reservations',
  'stock_transfers',
  'stock_counts',
  'inventory_adjustments',
  'ownership_conversions',
  'purchase_requests',
  'purchase_orders',
  'goods_receipts',
  'purchase_invoices',
  'purchase_returns',
  'supplier_notes',
  'sales_quotations',
  'sales_orders',
  'sales_deliveries',
  'commercial_sales_invoices',
  'sales_returns',
  'document_sequences',
  'recurring_templates',
] as const;

export const MIGRATION_DEFINITIONS: { version: number; name: string; description: string }[] = [
  {
    version: 1,
    name: '001_tenant_company_branches_init',
    description: 'تهيئة هيكل الشركات والفروع وعزل البيانات (Tenant Isolation)',
  },
  {
    version: 2,
    name: '002_uuid_branch_schema_backfill',
    description: 'ترقية السجلات القائمة لربطها بالفرع وإصدار المخطط v2',
  },
  {
    version: 3,
    name: '003_decimal_precision_integrity_check',
    description: 'توحيد دقة القيم المالية العشرية (DECIMAL 2) وفحص القيود المرجعية',
  },
];

export async function ensureDefaultCompanyAndBranches(targetOrgId = ORG_ID): Promise<void> {
  const actor = getActorInfo();
  const repo = getActiveRepository();
  const compExisting = await repo.getById<Company>('companies', targetOrgId);
  const uow = repo.createUnitOfWork();
  let hasWrites = false;

  if (!compExisting) {
    const defaultCompany: Company = {
      id: targetOrgId,
      orgId: targetOrgId,
      code: targetOrgId === ORG_ID ? 'COMP-01' : `COMP-${targetOrgId.slice(0, 6).toUpperCase()}`,
      name: targetOrgId === ORG_ID ? 'وكالة أمانة المزارعين الرئيسية' : 'شركة جديدة',
      taxNo: '3000112233',
      phone: '01-445566',
      address: 'المركز الرئيسي - سوق الخضار المركزي',
      defaultCurrencyCode: 'YER',
      enableInvoiceFees: false,
      allowEditInvoiceFees: false,
      defaultInvoiceFee: 100,
      showInvoiceLineDate: true,
      postWithdrawalsAsLumpSum: false,
      showCollectorsInCashboxes: false,
      enterKeyNavigation: false,
      autoPostEntries: false,
      mainCashboxAccountId: 'acc_1101',
      cashShortageAccountId: '',
      cashSurplusAccountId: '',
      invoiceExpenseRules: DEFAULT_INVOICE_EXPENSE_RULES,
      backupSchedule: DEFAULT_BACKUP_SCHEDULE,
      defaultInventoryValuationMethod: 'moving_avg',
      allowNegativeCommercialStock: false,
      autoReserveOnSalesOrder: true,
      requireGrnBeforePurchaseInvoice: false,
      defaultCommercialInventoryAccountId: 'acc_1106',
      defaultCommercialApAccountId: 'acc_2103',
      defaultGrniAccountId: 'acc_2104',
      defaultCommercialSalesAccountId: 'acc_4103',
      defaultSalesReturnAccountId: 'acc_4104',
      defaultCogsAccountId: 'acc_5103',
      defaultInventoryVarianceAccountId: 'acc_5104',
      enableCommercialLineDiscount: true,
      enableCommercialLineTax: true,
      defaultDocumentFromDate: '',
      defaultDocumentToDate: '',
      isActive: true,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      createdBy: actor.uid,
    };
    uow.set(
      'companies',
      targetOrgId,
      stripUndefined({
        ...defaultCompany,
        createdAt: repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
    hasWrites = true;
  }

  const branches = await repo.listByOrg<Branch>('branches', targetOrgId);
  if (branches.length === 0) {
    const defaultBranches: Omit<Branch, 'createdAt' | 'updatedAt'>[] =
      targetOrgId === ORG_ID
        ? [
            {
              id: 'branch_main',
              orgId: targetOrgId,
              code: 'BR-01',
              name: 'الوكالة',
              city: 'صنعاء',
              warehouseName: 'المخزن الرئيسي - الوكالة',
              isMain: true,
              isActive: true,
              schemaVersion: CURRENT_SCHEMA_VERSION,
              createdBy: actor.uid,
            },
            {
              id: 'branch_central',
              orgId: targetOrgId,
              code: 'BR-02',
              name: 'فرع السوق المركزي',
              city: 'صنعاء',
              warehouseName: 'مخزن التبريد المركزي',
              isMain: false,
              isActive: true,
              schemaVersion: CURRENT_SCHEMA_VERSION,
              createdBy: actor.uid,
            },
            {
              id: 'branch_wholesale',
              orgId: targetOrgId,
              code: 'BR-03',
              name: 'فرع الجملة',
              city: 'ذمار',
              warehouseName: 'ساحة فرع الجملة',
              isMain: false,
              isActive: true,
              schemaVersion: CURRENT_SCHEMA_VERSION,
              createdBy: actor.uid,
            },
          ]
        : [
            {
              id: generateUuid(),
              orgId: targetOrgId,
              code: 'BR-01',
              name: 'الفرع الرئيسي',
              city: 'المركز الرئيسي',
              warehouseName: 'المخزن الرئيسي',
              isMain: true,
              isActive: true,
              schemaVersion: CURRENT_SCHEMA_VERSION,
              createdBy: actor.uid,
            },
          ];

    for (const br of defaultBranches) {
      uow.set(
        'branches',
        br.id,
        stripUndefined({
          ...br,
          createdAt: repo.serverNow(),
          updatedAt: repo.serverNow(),
        })
      );
      hasWrites = true;
    }
  }

  if (hasWrites) {
    await uow.commit();
  }
  await ensureCommercialDefaultsInitialized(targetOrgId);
}

export async function ensureCommercialDefaultsInitialized(targetOrgId = ORG_ID): Promise<boolean> {
  const actor = getActorInfo();
  const repo = getActiveRepository();
  const seed = buildSeedData(actor.uid);
  const [existingAccounts, existingAccountGroups, existingWarehouses, existingBranches] = await Promise.all([
    repo.listByOrg<Record<string, unknown>>('chart_accounts', targetOrgId),
    repo.listByOrg<Record<string, unknown>>('account_groups', targetOrgId),
    repo.listByOrg<Record<string, unknown>>('warehouses', targetOrgId),
    repo.listByOrg<Branch>('branches', targetOrgId),
  ]);

  const uow = repo.createUnitOfWork();
  let changed = false;

  if (existingAccounts.length > 0 && existingAccountGroups.length > 0) {
    const existingCodes = new Set(existingAccounts.map((a) => String(a.code || '')));
    const groupByCode = new Map(existingAccountGroups.map((g) => [String(g.code || ''), String(g.id || '')]));
    const accByCode = new Map(existingAccounts.map((a) => [String(a.code || ''), String(a.id || '')]));
    const defaultGroupId = String(existingAccountGroups[0]?.id || '');

    const commercialSeedAccounts = seed.chartAccounts.filter((acc) =>
      ['1106', '2103', '2104', '4103', '4104', '5103', '5104'].includes(acc.code)
    );
    for (const acc of commercialSeedAccounts) {
      if (existingCodes.has(acc.code)) continue;
      const seedParentCode = seed.chartAccounts.find((x) => x.id === acc.parentId)?.code || '';
      const seedGroupCode = seed.accountGroups.find((g) => g.id === acc.groupId)?.code || '';
      const mappedParentId = (seedParentCode && accByCode.get(seedParentCode)) || null;
      const mappedGroupId = (seedGroupCode && groupByCode.get(seedGroupCode)) || defaultGroupId;
      const newId = targetOrgId === ORG_ID ? acc.id : generateUuid();
      uow.set(
        'chart_accounts',
        newId,
        stripUndefined({
          ...acc,
          id: newId,
          orgId: targetOrgId,
          parentId: mappedParentId,
          groupId: mappedGroupId,
          openingBalance: targetOrgId === ORG_ID ? acc.openingBalance : 0,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          createdBy: actor.uid,
          createdAt: repo.serverNow(),
          updatedAt: repo.serverNow(),
        })
      );
      changed = true;
    }
  }

  if (existingWarehouses.length === 0) {
    if (targetOrgId === ORG_ID) {
      for (const wh of seed.warehouses) {
        uow.set(
          'warehouses',
          wh.id,
          stripUndefined({
            ...wh,
            orgId: targetOrgId,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            createdBy: actor.uid,
            createdAt: repo.serverNow(),
            updatedAt: repo.serverNow(),
          })
        );
        changed = true;
      }
      for (const loc of seed.warehouseLocations) {
        uow.set(
          'warehouse_locations',
          loc.id,
          stripUndefined({
            ...loc,
            orgId: targetOrgId,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            createdBy: actor.uid,
            createdAt: repo.serverNow(),
            updatedAt: repo.serverNow(),
          })
        );
        changed = true;
      }
    } else if (existingBranches.length > 0) {
      existingBranches.forEach((br, idx) => {
        const whId = generateUuid();
        uow.set(
          'warehouses',
          whId,
          stripUndefined({
            id: whId,
            orgId: targetOrgId,
            branchId: br.id,
            code: `WH-0${idx + 1}`,
            name: br.warehouseName || `مخزن ${br.name}`,
            warehouseType: idx === 0 ? 'main' : 'branch',
            allowConsignment: true,
            allowCommercial: true,
            isDefault: Boolean(br.isMain || idx === 0),
            isActive: true,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            createdBy: actor.uid,
            createdAt: repo.serverNow(),
            updatedAt: repo.serverNow(),
          })
        );
        changed = true;
      });
    }
  }

  if (changed) {
    await uow.commit();
  }
  return changed;
}

export async function createCompanyWithBootstrap(input: {
  name: string;
  code: string;
  taxNo?: string;
  phone?: string;
  address?: string;
  defaultCurrencyCode?: string;
  mainBranchName?: string;
  mainBranchCity?: string;
}): Promise<{ company: Company; branch: Branch }> {
  const actor = getActorInfo();
  if (!input.name.trim() || !input.code.trim()) {
    throw new Error('اسم الشركة ورمزها مطلوبان.');
  }

  const repo = getActiveRepository();
  const companyId = generateUuid();
  const branchId = generateUuid();
  const defaultCurr = (input.defaultCurrencyCode || 'YER').trim().toUpperCase();
  const seed = buildSeedData(actor.uid);
  const accessUow = repo.createUnitOfWork();
  const uow = repo.createUnitOfWork();

  const company: Company = {
    id: companyId,
    orgId: companyId,
    code: input.code.trim().toUpperCase(),
    name: input.name.trim(),
    taxNo: (input.taxNo || '').trim(),
    phone: (input.phone || '').trim(),
    address: (input.address || '').trim(),
    defaultCurrencyCode: defaultCurr,
    enableInvoiceFees: false,
    allowEditInvoiceFees: false,
    defaultInvoiceFee: 100,
    showInvoiceLineDate: true,
    postWithdrawalsAsLumpSum: false,
    showCollectorsInCashboxes: false,
    enterKeyNavigation: false,
    autoPostEntries: false,
    mainCashboxAccountId: '',
    cashShortageAccountId: '',
    cashSurplusAccountId: '',
    invoiceExpenseRules: DEFAULT_INVOICE_EXPENSE_RULES,
    backupSchedule: DEFAULT_BACKUP_SCHEDULE,
    defaultInventoryValuationMethod: 'moving_avg',
    allowNegativeCommercialStock: false,
    autoReserveOnSalesOrder: true,
    requireGrnBeforePurchaseInvoice: false,
    defaultCommercialInventoryAccountId: 'acc_1106',
    defaultCommercialApAccountId: 'acc_2103',
    defaultGrniAccountId: 'acc_2104',
    defaultCommercialSalesAccountId: 'acc_4103',
    defaultSalesReturnAccountId: 'acc_4104',
    defaultCogsAccountId: 'acc_5103',
    defaultInventoryVarianceAccountId: 'acc_5104',
    enableCommercialLineDiscount: true,
    enableCommercialLineTax: true,
    defaultDocumentFromDate: '',
    defaultDocumentToDate: '',
    isActive: true,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdBy: actor.uid,
  };

  accessUow.set(
    'companies',
    companyId,
    stripUndefined({ ...company, createdAt: repo.serverNow(), updatedAt: repo.serverNow() })
  );
  const actorUser = await repo.getById<Record<string, unknown>>('users', actor.uid);
  if (actorUser) {
    const prevAllowed = Array.isArray(actorUser.allowedOrgIds)
      ? actorUser.allowedOrgIds.map(String)
      : [ORG_ID];
    accessUow.update('users', actor.uid, {
      allowedOrgIds: Array.from(new Set([...prevAllowed, ORG_ID, companyId])),
      updatedAt: repo.serverNow(),
    });
  }

  const branch: Branch = {
    id: branchId,
    orgId: companyId,
    code: 'BR-01',
    name: (input.mainBranchName || 'الفرع الرئيسي').trim(),
    city: (input.mainBranchCity || '').trim(),
    warehouseName: `المخزن الرئيسي - ${(input.mainBranchName || 'الفرع الرئيسي').trim()}`,
    isMain: true,
    isActive: true,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdBy: actor.uid,
  };
  uow.set(
    'branches',
    branchId,
    stripUndefined({ ...branch, createdAt: repo.serverNow(), updatedAt: repo.serverNow() })
  );

  for (const cur of seed.currencies) {
    const curId = generateUuid();
    uow.set(
      'currencies',
      curId,
      stripUndefined({
        ...cur,
        id: curId,
        orgId: companyId,
        branchId,
        isDefault: cur.code === defaultCurr,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: actor.uid,
        createdAt: repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
  }

  for (const u of seed.measureUnits) {
    const unitId = generateUuid();
    uow.set(
      'measure_units',
      unitId,
      stripUndefined({
        ...u,
        id: unitId,
        orgId: companyId,
        branchId,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: actor.uid,
        createdAt: repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
  }

  const groupIdMap = new Map<string, string>();
  for (const ag of seed.accountGroups) {
    const newGroupId = generateUuid();
    groupIdMap.set(ag.id, newGroupId);
    uow.set(
      'account_groups',
      newGroupId,
      stripUndefined({
        ...ag,
        id: newGroupId,
        orgId: companyId,
        branchId,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: actor.uid,
        createdAt: repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
  }

  const accIdMap = new Map<string, string>();
  for (const acc of seed.chartAccounts) {
    accIdMap.set(acc.id, generateUuid());
  }
  for (const acc of seed.chartAccounts) {
    const newAccId = accIdMap.get(acc.id) || generateUuid();
    uow.set(
      'chart_accounts',
      newAccId,
      stripUndefined({
        ...acc,
        id: newAccId,
        parentId: acc.parentId ? accIdMap.get(acc.parentId) || null : null,
        groupId: groupIdMap.get(acc.groupId) || acc.groupId,
        orgId: companyId,
        branchId,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: actor.uid,
        createdAt: repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
  }

  const cbId = generateUuid();
  uow.set(
    'cashboxes',
    cbId,
    stripUndefined({
      id: cbId,
      name: `الصندوق الرئيسي - ${company.name}`,
      kind: 'cashbox',
      currencyCode: defaultCurr,
      openingBalance: 0,
      orgId: companyId,
      branchId,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      createdBy: actor.uid,
      createdAt: repo.serverNow(),
      updatedAt: repo.serverNow(),
    })
  );

  const whId = generateUuid();
  uow.set(
    'warehouses',
    whId,
    stripUndefined({
      id: whId,
      orgId: companyId,
      branchId,
      code: 'WH-01',
      name: branch.warehouseName,
      warehouseType: 'main',
      allowConsignment: true,
      allowCommercial: true,
      isDefault: true,
      isActive: true,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      createdBy: actor.uid,
      createdAt: repo.serverNow(),
      updatedAt: repo.serverNow(),
    })
  );

  const nowIso = new Date().toISOString();
  for (const def of MIGRATION_DEFINITIONS) {
    const migId = generateUuid();
    const migDoc: SchemaMigration = {
      id: migId,
      orgId: companyId,
      version: def.version,
      name: def.name,
      description: def.description,
      appliedAt: nowIso,
      appliedBy: actor.name,
      affectedCount: 0,
      status: 'applied',
    };
    uow.set(
      'schema_migrations',
      migId,
      stripUndefined({ ...migDoc, createdBy: actor.uid, createdAt: repo.serverNow(), updatedAt: repo.serverNow() })
    );
  }

  try {
    await accessUow.commit();
    await uow.commit();
    await recordAuditLog({
      action: 'CREATE_COMPANY',
      entityType: 'companies',
      entityId: companyId,
      summary: `إنشاء شركة جديدة معزولة (${company.name}) مع تهيئة فرعها الرئيسي ودليل الحسابات`,
      orgId: companyId,
    });
    return { company, branch };
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `companies/${companyId}`);
  }
}

export async function saveBranch(
  branch: Omit<Branch, 'orgId' | 'createdBy'> & { id?: string; orgId?: string },
  isNew: boolean
) {
  const actor = getActorInfo();
  const tenantOrgId = branch.orgId || getActiveOrgId();
  const id = branch.id || generateUuid();
  const repo = getActiveRepository();
  await assertUniqueField('branches', tenantOrgId, 'code', branch.code, id, 'رمز الفرع');

  try {
    const existing = (await repo.getById<Record<string, unknown>>('branches', id)) || {};
    if (existing.orgId && existing.orgId !== tenantOrgId) {
      throw new Error('انتهاك عزل الشركات: الفرع لا ينتمي للشركة النشطة.');
    }
    await repo.upsert(
      'branches',
      id,
      stripUndefined({
        ...branch,
        id,
        orgId: tenantOrgId,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: (existing.createdBy as string | undefined) || actor.uid,
        createdAt: existing.createdAt || repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
    await recordAuditLog({
      action: isNew ? 'CREATE_BRANCH' : 'UPDATE_BRANCH',
      entityType: 'branches',
      entityId: id,
      summary: `${isNew ? 'إضافة' : 'تحديث'} فرع: ${branch.name} (${branch.code})`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `branches/${id}`);
  }
}

export async function saveCompanySettings(settings: SystemSettings, targetOrgId?: string): Promise<void> {
  const tenantOrgId = targetOrgId || getActiveOrgId();
  const repo = getActiveRepository();
  const defaultInvoiceFee = assertNonNegativeDecimal(settings.defaultInvoiceFee, 'مبلغ الرسوم الافتراضي', 2);
  const enableInvoiceFees = Boolean(settings.enableInvoiceFees);
  const allowEditInvoiceFees = Boolean(settings.allowEditInvoiceFees);
  const showInvoiceLineDate = Boolean(settings.showInvoiceLineDate);
  const postWithdrawalsAsLumpSum = Boolean(settings.postWithdrawalsAsLumpSum);
  const showCollectorsInCashboxes = Boolean(settings.showCollectorsInCashboxes);
  const enterKeyNavigation = Boolean(settings.enterKeyNavigation);
  const autoPostEntries = Boolean(settings.autoPostEntries);
  const mainCashboxAccountId = String(settings.mainCashboxAccountId || '').trim();
  const cashShortageAccountId = String(settings.cashShortageAccountId || '').trim();
  const cashSurplusAccountId = String(settings.cashSurplusAccountId || '').trim();
  const invoiceExpenseRules = normalizeInvoiceExpenseRules(settings.invoiceExpenseRules);
  const backupSchedule = settings.backupSchedule
    ? normalizeBackupSchedule(settings.backupSchedule)
    : undefined;

  if (mainCashboxAccountId && mainCashboxAccountId !== 'acc_1101') {
    const acc = await assertForeignKey('chart_accounts', mainCashboxAccountId, tenantOrgId, 'حساب الصندوق الرئيسي');
    if (acc.isGroup === true) throw new Error('حساب الصندوق الرئيسي يجب أن يكون حساباً فرعياً وليس رئيسياً.');
  }
  if (cashShortageAccountId) {
    const acc = await assertForeignKey('chart_accounts', cashShortageAccountId, tenantOrgId, 'حساب عجز النقدية');
    if (acc.isGroup === true) throw new Error('حساب عجز النقدية يجب أن يكون حساباً فرعياً.');
  }
  if (cashSurplusAccountId) {
    const acc = await assertForeignKey('chart_accounts', cashSurplusAccountId, tenantOrgId, 'حساب فائض النقدية');
    if (acc.isGroup === true) throw new Error('حساب فائض النقدية يجب أن يكون حساباً فرعياً.');
  }

  try {
    let compExisting = await repo.getById<Company>('companies', tenantOrgId);
    if (!compExisting) {
      await ensureDefaultCompanyAndBranches(tenantOrgId);
      compExisting = await repo.getById<Company>('companies', tenantOrgId);
    }
    if (!compExisting) {
      throw new Error('تعذر العثور على سجل الشركة النشطة لحفظ الإعدادات.');
    }
    const updatePayload: Record<string, unknown> = {
      enableInvoiceFees,
      allowEditInvoiceFees,
      defaultInvoiceFee,
      showInvoiceLineDate,
      postWithdrawalsAsLumpSum,
      showCollectorsInCashboxes,
      enterKeyNavigation,
      autoPostEntries,
      mainCashboxAccountId,
      cashShortageAccountId,
      cashSurplusAccountId,
      invoiceExpenseRules,
      defaultInventoryValuationMethod:
        settings.defaultInventoryValuationMethod === 'fifo' ? 'fifo' : 'moving_avg',
      allowNegativeCommercialStock: Boolean(settings.allowNegativeCommercialStock),
      autoReserveOnSalesOrder:
        settings.autoReserveOnSalesOrder === undefined
          ? true
          : Boolean(settings.autoReserveOnSalesOrder),
      requireGrnBeforePurchaseInvoice: Boolean(settings.requireGrnBeforePurchaseInvoice),
      defaultCommercialInventoryAccountId: String(settings.defaultCommercialInventoryAccountId || 'acc_1106').trim(),
      defaultCommercialApAccountId: String(settings.defaultCommercialApAccountId || 'acc_2103').trim(),
      defaultGrniAccountId: String(settings.defaultGrniAccountId || 'acc_2104').trim(),
      defaultCommercialSalesAccountId: String(settings.defaultCommercialSalesAccountId || 'acc_4103').trim(),
      defaultSalesReturnAccountId: String(settings.defaultSalesReturnAccountId || 'acc_4104').trim(),
      defaultCogsAccountId: String(settings.defaultCogsAccountId || 'acc_5103').trim(),
      defaultInventoryVarianceAccountId: String(settings.defaultInventoryVarianceAccountId || 'acc_5104').trim(),
      enableCommercialLineDiscount:
        settings.enableCommercialLineDiscount === undefined
          ? true
          : Boolean(settings.enableCommercialLineDiscount),
      enableCommercialLineTax:
        settings.enableCommercialLineTax === undefined
          ? true
          : Boolean(settings.enableCommercialLineTax),
      defaultDocumentFromDate: String(settings.defaultDocumentFromDate || '').trim().slice(0, 10),
      defaultDocumentToDate: String(settings.defaultDocumentToDate || '').trim().slice(0, 10),
      updatedAt: repo.serverNow(),
    };
    if (backupSchedule) {
      updatePayload.backupSchedule = stripUndefined(backupSchedule as unknown as Record<string, unknown>);
    }
    await repo.updateFields('companies', tenantOrgId, updatePayload);
    await recordAuditLog({
      action: 'UPDATE_COMPANY_SETTINGS',
      entityType: 'companies',
      entityId: tenantOrgId,
      summary: `تحديث إعدادات النظام (الرسوم: ${enableInvoiceFees ? 'مفعلة' : 'مخفية'} / الترحيل التلقائي: ${autoPostEntries ? 'مفعل' : 'يدوي'} / تنقل Enter: ${enterKeyNavigation ? 'مفعل' : 'معطل'})`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.UPDATE, `companies/${tenantOrgId}`);
  }
}

export async function runPendingMigrations(targetOrgId?: string): Promise<{
  appliedVersions: number[];
  totalAffected: number;
}> {
  const actor = getActorInfo();
  const tenantOrgId = targetOrgId || getActiveOrgId();
  const repo = getActiveRepository();

  await ensureDefaultCompanyAndBranches(tenantOrgId);

  const [migRows, brRows] = await Promise.all([
    repo.listByOrg<SchemaMigration>('schema_migrations', tenantOrgId),
    repo.listByOrg<Branch>('branches', tenantOrgId),
  ]);

  const appliedSet = new Set<number>(
    migRows.map((d) => Number(d.version)).filter((v) => Number.isFinite(v))
  );
  const mainBranch = brRows.find((d) => d.isMain)?.id || brRows[0]?.id || 'branch_main';

  const appliedVersions: number[] = [];
  let totalAffected = 0;
  let uow = repo.createUnitOfWork();
  let opCount = 0;

  const commitIfNeeded = async () => {
    if (opCount >= 380) {
      await uow.commit();
      uow = repo.createUnitOfWork();
      opCount = 0;
    }
  };

  for (const def of MIGRATION_DEFINITIONS) {
    if (appliedSet.has(def.version)) continue;

    let affectedCount = 0;

    if (def.version === 2) {
      for (const colName of BACKUP_COLLECTIONS) {
        const rows = await repo.listByOrg<Record<string, unknown>>(colName as CollectionName, tenantOrgId);
        for (const data of rows) {
          if (!data.branchId || Number(data.schemaVersion || 0) < CURRENT_SCHEMA_VERSION) {
            uow.update(colName as CollectionName, String(data.id), {
              branchId: data.branchId || mainBranch,
              schemaVersion: CURRENT_SCHEMA_VERSION,
              updatedAt: repo.serverNow(),
            });
            affectedCount++;
            opCount++;
            await commitIfNeeded();
          }
        }
      }
    } else if (def.version === 3) {
      const targetCols: CollectionName[] = ['invoices', 'vouchers', 'loans', 'settlements'];
      for (const colName of targetCols) {
        const rows = await repo.listByOrg<Record<string, unknown>>(colName, tenantOrgId);
        for (const data of rows) {
          const patch: Record<string, unknown> = {};
          if (typeof data.amount === 'number' && roundMoney(data.amount) !== data.amount) {
            patch.amount = roundMoney(data.amount);
          }
          if (typeof data.paidAmount === 'number' && roundMoney(data.paidAmount) !== data.paidAmount) {
            patch.paidAmount = roundMoney(data.paidAmount);
          }
          if (typeof data.discounts === 'number' && roundMoney(data.discounts) !== data.discounts) {
            patch.discounts = roundMoney(data.discounts);
          }
          if (Object.keys(patch).length > 0) {
            uow.update(colName, String(data.id), { ...patch, updatedAt: repo.serverNow() });
            affectedCount++;
            opCount++;
            await commitIfNeeded();
          }
        }
      }
    }

    const migId = generateUuid();
    const migDoc: SchemaMigration = {
      id: migId,
      orgId: tenantOrgId,
      version: def.version,
      name: def.name,
      description: def.description,
      appliedAt: new Date().toISOString(),
      appliedBy: actor.name,
      affectedCount,
      status: 'applied',
    };
    uow.set(
      'schema_migrations',
      migId,
      stripUndefined({
        ...migDoc,
        createdBy: actor.uid,
        createdAt: repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
    opCount++;
    await commitIfNeeded();

    appliedVersions.push(def.version);
    totalAffected += affectedCount;
  }

  if (opCount > 0) {
    await uow.commit();
  }

  if (appliedVersions.length > 0) {
    await recordAuditLog({
      action: 'RUN_MIGRATIONS',
      entityType: 'schema_migrations',
      entityId: tenantOrgId,
      summary: `تنفيذ ${appliedVersions.length} ترحيل مخطط (v${appliedVersions.join(', v')}) وتحديث ${totalAffected} سجل`,
      orgId: tenantOrgId,
    });
  }

  return { appliedVersions, totalAffected };
}

export async function exportFullBackupJson(): Promise<string> {
  const tenantOrgId = getActiveOrgId();
  const repo = getActiveRepository();
  const snapshot: Record<string, unknown[]> = {};
  for (const colName of BACKUP_COLLECTIONS) {
    const rows = await repo.listByOrg<Record<string, unknown>>(colName as CollectionName, tenantOrgId);
    snapshot[colName] = rows.map((row) => {
      const copy = { ...row };
      delete copy.createdAt;
      delete copy.updatedAt;
      return copy;
    });
  }

  const payload = {
    app: 'FARMER TRUST ERP',
    version: '2.0',
    exportedAt: new Date().toISOString(),
    orgId: tenantOrgId,
    collections: snapshot,
  };

  await recordAuditLog({
    action: 'EXPORT_BACKUP',
    entityType: 'system',
    entityId: tenantOrgId,
    summary: `تصدير نسخة احتياطية كاملة (${Object.values(snapshot).reduce((s, a) => s + a.length, 0)} سجل)`,
    orgId: tenantOrgId,
  });

  return JSON.stringify(payload, null, 2);
}

export async function restoreFullBackupJson(jsonText: string): Promise<{ restoredCount: number; preRestoreBackup: string }> {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  const parsed = JSON.parse(jsonText) as {
    app?: string;
    collections?: Record<string, Record<string, unknown>[]>;
  };

  if (!parsed || parsed.app !== 'FARMER TRUST ERP' || !parsed.collections) {
    throw new Error('ملف النسخة الاحتياطية غير صالح أو لا يخص نظام FARMER TRUST ERP.');
  }

  const preRestoreBackup = await exportFullBackupJson();

  let restoredCount = 0;
  let uow = repo.createUnitOfWork();
  let opCount = 0;

  for (const colName of BACKUP_COLLECTIONS) {
    const items = parsed.collections[colName] || [];
    for (const item of items) {
      const id = String(item.id || generateUuid());
      uow.set(
        colName as CollectionName,
        id,
        stripUndefined({
          ...item,
          id,
          orgId: tenantOrgId,
          branchId: (item.branchId as string | undefined) || branchId || undefined,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          createdBy: String(item.createdBy || actor.uid),
          createdAt: repo.serverNow(),
          updatedAt: repo.serverNow(),
        })
      );
      opCount++;
      restoredCount++;
      if (opCount >= 380) {
        await uow.commit();
        uow = repo.createUnitOfWork();
        opCount = 0;
      }
    }
  }
  if (opCount > 0) {
    await uow.commit();
  }

  await recordAuditLog({
    action: 'RESTORE_BACKUP',
    entityType: 'system',
    entityId: tenantOrgId,
    summary: `استعادة نسخة احتياطية كاملة (${restoredCount} سجل) مع أخذ نسخة أمان قبل الاستعادة`,
    orgId: tenantOrgId,
  });

  return { restoredCount, preRestoreBackup };
}
