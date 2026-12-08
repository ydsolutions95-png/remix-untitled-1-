import { AppTab, Branch, DomainPermission, UserProfile, UserRole } from '../types/accounting';

export type PermissionAction =
  | 'view'
  | 'create'
  | 'update'
  | 'delete'
  | 'restore'
  | 'hard_delete'
  | 'approve'
  | 'reject'
  | 'post'
  | 'cancel'
  | 'reverse'
  | 'print'
  | 'export'
  | 'manage';

export const ROLE_LABELS: Record<UserRole, string> = {
  SYSTEM_ADMIN: 'مدير النظام',
  AGENCY_MANAGER: 'مدير الوكالة',
  BRANCH_MANAGER: 'مدير الفرع',
  RECEIVING_CLERK: 'موظف الاستلام',
  SALES_CLERK: 'موظف المبيعات',
  INVENTORY_MANAGER: 'مسؤول المخزون',
  ACCOUNTANT: 'المحاسب',
  CASHIER: 'أمين الصندوق',
  LOANS_OFFICER: 'مسؤول القروض',
  SETTLEMENTS_OFFICER: 'مسؤول التسويات',
  BROKERS_OFFICER: 'مسؤول الدلالين',
  AUDITOR: 'المراجع',
  READ_ONLY: 'مستخدم قراءة فقط',
  PURCHASING_MANAGER: 'مدير المشتريات',
  PURCHASING_CLERK: 'موظف مشتريات',
  SALES_MANAGER: 'مدير المبيعات التجارية',
  STOREKEEPER: 'أمين مستودع',
  INVENTORY_AUDITOR: 'مراقب جرد ومطابقة',
  FINANCE_REVIEWER: 'مراجع مالي',
};

export type PermissionCategory = 'general' | 'consignment' | 'commercial';

export const PERMISSION_CATEGORY_LABELS: Record<PermissionCategory, string> = {
  general: 'عامة والمحاسبة',
  consignment: 'نظام الأمانات',
  commercial: 'النظام التجاري والمخزون',
};

export const ALL_ROLES: UserRole[] = Object.keys(ROLE_LABELS) as UserRole[];

export const ALL_ACTIONS: { key: PermissionAction; label: string; category: PermissionCategory }[] = [
  { key: 'view', label: 'عرض', category: 'general' },
  { key: 'create', label: 'إضافة', category: 'consignment' },
  { key: 'update', label: 'تعديل', category: 'consignment' },
  { key: 'delete', label: 'حذف منطقي', category: 'general' },
  { key: 'restore', label: 'استرجاع', category: 'general' },
  { key: 'hard_delete', label: 'حذف نهائي', category: 'general' },
  { key: 'approve', label: 'اعتماد', category: 'consignment' },
  { key: 'reject', label: 'رفض', category: 'consignment' },
  { key: 'post', label: 'ترحيل', category: 'consignment' },
  { key: 'cancel', label: 'إلغاء', category: 'consignment' },
  { key: 'reverse', label: 'عكس محاسبي', category: 'general' },
  { key: 'print', label: 'طباعة', category: 'general' },
  { key: 'export', label: 'تصدير', category: 'general' },
  { key: 'manage', label: 'إدارة النظام', category: 'general' },
];

export const ALL_DOMAIN_PERMISSIONS: {
  key: DomainPermission;
  label: string;
  group: string;
  category: PermissionCategory;
}[] = [
  { key: 'warehouses.view', label: 'عرض المستودعات والمواقع', group: 'المستودعات', category: 'commercial' },
  { key: 'warehouses.manage', label: 'إدارة المستودعات ووحدات الأصناف', group: 'المستودعات', category: 'commercial' },
  { key: 'inventory.view', label: 'عرض الأرصدة وحركات المخزون', group: 'المخزون', category: 'commercial' },
  { key: 'inventory.transfer', label: 'تنفيذ التحويلات المخزنية', group: 'المخزون', category: 'commercial' },
  { key: 'inventory.count', label: 'إجراء الجرد المخزني', group: 'المخزون', category: 'commercial' },
  { key: 'inventory.count_approve', label: 'اعتماد فروقات الجرد', group: 'المخزون', category: 'commercial' },
  { key: 'inventory.adjust', label: 'تسويات المخزون والتلف والعجز', group: 'المخزون', category: 'commercial' },
  { key: 'inventory.convert_ownership', label: 'تحويل ملكية أمانة إلى مملوك', group: 'المخزون', category: 'consignment' },
  { key: 'inventory.cost.view', label: 'الاطلاع على تكاليف المخزون', group: 'المخزون', category: 'commercial' },
  { key: 'inventory.valuation.view', label: 'عرض تقييم المخزون المالي', group: 'المخزون', category: 'commercial' },
  { key: 'inventory.negative_stock', label: 'السماح بالصرف بالسالب (عند تفعيل الإعداد)', group: 'المخزون', category: 'commercial' },
  { key: 'purchases.view', label: 'عرض دورة المشتريات', group: 'المشتريات', category: 'commercial' },
  { key: 'purchases.request', label: 'إنشاء طلبات شراء', group: 'المشتريات', category: 'commercial' },
  { key: 'purchases.order', label: 'إنشاء أوامر شراء', group: 'المشتريات', category: 'commercial' },
  { key: 'purchases.order_approve', label: 'اعتماد أوامر الشراء', group: 'المشتريات', category: 'commercial' },
  { key: 'purchases.receipt', label: 'استلام البضائع المخزني', group: 'المشتريات', category: 'commercial' },
  { key: 'purchases.invoice', label: 'إعداد فواتير المشتريات', group: 'المشتريات', category: 'commercial' },
  { key: 'purchases.post', label: 'ترحيل فواتير المشتريات', group: 'المشتريات', category: 'commercial' },
  { key: 'purchases.return', label: 'مرتجعات وإشعارات الموردين', group: 'المشتريات', category: 'commercial' },
  { key: 'purchases.reverse', label: 'عكس فواتير المشتريات', group: 'المشتريات', category: 'commercial' },
  { key: 'sales.view', label: 'عرض المبيعات التجارية', group: 'المبيعات التجارية', category: 'commercial' },
  { key: 'sales.quote', label: 'إعداد عروض الأسعار', group: 'المبيعات التجارية', category: 'commercial' },
  { key: 'sales.order', label: 'إنشاء أوامر البيع والحجز', group: 'المبيعات التجارية', category: 'commercial' },
  { key: 'sales.order_approve', label: 'اعتماد أوامر البيع', group: 'المبيعات التجارية', category: 'commercial' },
  { key: 'sales.delivery', label: 'سندات تسليم البضائع', group: 'المبيعات التجارية', category: 'commercial' },
  { key: 'sales.invoice', label: 'إعداد فواتير المبيعات التجارية', group: 'المبيعات التجارية', category: 'commercial' },
  { key: 'sales.post', label: 'ترحيل فواتير المبيعات التجارية', group: 'المبيعات التجارية', category: 'commercial' },
  { key: 'sales.return', label: 'مرتجعات المبيعات التجارية', group: 'المبيعات التجارية', category: 'commercial' },
  { key: 'sales.reverse', label: 'عكس فواتير المبيعات التجارية', group: 'المبيعات التجارية', category: 'commercial' },
  { key: 'sales.discount', label: 'منح خصم تجاري', group: 'المبيعات التجارية', category: 'commercial' },
  { key: 'reports.commercial.view', label: 'تقارير المبيعات والمشتريات', group: 'التقارير', category: 'commercial' },
  { key: 'reports.profit.view', label: 'تقارير هوامش الربح والتكلفة', group: 'التقارير', category: 'commercial' },
  { key: 'reports.reconcile.view', label: 'مطابقة المخزون مع الأستاذ العام', group: 'التقارير', category: 'commercial' },
  { key: 'accounting.post', label: 'ترحيل القيود المحاسبية', group: 'المحاسبة', category: 'general' },
  { key: 'accounting.reverse', label: 'عكس القيود المحاسبية', group: 'المحاسبة', category: 'general' },
  { key: 'admin.manage', label: 'إدارة الإعدادات والصلاحيات', group: 'الإدارة', category: 'general' },
];

export const ROLE_PERMISSIONS: Record<UserRole, PermissionAction[]> = {
  SYSTEM_ADMIN: ALL_ACTIONS.map((a) => a.key),
  AGENCY_MANAGER: [
    'view', 'create', 'update', 'delete', 'restore', 'approve', 'reject',
    'post', 'cancel', 'reverse', 'print', 'export', 'manage',
  ],
  BRANCH_MANAGER: [
    'view', 'create', 'update', 'delete', 'approve', 'reject', 'post', 'cancel', 'print', 'export',
  ],
  RECEIVING_CLERK: ['view', 'create', 'update', 'print', 'export'],
  SALES_CLERK: ['view', 'create', 'update', 'print', 'export'],
  INVENTORY_MANAGER: ['view', 'create', 'update', 'approve', 'post', 'print', 'export'],
  ACCOUNTANT: [
    'view', 'create', 'update', 'delete', 'approve', 'post', 'cancel', 'reverse', 'print', 'export',
  ],
  CASHIER: ['view', 'create', 'update', 'post', 'print', 'export'],
  LOANS_OFFICER: ['view', 'create', 'update', 'approve', 'post', 'print', 'export'],
  SETTLEMENTS_OFFICER: ['view', 'create', 'update', 'approve', 'post', 'print', 'export'],
  BROKERS_OFFICER: ['view', 'create', 'update', 'print', 'export'],
  AUDITOR: ['view', 'print', 'export'],
  READ_ONLY: ['view', 'print'],
  PURCHASING_MANAGER: ['view', 'create', 'update', 'approve', 'reject', 'post', 'cancel', 'print', 'export'],
  PURCHASING_CLERK: ['view', 'create', 'update', 'print', 'export'],
  SALES_MANAGER: ['view', 'create', 'update', 'approve', 'reject', 'post', 'cancel', 'print', 'export'],
  STOREKEEPER: ['view', 'create', 'update', 'post', 'print', 'export'],
  INVENTORY_AUDITOR: ['view', 'create', 'update', 'approve', 'print', 'export'],
  FINANCE_REVIEWER: ['view', 'approve', 'reject', 'post', 'print', 'export'],
};

const ALL_DOMAIN_PERM_KEYS: DomainPermission[] = ALL_DOMAIN_PERMISSIONS.map((p) => p.key);

export const ROLE_DOMAIN_PERMISSIONS: Record<UserRole, DomainPermission[]> = {
  SYSTEM_ADMIN: ALL_DOMAIN_PERM_KEYS,
  AGENCY_MANAGER: ALL_DOMAIN_PERM_KEYS.filter((p) => p !== 'inventory.negative_stock'),
  BRANCH_MANAGER: ALL_DOMAIN_PERM_KEYS.filter(
    (p) => p !== 'admin.manage' && p !== 'inventory.negative_stock'
  ),
  ACCOUNTANT: [
    'warehouses.view',
    'inventory.view',
    'inventory.cost.view',
    'inventory.valuation.view',
    'inventory.count_approve',
    'inventory.adjust',
    'inventory.convert_ownership',
    'purchases.view',
    'purchases.invoice',
    'purchases.post',
    'purchases.return',
    'purchases.reverse',
    'sales.view',
    'sales.invoice',
    'sales.post',
    'sales.return',
    'sales.reverse',
    'reports.commercial.view',
    'reports.profit.view',
    'reports.reconcile.view',
    'accounting.post',
    'accounting.reverse',
  ],
  PURCHASING_MANAGER: [
    'warehouses.view',
    'inventory.view',
    'inventory.cost.view',
    'purchases.view',
    'purchases.request',
    'purchases.order',
    'purchases.order_approve',
    'purchases.receipt',
    'purchases.invoice',
    'purchases.post',
    'purchases.return',
    'reports.commercial.view',
  ],
  PURCHASING_CLERK: [
    'warehouses.view',
    'inventory.view',
    'purchases.view',
    'purchases.request',
    'purchases.order',
    'purchases.receipt',
    'purchases.invoice',
  ],
  SALES_MANAGER: [
    'warehouses.view',
    'inventory.view',
    'inventory.cost.view',
    'sales.view',
    'sales.quote',
    'sales.order',
    'sales.order_approve',
    'sales.delivery',
    'sales.invoice',
    'sales.post',
    'sales.return',
    'sales.discount',
    'reports.commercial.view',
    'reports.profit.view',
  ],
  SALES_CLERK: [
    'warehouses.view',
    'inventory.view',
    'sales.view',
    'sales.quote',
    'sales.order',
    'sales.delivery',
    'sales.invoice',
    'sales.discount',
  ],
  INVENTORY_MANAGER: [
    'warehouses.view',
    'warehouses.manage',
    'inventory.view',
    'inventory.transfer',
    'inventory.count',
    'inventory.count_approve',
    'inventory.adjust',
    'inventory.convert_ownership',
    'inventory.cost.view',
    'inventory.valuation.view',
    'purchases.view',
    'purchases.receipt',
    'sales.view',
    'sales.delivery',
    'reports.reconcile.view',
  ],
  STOREKEEPER: [
    'warehouses.view',
    'inventory.view',
    'inventory.transfer',
    'inventory.count',
    'purchases.view',
    'purchases.receipt',
    'sales.view',
    'sales.delivery',
  ],
  INVENTORY_AUDITOR: [
    'warehouses.view',
    'inventory.view',
    'inventory.count',
    'inventory.count_approve',
    'inventory.cost.view',
    'inventory.valuation.view',
    'reports.reconcile.view',
  ],
  FINANCE_REVIEWER: [
    'warehouses.view',
    'inventory.view',
    'inventory.cost.view',
    'inventory.valuation.view',
    'purchases.view',
    'purchases.order_approve',
    'purchases.post',
    'sales.view',
    'sales.order_approve',
    'sales.post',
    'reports.commercial.view',
    'reports.profit.view',
    'reports.reconcile.view',
    'accounting.post',
  ],
  RECEIVING_CLERK: ['warehouses.view', 'inventory.view', 'purchases.view', 'purchases.receipt'],
  CASHIER: ['warehouses.view', 'sales.view', 'sales.invoice', 'sales.post', 'purchases.view', 'accounting.post'],
  LOANS_OFFICER: ['warehouses.view', 'inventory.view'],
  SETTLEMENTS_OFFICER: ['warehouses.view', 'inventory.view', 'inventory.convert_ownership'],
  BROKERS_OFFICER: ['warehouses.view', 'inventory.view', 'sales.view'],
  AUDITOR: [
    'warehouses.view',
    'inventory.view',
    'inventory.cost.view',
    'inventory.valuation.view',
    'purchases.view',
    'sales.view',
    'reports.commercial.view',
    'reports.profit.view',
    'reports.reconcile.view',
  ],
  READ_ONLY: ['warehouses.view', 'inventory.view', 'purchases.view', 'sales.view'],
};

function isActiveUserRecord(
  userOrRole: Pick<UserProfile, 'role' | 'customPermissions'> & { status?: UserProfile['status'] } | UserRole | undefined
): boolean {
  if (!userOrRole) return false;
  if (typeof userOrRole === 'string') return true;
  if (userOrRole.status && userOrRole.status !== 'active') return false;
  return true;
}

export function hasPermission(
  userOrRole: (Pick<UserProfile, 'role'> & { status?: UserProfile['status'] }) | UserRole | undefined,
  action: PermissionAction
): boolean {
  if (!userOrRole) return false;
  if (typeof userOrRole === 'string') {
    return ROLE_PERMISSIONS[userOrRole]?.includes(action) ?? false;
  }
  if (!isActiveUserRecord(userOrRole)) return false;
  return ROLE_PERMISSIONS[userOrRole.role]?.includes(action) ?? false;
}

export function hasDomainPermission(
  userOrRole:
    | (Pick<UserProfile, 'role' | 'customPermissions'> & { status?: UserProfile['status'] })
    | UserRole
    | undefined,
  perm: DomainPermission
): boolean {
  if (!userOrRole) return false;
  if (typeof userOrRole === 'string') {
    return ROLE_DOMAIN_PERMISSIONS[userOrRole]?.includes(perm) ?? false;
  }
  if (!isActiveUserRecord(userOrRole)) return false;
  if (userOrRole.customPermissions && userOrRole.customPermissions.length > 0) {
    if (userOrRole.customPermissions.includes(perm)) return true;
  }
  return ROLE_DOMAIN_PERMISSIONS[userOrRole.role]?.includes(perm) ?? false;
}

export function canViewInventoryCosts(
  user: (Pick<UserProfile, 'role' | 'customPermissions'> & { status?: UserProfile['status'] }) | undefined
): boolean {
  return hasDomainPermission(user, 'inventory.cost.view') || hasDomainPermission(user, 'inventory.valuation.view');
}

export function canViewProfitReports(
  user: (Pick<UserProfile, 'role' | 'customPermissions'> & { status?: UserProfile['status'] }) | undefined
): boolean {
  return hasDomainPermission(user, 'reports.profit.view');
}

export function canAccessBranch(user: Pick<UserProfile, 'role' | 'branchId' | 'allowedBranchIds'> | undefined, branchId?: string): boolean {
  if (!user) return false;
  if (user.role === 'SYSTEM_ADMIN' || user.role === 'AGENCY_MANAGER' || user.role === 'AUDITOR') return true;
  if (!branchId) return true;
  if (user.allowedBranchIds && user.allowedBranchIds.length > 0) {
    return user.allowedBranchIds.includes(branchId);
  }
  return !user.branchId || user.branchId === branchId;
}

export function getPermittedBranches(
  user: Pick<UserProfile, 'role' | 'branchId' | 'allowedBranchIds'> | undefined,
  branches: Branch[]
): Branch[] {
  const activeBranches = branches.filter((b) => !b.deletedAt && b.isActive !== false);
  if (!user) return [];
  if (user.role === 'SYSTEM_ADMIN' || user.role === 'AGENCY_MANAGER' || user.role === 'AUDITOR') {
    return activeBranches;
  }
  const filtered = activeBranches.filter((b) => canAccessBranch(user, b.id));
  return filtered.length > 0 ? filtered : activeBranches;
}

export function canAccessWarehouse(
  user: Pick<UserProfile, 'role' | 'allowedWarehouseIds'> | undefined,
  warehouseId?: string
): boolean {
  if (!user) return false;
  if (user.role === 'SYSTEM_ADMIN' || user.role === 'AGENCY_MANAGER' || user.role === 'AUDITOR') return true;
  if (!warehouseId) return true;
  if (user.allowedWarehouseIds && user.allowedWarehouseIds.length > 0) {
    return user.allowedWarehouseIds.includes(warehouseId);
  }
  return true;
}

export function getEffectiveMaxDiscountPercent(user: Pick<UserProfile, 'role' | 'maxDiscountPercent'> | undefined): number {
  if (!user) return 0;
  if (typeof user.maxDiscountPercent === 'number' && Number.isFinite(user.maxDiscountPercent)) {
    return Math.max(0, Math.min(100, user.maxDiscountPercent));
  }
  if (user.role === 'SYSTEM_ADMIN' || user.role === 'AGENCY_MANAGER') return 100;
  if (user.role === 'BRANCH_MANAGER' || user.role === 'SALES_MANAGER') return 25;
  if (user.role === 'SALES_CLERK' || user.role === 'CASHIER') return 10;
  return 0;
}

export function canAccessTab(
  userOrRole:
    | (Pick<UserProfile, 'role' | 'customPermissions'> & { status?: UserProfile['status'] })
    | UserRole
    | undefined,
  tab: AppTab
): boolean {
  if (!userOrRole) return false;
  if (!isActiveUserRecord(userOrRole)) return false;
  const role: UserRole = typeof userOrRole === 'string' ? userOrRole : userOrRole.role;
  const userObj = typeof userOrRole === 'string' ? undefined : userOrRole;

  if (
    tab === 'users-rbac' ||
    tab === 'backup' ||
    tab === 'recycle-bin' ||
    tab === 'settings' ||
    tab === 'invoice-expenses'
  ) {
    return (
      role === 'SYSTEM_ADMIN' ||
      role === 'AGENCY_MANAGER' ||
      role === 'AUDITOR' ||
      Boolean(userObj && hasDomainPermission(userObj, 'admin.manage'))
    );
  }
  if (tab === 'ai-assistant') {
    return role !== 'READ_ONLY';
  }
  if (tab === 'commercial-purchases') {
    return (
      role === 'SYSTEM_ADMIN' ||
      role === 'AGENCY_MANAGER' ||
      role === 'BRANCH_MANAGER' ||
      role === 'ACCOUNTANT' ||
      role === 'AUDITOR' ||
      role === 'PURCHASING_MANAGER' ||
      role === 'PURCHASING_CLERK' ||
      role === 'INVENTORY_MANAGER' ||
      role === 'STOREKEEPER' ||
      role === 'FINANCE_REVIEWER' ||
      role === 'READ_ONLY' ||
      Boolean(userObj && hasDomainPermission(userObj, 'purchases.view'))
    );
  }
  if (tab === 'commercial-sales') {
    return (
      role === 'SYSTEM_ADMIN' ||
      role === 'AGENCY_MANAGER' ||
      role === 'BRANCH_MANAGER' ||
      role === 'ACCOUNTANT' ||
      role === 'AUDITOR' ||
      role === 'SALES_MANAGER' ||
      role === 'SALES_CLERK' ||
      role === 'CASHIER' ||
      role === 'INVENTORY_MANAGER' ||
      role === 'STOREKEEPER' ||
      role === 'FINANCE_REVIEWER' ||
      role === 'READ_ONLY' ||
      Boolean(userObj && hasDomainPermission(userObj, 'sales.view'))
    );
  }
  if (tab === 'warehouses' || tab === 'inventory-operations') {
    return (
      role === 'SYSTEM_ADMIN' ||
      role === 'AGENCY_MANAGER' ||
      role === 'BRANCH_MANAGER' ||
      role === 'ACCOUNTANT' ||
      role === 'AUDITOR' ||
      role === 'INVENTORY_MANAGER' ||
      role === 'STOREKEEPER' ||
      role === 'INVENTORY_AUDITOR' ||
      role === 'PURCHASING_MANAGER' ||
      role === 'SALES_MANAGER' ||
      role === 'RECEIVING_CLERK' ||
      role === 'READ_ONLY' ||
      Boolean(
        userObj &&
          (hasDomainPermission(userObj, 'warehouses.view') ||
            hasDomainPermission(userObj, 'inventory.view'))
      )
    );
  }
  if (tab === 'commercial-reports') {
    return (
      role === 'SYSTEM_ADMIN' ||
      role === 'AGENCY_MANAGER' ||
      role === 'BRANCH_MANAGER' ||
      role === 'ACCOUNTANT' ||
      role === 'AUDITOR' ||
      role === 'PURCHASING_MANAGER' ||
      role === 'SALES_MANAGER' ||
      role === 'INVENTORY_MANAGER' ||
      role === 'INVENTORY_AUDITOR' ||
      role === 'FINANCE_REVIEWER' ||
      Boolean(
        userObj &&
          (hasDomainPermission(userObj, 'reports.commercial.view') ||
            hasDomainPermission(userObj, 'reports.profit.view') ||
            hasDomainPermission(userObj, 'reports.reconcile.view'))
      )
    );
  }
  return true;
}


