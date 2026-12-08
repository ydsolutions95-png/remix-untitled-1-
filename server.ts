import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express, { NextFunction, Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { checkDatabaseConnection, getPrismaClient, isDatabaseConfigured } from './src/db/prisma';
import { runSerializableTransaction, withPrismaTransaction } from './src/db/transactions';
import { prismaErpRepository } from './src/repositories/prismaRepository';
import { TENANT_MIGRATION_COLLECTIONS } from './src/repositories/parity';
import { CollectionName, RepositoryFilter } from './src/repositories/types';
import {
  decryptBackupPayload,
  encryptBackupPayload,
  hashPassword,
  signAuthToken,
  verifyAdminBootPasscode,
  verifyAuthToken,
  verifyPassword,
} from './src/security/serverSecurity';
import {
  CommercialSalesInvoice,
  DomainPermission,
  InventoryCostLayer,
  InventoryMovement,
  ProduceItem,
  PurchaseInvoice,
  StockReservation,
  UserRole,
  UserStatus,
  Warehouse,
} from './src/types/accounting';
import {
  ALL_ROLES,
  canAccessWarehouse,
  canViewInventoryCosts,
  hasDomainPermission,
  hasPermission,
  PermissionAction,
} from './src/utils/rbac';
import {
  computeInventoryGlReconciliation,
  computeWarehouseStockPositions,
} from './src/utils/commercialInventory';
import { computeNextBackupRunAt, generateUuid, normalizeBackupSchedule } from './src/utils/format';

interface FirebaseClientConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId: string;
}

export interface AuthenticatedPrincipal {
  uid: string;
  email?: string;
  displayName?: string;
  orgId: string;
  allowedOrgIds: string[];
  allowedBranchIds?: string[];
  allowedWarehouseIds?: string[];
  maxDiscountPercent?: number | null;
  maxApprovalAmount?: number | null;
  customPermissions?: DomainPermission[];
  branch?: string;
  branchId?: string;
  role: UserRole;
  status: UserStatus;
}

interface AuthenticatedRequest extends Request {
  principal?: AuthenticatedPrincipal;
}

interface BatchOperationInput {
  kind: 'set' | 'update' | 'delete';
  collectionName: CollectionName;
  id: string;
  data?: Record<string, unknown>;
  patch?: Record<string, unknown>;
  merge?: boolean;
}

const VALID_COLLECTIONS = new Set<string>([...TENANT_MIGRATION_COLLECTIONS, 'users']);
const VALID_ROLES = new Set<UserRole>(ALL_ROLES);

function loadFirebaseConfig(): FirebaseClientConfig | null {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as Partial<FirebaseClientConfig>;
    if (!raw.projectId || !raw.apiKey) return null;
    return {
      projectId: raw.projectId,
      apiKey: raw.apiKey,
      firestoreDatabaseId: raw.firestoreDatabaseId || '(default)',
    };
  } catch {
    return null;
  }
}

function decodeFirestoreField(field: Record<string, unknown> | undefined): unknown {
  if (!field) return undefined;
  if ('stringValue' in field) return field.stringValue;
  if ('booleanValue' in field) return field.booleanValue;
  if ('integerValue' in field) return Number(field.integerValue);
  if ('doubleValue' in field) return Number(field.doubleValue);
  if ('arrayValue' in field) {
    const arr = (field.arrayValue as { values?: Record<string, unknown>[] }).values || [];
    return arr.map(decodeFirestoreField);
  }
  return undefined;
}

async function fetchUserProfileFromFirestoreRest(
  firebaseConfig: FirebaseClientConfig,
  uid: string,
  idToken: string
): Promise<Partial<AuthenticatedPrincipal> | null> {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents/users/${encodeURIComponent(uid)}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!res.ok) return null;
  const payload = (await res.json()) as { fields?: Record<string, Record<string, unknown>> };
  const fields = payload.fields || {};
  const role = decodeFirestoreField(fields.role) as UserRole | undefined;
  const rawStatus = decodeFirestoreField(fields.status) as string | undefined;
  const status: UserStatus =
    rawStatus === 'inactive' || rawStatus === 'suspended' ? rawStatus : 'active';
  const orgId = (decodeFirestoreField(fields.orgId) as string | undefined) || 'farmer_trust_main';
  const allowedOrgIds = decodeFirestoreField(fields.allowedOrgIds);
  const displayName = decodeFirestoreField(fields.displayName) as string | undefined;
  return {
    displayName,
    role: role || 'READ_ONLY',
    status,
    orgId,
    allowedOrgIds:
      Array.isArray(allowedOrgIds) && allowedOrgIds.length > 0
        ? allowedOrgIds.map(String)
        : [orgId],
  };
}

async function verifyFirebaseIdToken(
  firebaseConfig: FirebaseClientConfig,
  idToken: string
): Promise<{ uid: string; email?: string; displayName?: string }> {
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    }
  );
  if (!res.ok) {
    throw new Error('تعذر التحقق من رمز الجلسة السحابية.');
  }
  const data = (await res.json()) as {
    users?: { localId?: string; email?: string; displayName?: string }[];
  };
  const user = data.users?.[0];
  if (!user?.localId) {
    throw new Error('رمز المصادقة غير صالح أو منتهي الصلاحية.');
  }
  return { uid: user.localId, email: user.email, displayName: user.displayName };
}

async function resolvePrincipal(token: string): Promise<AuthenticatedPrincipal> {
  try {
    const claims = verifyAuthToken(token);
    if (isDatabaseConfigured()) {
      try {
        const prisma = getPrismaClient();
        const dbUser = await prisma.user.findUnique({ where: { uid: claims.uid } });
        if (dbUser) {
          if (dbUser.deletedAt) {
            throw new Error('حساب المستخدم محذوف.');
          }
          const orgId = dbUser.orgId || claims.orgId;
          const allowedOrgIds =
            Array.isArray(dbUser.allowedOrgIds) && dbUser.allowedOrgIds.length > 0
              ? dbUser.allowedOrgIds
              : [orgId];
          return {
            uid: dbUser.uid,
            email: dbUser.email || undefined,
            displayName: dbUser.displayName,
            orgId,
            allowedOrgIds,
            allowedBranchIds: dbUser.allowedBranchIds || [],
            allowedWarehouseIds: dbUser.allowedWarehouseIds || [],
            maxDiscountPercent:
              dbUser.maxDiscountPercent !== null && dbUser.maxDiscountPercent !== undefined
                ? Number(dbUser.maxDiscountPercent)
                : null,
            maxApprovalAmount:
              dbUser.maxApprovalAmount !== null && dbUser.maxApprovalAmount !== undefined
                ? Number(dbUser.maxApprovalAmount)
                : null,
            customPermissions: (dbUser.customPermissions || []) as DomainPermission[],
            branch: dbUser.branch || undefined,
            branchId: dbUser.branchId || undefined,
            role: (dbUser.role as UserRole) || 'READ_ONLY',
            status: (dbUser.status === 'inactive' || dbUser.status === 'suspended' ? dbUser.status : 'active') as UserStatus,
          };
        }
      } catch (dbErr) {
        if (dbErr instanceof Error && dbErr.message === 'حساب المستخدم محذوف.') {
          throw dbErr;
        }
        // If PostgreSQL is unavailable in non-DB token tests, fall back to verified JWT claims
      }
    }
    return {
      uid: claims.uid,
      displayName: claims.uid === 'admin_boot' ? 'مسؤول التهيئة' : undefined,
      orgId: claims.orgId,
      allowedOrgIds: [claims.orgId],
      role: claims.role as UserRole,
      status: 'active',
    };
  } catch (jwtErr) {
    if (jwtErr instanceof Error && jwtErr.message === 'حساب المستخدم محذوف.') {
      throw jwtErr;
    }
    // Fall through to Firebase ID token verification
  }

  const firebaseConfig = loadFirebaseConfig();
  if (!firebaseConfig) {
    throw new Error('رمز المصادقة غير صالح أو إعدادات المصادقة غير متوفرة على الخادم.');
  }

  const verified = await verifyFirebaseIdToken(firebaseConfig, token);

  let profileData: Partial<AuthenticatedPrincipal> | null = null;
  if (isDatabaseConfigured()) {
    try {
      const prismaUser = await prismaErpRepository.getById<{
        displayName?: string;
        role?: string;
        status?: string;
        orgId?: string;
        allowedOrgIds?: string[];
        branch?: string;
        branchId?: string;
      }>('users', verified.uid);
      if (prismaUser) {
        const orgId = prismaUser.orgId || 'farmer_trust_main';
        profileData = {
          displayName: prismaUser.displayName,
          role: (prismaUser.role as UserRole) || 'READ_ONLY',
          status: (prismaUser.status === 'inactive' || prismaUser.status === 'suspended' ? prismaUser.status : 'active') as UserStatus,
          orgId,
          branch: prismaUser.branch,
          branchId: prismaUser.branchId,
          allowedOrgIds:
            Array.isArray(prismaUser.allowedOrgIds) && prismaUser.allowedOrgIds.length > 0
              ? prismaUser.allowedOrgIds
              : [orgId],
        };
      }
    } catch {
      // Fallback to Firestore profile check
    }
  }

  if (!profileData) {
    profileData = await fetchUserProfileFromFirestoreRest(firebaseConfig, verified.uid, token);
  }

  const isBootstrapEmail = verified.email?.toLowerCase() === 'ydsolutions95@gmail.com';
  const orgId = profileData?.orgId || 'farmer_trust_main';
  const role: UserRole =
    profileData?.role || (isBootstrapEmail ? 'SYSTEM_ADMIN' : 'READ_ONLY');
  const status = profileData?.status || 'active';
  const allowedOrgIds = profileData?.allowedOrgIds || [orgId];

  return {
    uid: verified.uid,
    email: verified.email,
    displayName: profileData?.displayName || verified.displayName || verified.email || verified.uid,
    orgId,
    allowedOrgIds,
    branch: profileData?.branch,
    branchId: profileData?.branchId,
    role,
    status,
  };
}

async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'مطلوب تسجيل الدخول للوصول إلى واجهة البرمجة.' });
    return;
  }

  try {
    const principal = await resolvePrincipal(token);
    if (principal.status !== 'active') {
      res.status(403).json({ error: 'حساب المستخدم غير نشط.' });
      return;
    }
    req.principal = principal;
    next();
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'فشل التحقق من الهوية.',
    });
  }
}

function assertTenantPermission(principal: AuthenticatedPrincipal, orgId: string): boolean {
  return principal.orgId === orgId || principal.allowedOrgIds.includes(orgId);
}

function requireRolePermission(action: PermissionAction) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const role = req.principal?.role;
    if (!hasPermission(role, action)) {
      res.status(403).json({ error: 'لا تملك الصلاحية الكافية لتنفيذ هذه العملية.' });
      return;
    }
    next();
  };
}

function requireDomainPermission(perm: DomainPermission) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.principal || !hasDomainPermission(req.principal, perm)) {
      res.status(403).json({ error: 'لا تملك الصلاحية التفصيلية المطلوبة لهذا الإجراء.' });
      return;
    }
    next();
  };
}

function isPlaceholderValue(value: string | undefined): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  return trimmed.length === 0 || trimmed.startsWith('MY_') || trimmed.startsWith('CHANGE_ME');
}

function parseQueryFilters(raw: unknown): RepositoryFilter[] {
  if (!raw || typeof raw !== 'string') return [];
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error('معامل التصفية غير صالح.');
  }
  const filters: RepositoryFilter[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const f = item as Record<string, unknown>;
    const field = String(f.field || '').trim();
    const op = String(f.op || '') as RepositoryFilter['op'];
    if (!field || !/^[a-zA-Z0-9_]+$/.test(field)) continue;
    if (op !== '==' && op !== 'in' && op !== 'array-contains') continue;
    filters.push({ field, op, value: f.value });
  }
  return filters;
}

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', async (_req: Request, res: Response) => {
    const dbStatus = await checkDatabaseConnection();
    res.json({
      ok: true,
      app: 'FARMER TRUST ERP',
      timestamp: new Date().toISOString(),
      database: {
        configured: isDatabaseConfigured(),
        connected: dbStatus.connected,
        latencyMs: dbStatus.latencyMs,
        ...(dbStatus.error ? { error: dbStatus.error } : {}),
      },
      aiConfigured: !isPlaceholderValue(process.env.GEMINI_API_KEY),
    });
  });

  app.get('/api/auth/bootstrap-status', async (_req: Request, res: Response) => {
    const databaseConfigured = isDatabaseConfigured();
    const bootPasscodeConfigured =
      !isPlaceholderValue(process.env.ADMIN_BOOT_PASSCODE) &&
      (process.env.ADMIN_BOOT_PASSCODE?.trim().length ?? 0) >= 8;

    if (!databaseConfigured) {
      res.json({
        databaseConfigured: false,
        databaseConnected: false,
        hasPasswordAdmin: false,
        bootPasscodeConfigured,
        databaseError: 'متغير DATABASE_URL غير مضبوط في ملف البيئة .env',
      });
      return;
    }

    const dbStatus = await checkDatabaseConnection();
    let hasPasswordAdmin = false;
    if (dbStatus.connected) {
      try {
        const count = await getPrismaClient().user.count({
          where: { passwordHash: { not: null }, deletedAt: null },
        });
        hasPasswordAdmin = count > 0;
      } catch {
        hasPasswordAdmin = false;
      }
    }

    res.json({
      databaseConfigured,
      databaseConnected: dbStatus.connected,
      hasPasswordAdmin,
      bootPasscodeConfigured,
      ...(dbStatus.error ? { databaseError: dbStatus.error } : {}),
    });
  });

  app.post('/api/auth/bootstrap-admin', async (req: Request, res: Response) => {
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'قاعدة بيانات PostgreSQL غير مهيأة (DATABASE_URL غير مضبوط).' });
      return;
    }
    const { displayName, email, password, orgId } = (req.body || {}) as {
      displayName?: string;
      email?: string;
      password?: string;
      orgId?: string;
    };

    const cleanName = String(displayName || '').trim().slice(0, 120);
    const cleanEmail = String(email || '').trim().toLowerCase();
    const targetOrgId = String(orgId || 'farmer_trust_main').trim() || 'farmer_trust_main';

    if (!cleanName || cleanName.length < 2) {
      res.status(400).json({ error: 'يرجى إدخال اسم المدير الرئيسي (حرفان على الأقل).' });
      return;
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'يرجى إدخال بريد إلكتروني صحيح.' });
      return;
    }
    if (typeof password !== 'string' || password.length < 8) {
      res.status(400).json({ error: 'كلمة المرور يجب أن لا تقل عن 8 أحرف.' });
      return;
    }

    try {
      const passwordHash = hashPassword(password);
      const createdUser = await runSerializableTransaction(async (tx) => {
        const existingPasswordUser = await tx.user.findFirst({
          where: { passwordHash: { not: null }, deletedAt: null },
        });
        if (existingPasswordUser) {
          throw new Error('ADMIN_ALREADY_CLAIMED');
        }

        const existingByEmail = await tx.user.findFirst({
          where: { email: { equals: cleanEmail, mode: 'insensitive' }, deletedAt: null },
        });

        const uid = existingByEmail?.uid || `pg_admin_${generateUuid().slice(0, 12)}`;
        const allowedOrgIds = existingByEmail?.allowedOrgIds?.length
          ? Array.from(new Set([...existingByEmail.allowedOrgIds, targetOrgId]))
          : [targetOrgId];

        const user = await tx.user.upsert({
          where: { uid },
          create: {
            uid,
            displayName: cleanName,
            email: cleanEmail,
            role: 'SYSTEM_ADMIN',
            status: 'active',
            branch: 'المركز الرئيسي',
            orgId: targetOrgId,
            allowedOrgIds,
            passwordHash,
          },
          update: {
            displayName: cleanName,
            email: cleanEmail,
            role: 'SYSTEM_ADMIN',
            status: 'active',
            orgId: targetOrgId,
            allowedOrgIds,
            passwordHash,
          },
        });

        await tx.userPrivateInfo.upsert({
          where: { uid },
          create: { uid, email: cleanEmail },
          update: { email: cleanEmail },
        });

        return user;
      });

      const principal: AuthenticatedPrincipal = {
        uid: createdUser.uid,
        email: createdUser.email || cleanEmail,
        displayName: createdUser.displayName,
        orgId: createdUser.orgId,
        allowedOrgIds: createdUser.allowedOrgIds.length ? createdUser.allowedOrgIds : [createdUser.orgId],
        branch: createdUser.branch || undefined,
        branchId: createdUser.branchId || undefined,
        role: 'SYSTEM_ADMIN',
        status: 'active',
      };

      const token = signAuthToken(
        { uid: principal.uid, orgId: principal.orgId, role: principal.role },
        43200
      );
      res.status(201).json({ token, principal });
    } catch (err) {
      if (err instanceof Error && err.message === 'ADMIN_ALREADY_CLAIMED') {
        res.status(409).json({
          error: 'تم إعداد حساب المدير الرئيسي مسبقاً. يرجى تسجيل الدخول بالبريد وكلمة المرور.',
        });
        return;
      }
      res.status(400).json({
        error: err instanceof Error ? err.message : 'تعذر إنشاء حساب المدير الأولي.',
      });
    }
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    const { email, password, bootPasscode, orgId } = (req.body || {}) as {
      email?: string;
      password?: string;
      bootPasscode?: string;
      orgId?: string;
    };

    if (typeof bootPasscode === 'string' && bootPasscode.trim().length > 0) {
      if (!verifyAdminBootPasscode(bootPasscode)) {
        res.status(401).json({ error: 'رمز التهيئة الإداري غير صحيح أو غير مفعّل في الخادم.' });
        return;
      }
      const targetOrgId = String(orgId || 'farmer_trust_main').trim() || 'farmer_trust_main';
      if (isDatabaseConfigured()) {
        try {
          const prisma = getPrismaClient();
          await prisma.user.upsert({
            where: { uid: 'admin_boot' },
            create: {
              uid: 'admin_boot',
              displayName: 'مسؤول التهيئة (PostgreSQL)',
              role: 'SYSTEM_ADMIN',
              status: 'active',
              branch: 'المركز الرئيسي',
              orgId: targetOrgId,
              allowedOrgIds: [targetOrgId],
            },
            update: {
              status: 'active',
            },
          });
        } catch {
          // Allow boot login even if DB is temporarily migrating
        }
      }
      const principal: AuthenticatedPrincipal = {
        uid: 'admin_boot',
        displayName: 'مسؤول التهيئة (PostgreSQL)',
        orgId: targetOrgId,
        allowedOrgIds: [targetOrgId],
        branch: 'المركز الرئيسي',
        role: 'SYSTEM_ADMIN',
        status: 'active',
      };
      const token = signAuthToken(
        { uid: principal.uid, orgId: principal.orgId, role: principal.role },
        43200
      );
      res.json({ token, principal });
      return;
    }

    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'قاعدة بيانات PostgreSQL غير مهيأة (DATABASE_URL غير مضبوط).' });
      return;
    }

    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || typeof password !== 'string' || password.length === 0) {
      res.status(400).json({ error: 'يرجى إدخال البريد الإلكتروني وكلمة المرور.' });
      return;
    }

    try {
      const prisma = getPrismaClient();
      const userRow = await prisma.user.findFirst({
        where: {
          email: { equals: cleanEmail, mode: 'insensitive' },
          deletedAt: null,
        },
      });

      if (!userRow || !verifyPassword(password, userRow.passwordHash)) {
        res.status(401).json({ error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' });
        return;
      }
      if (userRow.status !== 'active') {
        res.status(403).json({ error: 'حساب المستخدم معطل أو موقوف. تواصل مع مدير النظام.' });
        return;
      }

      const targetOrg = userRow.orgId || 'farmer_trust_main';
      const allowedOrgIds = userRow.allowedOrgIds.length ? userRow.allowedOrgIds : [targetOrg];
      const principal: AuthenticatedPrincipal = {
        uid: userRow.uid,
        email: userRow.email || cleanEmail,
        displayName: userRow.displayName,
        orgId: targetOrg,
        allowedOrgIds,
        branch: userRow.branch || undefined,
        branchId: userRow.branchId || undefined,
        role: (userRow.role as UserRole) || 'READ_ONLY',
        status: userRow.status,
      };
      const token = signAuthToken(
        { uid: principal.uid, orgId: principal.orgId, role: principal.role },
        43200
      );
      res.json({ token, principal });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'تعذر إتمام تسجيل الدخول عبر PostgreSQL.',
      });
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    res.json({ principal: req.principal });
  });

  app.post('/api/auth/users', requireAuth, requireRolePermission('manage'), async (req: AuthenticatedRequest, res: Response) => {
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'قاعدة بيانات PostgreSQL غير مهيأة.' });
      return;
    }
    const {
      uid,
      displayName,
      email,
      phone,
      role,
      status,
      branch,
      branchId,
      orgId,
      allowedOrgIds,
      allowedBranchIds,
      allowedWarehouseIds,
      maxDiscountPercent,
      maxApprovalAmount,
      customPermissions,
      password,
    } = (req.body || {}) as {
      uid?: string;
      displayName?: string;
      email?: string;
      phone?: string;
      role?: UserRole;
      status?: 'active' | 'inactive' | 'suspended';
      branch?: string;
      branchId?: string;
      orgId?: string;
      allowedOrgIds?: string[];
      allowedBranchIds?: string[];
      allowedWarehouseIds?: string[];
      maxDiscountPercent?: number | null;
      maxApprovalAmount?: number | null;
      customPermissions?: DomainPermission[];
      password?: string;
    };

    const cleanName = String(displayName || '').trim().slice(0, 120);
    const cleanEmail = typeof email === 'string' && email.trim() ? email.trim().toLowerCase() : undefined;
    const targetOrgId = String(orgId || req.principal?.orgId || 'farmer_trust_main').trim();
    const targetRole = (role || 'READ_ONLY') as UserRole;
    const targetStatus = status === 'inactive' || status === 'suspended' ? status : 'active';

    if (!req.principal || !assertTenantPermission(req.principal, targetOrgId)) {
      res.status(403).json({ error: 'غير مصرح بإدارة مستخدمي شركة أخرى.' });
      return;
    }
    if (!VALID_ROLES.has(targetRole)) {
      res.status(400).json({ error: 'الدور الوظيفي المحدد غير صالح.' });
      return;
    }
    if (targetRole === 'SYSTEM_ADMIN' && req.principal.role !== 'SYSTEM_ADMIN') {
      res.status(403).json({ error: 'فقط مدير النظام يمكنه منح صلاحية مدير النظام.' });
      return;
    }
    if (!cleanName) {
      res.status(400).json({ error: 'اسم المستخدم مطلوب.' });
      return;
    }
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'صيغة البريد الإلكتروني غير صحيحة.' });
      return;
    }

    let passwordHash: string | undefined;
    if (typeof password === 'string' && password.length > 0) {
      if (password.length < 8) {
        res.status(400).json({ error: 'كلمة المرور يجب أن لا تقل عن 8 أحرف.' });
        return;
      }
      passwordHash = hashPassword(password);
    }

    const targetUid = String(uid || '').trim() || `pg_usr_${generateUuid().slice(0, 12)}`;
    const normalizedAllowed = Array.isArray(allowedOrgIds) && allowedOrgIds.length > 0
      ? Array.from(new Set([...allowedOrgIds.map(String), targetOrgId]))
      : [targetOrgId];

    try {
      const saved = await withPrismaTransaction(async (tx) => {
        if (cleanEmail) {
          const emailConflict = await tx.user.findFirst({
            where: {
              email: { equals: cleanEmail, mode: 'insensitive' },
              deletedAt: null,
              NOT: { uid: targetUid },
            },
          });
          if (emailConflict) {
            throw new Error('البريد الإلكتروني مستخدم مسبقاً لحساب آخر.');
          }
        }

        const existing = await tx.user.findUnique({ where: { uid: targetUid } });
        if (!existing && !passwordHash && !cleanEmail) {
          throw new Error('يرجى إدخال البريد الإلكتروني وكلمة المرور عند إنشاء مستخدم جديد.');
        }

        const user = await tx.user.upsert({
          where: { uid: targetUid },
          create: {
            uid: targetUid,
            displayName: cleanName,
            email: cleanEmail || null,
            phone: phone?.trim() || null,
            role: targetRole,
            status: targetStatus,
            branch: branch?.trim() || null,
            branchId: branchId?.trim() || null,
            orgId: targetOrgId,
            allowedOrgIds: normalizedAllowed,
            allowedBranchIds: Array.isArray(allowedBranchIds) ? allowedBranchIds.map(String) : [],
            allowedWarehouseIds: Array.isArray(allowedWarehouseIds) ? allowedWarehouseIds.map(String) : [],
            maxDiscountPercent:
              maxDiscountPercent !== undefined && maxDiscountPercent !== null
                ? Number(maxDiscountPercent)
                : null,
            maxApprovalAmount:
              maxApprovalAmount !== undefined && maxApprovalAmount !== null
                ? Number(maxApprovalAmount)
                : null,
            customPermissions: Array.isArray(customPermissions) ? customPermissions.map(String) : [],
            ...(passwordHash ? { passwordHash } : {}),
          },
          update: {
            displayName: cleanName,
            ...(cleanEmail !== undefined ? { email: cleanEmail } : {}),
            ...(phone !== undefined ? { phone: phone.trim() || null } : {}),
            role: targetRole,
            status: targetStatus,
            ...(branch !== undefined ? { branch: branch.trim() || null } : {}),
            ...(branchId !== undefined ? { branchId: branchId.trim() || null } : {}),
            orgId: targetOrgId,
            allowedOrgIds: normalizedAllowed,
            ...(allowedBranchIds !== undefined
              ? { allowedBranchIds: allowedBranchIds.map(String) }
              : {}),
            ...(allowedWarehouseIds !== undefined
              ? { allowedWarehouseIds: allowedWarehouseIds.map(String) }
              : {}),
            ...(maxDiscountPercent !== undefined ? { maxDiscountPercent } : {}),
            ...(maxApprovalAmount !== undefined ? { maxApprovalAmount } : {}),
            ...(customPermissions !== undefined
              ? { customPermissions: customPermissions.map(String) }
              : {}),
            ...(passwordHash ? { passwordHash } : {}),
          },
        });

        if (cleanEmail) {
          await tx.userPrivateInfo.upsert({
            where: { uid: targetUid },
            create: { uid: targetUid, email: cleanEmail, phone: phone?.trim() || null },
            update: { email: cleanEmail, phone: phone?.trim() || null },
          });
        }

        return user;
      });

      const { passwordHash: _ignored, ...safeUser } = saved;
      res.json({ ok: true, user: { ...safeUser, id: saved.uid } });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'تعذر حفظ بيانات المستخدم في PostgreSQL.',
      });
    }
  });

  app.post('/api/auth/reset-password', requireAuth, requireRolePermission('manage'), async (req: AuthenticatedRequest, res: Response) => {
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'قاعدة بيانات PostgreSQL غير مهيأة.' });
      return;
    }
    const { uid, newPassword } = (req.body || {}) as { uid?: string; newPassword?: string };
    const targetUid = String(uid || '').trim();
    if (!targetUid) {
      res.status(400).json({ error: 'معرف المستخدم مطلوب.' });
      return;
    }
    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن لا تقل عن 8 أحرف.' });
      return;
    }

    try {
      const prisma = getPrismaClient();
      const targetUser = await prisma.user.findUnique({ where: { uid: targetUid } });
      if (!targetUser || targetUser.deletedAt) {
        res.status(404).json({ error: 'حساب المستخدم غير موجود.' });
        return;
      }
      const allowedTargetOrgs = targetUser.allowedOrgIds?.length ? targetUser.allowedOrgIds : [targetUser.orgId];
      const hasOrgAccess =
        req.principal &&
        (assertTenantPermission(req.principal, targetUser.orgId) ||
          allowedTargetOrgs.some((o) => assertTenantPermission(req.principal!, o)));
      if (!hasOrgAccess) {
        res.status(403).json({ error: 'انتهاك عزل الشركات: غير مصرح بإدارة هذا المستخدم.' });
        return;
      }
      if (targetUser.role === 'SYSTEM_ADMIN' && req.principal?.role !== 'SYSTEM_ADMIN') {
        res.status(403).json({ error: 'فقط مدير النظام يمكنه إعادة تعيين كلمة مرور مدير نظام.' });
        return;
      }

      await prisma.user.update({
        where: { uid: targetUid },
        data: { passwordHash: hashPassword(newPassword) },
      });
      res.json({ ok: true, uid: targetUid });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'تعذر إعادة تعيين كلمة المرور.',
      });
    }
  });

  app.post('/api/auth/change-password', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'قاعدة بيانات PostgreSQL غير مهيأة.' });
      return;
    }
    const { currentPassword, newPassword } = (req.body || {}) as {
      currentPassword?: string;
      newPassword?: string;
    };
    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      res.status(400).json({ error: 'كلمة المرور الجديدة يجب أن لا تقل عن 8 أحرف.' });
      return;
    }
    if (!req.principal?.uid || req.principal.uid === 'admin_boot') {
      res.status(400).json({ error: 'حساب التهيئة المؤقت لا يدعم تغيير كلمة المرور من هنا.' });
      return;
    }

    try {
      const prisma = getPrismaClient();
      const userRow = await prisma.user.findUnique({ where: { uid: req.principal.uid } });
      if (!userRow || userRow.deletedAt) {
        res.status(404).json({ error: 'حساب المستخدم غير موجود.' });
        return;
      }
      if (userRow.passwordHash) {
        if (typeof currentPassword !== 'string' || !verifyPassword(currentPassword, userRow.passwordHash)) {
          res.status(401).json({ error: 'كلمة المرور الحالية غير صحيحة.' });
          return;
        }
      }
      await prisma.user.update({
        where: { uid: req.principal.uid },
        data: { passwordHash: hashPassword(newPassword) },
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'تعذر تحديث كلمة المرور.',
      });
    }
  });

  app.post('/api/auth/session', async (req: Request, res: Response) => {
    const { firebaseIdToken, bootPasscode, uid, orgId, role } = (req.body || {}) as {
      firebaseIdToken?: string;
      bootPasscode?: string;
      uid?: string;
      orgId?: string;
      role?: UserRole;
    };

    try {
      if (firebaseIdToken) {
        const principal = await resolvePrincipal(firebaseIdToken);
        if (principal.status !== 'active') {
          res.status(403).json({ error: 'الحساب معطل أو موقوف.' });
          return;
        }
        const token = signAuthToken({
          uid: principal.uid,
          orgId: principal.orgId,
          role: principal.role,
        });
        res.json({ token, principal });
        return;
      }

      if (bootPasscode && verifyAdminBootPasscode(bootPasscode)) {
        const token = signAuthToken({
          uid: uid || 'admin_boot',
          orgId: orgId || 'farmer_trust_main',
          role: role || 'SYSTEM_ADMIN',
        });
        res.json({ token });
        return;
      }

      res.status(401).json({ error: 'بيانات التحقق غير صالحة لإصدار رمز الجلسة.' });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'تعذر إصدار رمز الجلسة.',
      });
    }
  });

  app.get('/api/erp/:collection', requireAuth, requireRolePermission('view'), async (req: AuthenticatedRequest, res: Response) => {
    const collectionName = String(req.params.collection || '');
    if (!VALID_COLLECTIONS.has(collectionName)) {
      res.status(400).json({ error: 'اسم المجموعة غير مدعوم.' });
      return;
    }
    const orgId = String(req.query.orgId || req.principal?.orgId || 'farmer_trust_main');
    if (!req.principal || !assertTenantPermission(req.principal, orgId)) {
      res.status(403).json({ error: 'انتهاك عزل الشركات: غير مصرح بالوصول لبيانات هذه الشركة.' });
      return;
    }
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'قاعدة بيانات PostgreSQL غير مهيأة (DATABASE_URL غير مضبوط).' });
      return;
    }
    try {
      const extraFilters = parseQueryFilters(req.query.filters);
      const rows = await prismaErpRepository.listByOrg(
        collectionName as CollectionName,
        orgId,
        extraFilters
      );
      res.json({ collection: collectionName, orgId, count: rows.length, data: rows });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'خطأ في قراءة البيانات من PostgreSQL.' });
    }
  });

  app.get('/api/erp/:collection/:id', requireAuth, requireRolePermission('view'), async (req: AuthenticatedRequest, res: Response) => {
    const collectionName = String(req.params.collection || '');
    const id = String(req.params.id || '').trim();
    if (!VALID_COLLECTIONS.has(collectionName) || !id) {
      res.status(400).json({ error: 'معلمات الطلب غير صالحة.' });
      return;
    }
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'قاعدة بيانات PostgreSQL غير مهيأة (DATABASE_URL غير مضبوط).' });
      return;
    }
    try {
      const record = await prismaErpRepository.getById<Record<string, unknown>>(
        collectionName as CollectionName,
        id
      );
      if (!record) {
        res.status(404).json({ error: 'السجل غير موجود.' });
        return;
      }
      const rowOrg = typeof record.orgId === 'string' ? record.orgId : req.principal!.orgId;
      const allowedOrgs = Array.isArray(record.allowedOrgIds) ? record.allowedOrgIds.map(String) : [];
      const hasOrgAccess =
        req.principal &&
        (assertTenantPermission(req.principal, rowOrg) ||
          allowedOrgs.some((o) => assertTenantPermission(req.principal!, o)));
      if (!hasOrgAccess) {
        res.status(403).json({ error: 'انتهاك عزل الشركات: غير مصرح بالوصول لهذا السجل.' });
        return;
      }
      res.json({ collection: collectionName, id, data: record });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'خطأ في قراءة السجل من PostgreSQL.' });
    }
  });

  app.post('/api/erp/batch', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'قاعدة بيانات PostgreSQL غير مهيأة (DATABASE_URL غير مضبوط).' });
      return;
    }
    const { ops } = (req.body || {}) as { ops?: BatchOperationInput[] };
    if (!Array.isArray(ops) || ops.length === 0) {
      res.status(400).json({ error: 'قائمة العمليات مطلوبة لتنفيذ المعاملة.' });
      return;
    }
    if (ops.length > 500) {
      res.status(400).json({ error: 'تجاوزت المعاملة الحد الأقصى المسموح به (500 عملية).' });
      return;
    }

    const principal = req.principal!;
    try {
      for (const op of ops) {
        if (!op || !VALID_COLLECTIONS.has(op.collectionName) || !String(op.id || '').trim()) {
          res.status(400).json({ error: 'تحتوي المعاملة على عملية أو مجموعة غير صالحة.' });
          return;
        }
        if (op.collectionName === 'users' && !hasPermission(principal.role, 'manage')) {
          res.status(403).json({ error: 'لا تملك صلاحية تعديل حسابات المستخدمين.' });
          return;
        }
        if (op.kind === 'delete') {
          if (!hasPermission(principal.role, 'hard_delete')) {
            res.status(403).json({ error: 'لا تملك صلاحية الحذف النهائي.' });
            return;
          }
          const existing = await prismaErpRepository.getById<{ orgId?: string; status?: string; isSystem?: boolean }>(
            op.collectionName,
            op.id
          );
          if (existing) {
            if (existing.orgId && !assertTenantPermission(principal, existing.orgId)) {
              res.status(403).json({ error: 'انتهاك عزل الشركات.' });
              return;
            }
            if (existing.status === 'posted' || existing.status === 'reversed' || existing.isSystem) {
              res.status(400).json({ error: 'لا يمكن حذف سجل مرحّل أو نظامي نهائياً.' });
              return;
            }
          }
        } else if (op.kind === 'update') {
          const patch = op.patch || {};
          if ('deletedAt' in patch) {
            const action: PermissionAction = patch.deletedAt === null ? 'restore' : 'delete';
            if (!hasPermission(principal.role, action)) {
              res.status(403).json({ error: 'لا تملك الصلاحية الكافية لتنفيذ الحذف أو الاسترجاع.' });
              return;
            }
          } else if (!hasPermission(principal.role, 'update')) {
            res.status(403).json({ error: 'لا تملك صلاحية التعديل.' });
            return;
          }
          const existing = await prismaErpRepository.getById<{ orgId?: string; status?: string }>(
            op.collectionName,
            op.id
          );
          if (existing?.orgId && !assertTenantPermission(principal, existing.orgId)) {
            res.status(403).json({ error: 'انتهاك عزل الشركات.' });
            return;
          }
          if (existing && 'deletedAt' in patch && patch.deletedAt !== null && (existing.status === 'posted' || existing.status === 'reversed')) {
            res.status(400).json({ error: 'لا يمكن حذف مستند مرحّل أو معكوس. استخدم العكس المحاسبي.' });
            return;
          }
        } else if (op.kind === 'set') {
          const data = op.data || {};
          const targetOrg = String(data.orgId || principal.orgId || 'farmer_trust_main');
          if (!assertTenantPermission(principal, targetOrg)) {
            res.status(403).json({ error: 'انتهاك عزل الشركات: غير مصرح بالكتابة لهذه الشركة.' });
            return;
          }
          if (op.collectionName === 'audit_logs') {
            if (principal.role === 'READ_ONLY') {
              res.status(403).json({ error: 'حساب القراءة فقط غير مخول لتسجيل العمليات.' });
              return;
            }
          } else if (!hasPermission(principal.role, 'create') && !hasPermission(principal.role, 'update')) {
            res.status(403).json({ error: 'لا تملك صلاحية الإضافة أو الحفظ.' });
            return;
          }
        }
      }

      await prismaErpRepository.runTransaction((uow) => {
        for (const op of ops) {
          if (op.kind === 'set') {
            const data = { ...(op.data || {}) };
            if (!data.orgId && op.collectionName !== 'companies') {
              data.orgId = principal.orgId;
            }
            uow.set(op.collectionName, op.id, data, { merge: op.merge });
          } else if (op.kind === 'update') {
            uow.update(op.collectionName, op.id, op.patch || {});
          } else if (op.kind === 'delete') {
            uow.delete(op.collectionName, op.id);
          }
        }
      });

      res.json({ ok: true, count: ops.length });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'تعذر تنفيذ المعاملة في PostgreSQL.' });
    }
  });

  app.post('/api/erp/:collection', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const collectionName = String(req.params.collection || '');
    if (!VALID_COLLECTIONS.has(collectionName)) {
      res.status(400).json({ error: 'اسم المجموعة غير مدعوم.' });
      return;
    }
    if (!req.principal) {
      res.status(401).json({ error: 'مطلوب تسجيل الدخول.' });
      return;
    }
    if (collectionName === 'users' && !hasPermission(req.principal.role, 'manage')) {
      res.status(403).json({ error: 'لا تملك صلاحية تعديل حسابات المستخدمين.' });
      return;
    }
    if (collectionName === 'audit_logs') {
      if (req.principal.role === 'READ_ONLY') {
        res.status(403).json({ error: 'حساب القراءة فقط غير مخول.' });
        return;
      }
    } else if (!hasPermission(req.principal.role, 'create')) {
      res.status(403).json({ error: 'لا تملك الصلاحية الكافية لتنفيذ هذه العملية.' });
      return;
    }
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'قاعدة بيانات PostgreSQL غير مهيأة (DATABASE_URL غير مضبوط).' });
      return;
    }
    const body = (req.body || {}) as { id?: string; data?: Record<string, unknown>; merge?: boolean };
    const id = String(body.id || body.data?.id || '').trim();
    const recordData = body.data;
    if (!id || !recordData || typeof recordData !== 'object') {
      res.status(400).json({ error: 'المعرف والبيانات مطلوبان للحفظ.' });
      return;
    }
    const targetOrgId = String(recordData.orgId || req.principal.orgId || 'farmer_trust_main');
    if (!assertTenantPermission(req.principal, targetOrgId)) {
      res.status(403).json({ error: 'انتهاك عزل الشركات: غير مصرح بالكتابة لهذه الشركة.' });
      return;
    }
    try {
      await prismaErpRepository.upsert(
        collectionName as CollectionName,
        id,
        { ...recordData, orgId: targetOrgId },
        { merge: Boolean(body.merge) }
      );
      res.json({ ok: true, collection: collectionName, id });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'تعذر حفظ السجل في PostgreSQL.' });
    }
  });

  app.patch('/api/erp/:collection/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const collectionName = String(req.params.collection || '');
    const id = String(req.params.id || '').trim();
    if (!VALID_COLLECTIONS.has(collectionName) || !id) {
      res.status(400).json({ error: 'معلمات التحديث غير صالحة.' });
      return;
    }
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'قاعدة بيانات PostgreSQL غير مهيأة (DATABASE_URL غير مضبوط).' });
      return;
    }
    const body = (req.body || {}) as { patch?: Record<string, unknown> };
    const patch = body.patch || (req.body as Record<string, unknown>);
    if (!patch || typeof patch !== 'object') {
      res.status(400).json({ error: 'حقول التحديث مطلوبة.' });
      return;
    }
    const principal = req.principal!;
    const patchKeys = Object.keys(patch);
    const isSelfShortcutOnlyPatch =
      collectionName === 'users' &&
      id === principal.uid &&
      patchKeys.length > 0 &&
      patchKeys.every((k) => k === 'customShortcuts' || k === 'updatedAt' || k === 'displayName');

    if (collectionName === 'users' && !isSelfShortcutOnlyPatch && !hasPermission(principal.role, 'manage')) {
      res.status(403).json({ error: 'لا تملك صلاحية تعديل حسابات المستخدمين.' });
      return;
    }
    if (!isSelfShortcutOnlyPatch) {
      if ('deletedAt' in patch) {
        const action: PermissionAction = patch.deletedAt === null ? 'restore' : 'delete';
        if (!hasPermission(principal.role, action)) {
          res.status(403).json({ error: 'لا تملك الصلاحية الكافية لتنفيذ الحذف أو الاسترجاع.' });
          return;
        }
      } else if (!hasPermission(principal.role, 'update')) {
        res.status(403).json({ error: 'لا تملك صلاحية التعديل.' });
        return;
      }
    }

    try {
      const existing = await prismaErpRepository.getById<{ orgId?: string; status?: string; isSystem?: boolean }>(
        collectionName as CollectionName,
        id
      );
      if (!existing) {
        res.status(404).json({ error: 'السجل غير موجود.' });
        return;
      }
      if (existing.orgId && !assertTenantPermission(principal, existing.orgId)) {
        res.status(403).json({ error: 'انتهاك عزل الشركات: لا يمكن تعديل سجل من شركة أخرى.' });
        return;
      }
      if ('deletedAt' in patch && patch.deletedAt !== null && (existing.status === 'posted' || existing.status === 'reversed' || existing.isSystem)) {
        res.status(400).json({ error: 'لا يمكن حذف مستند مرحّل أو نظامي. استخدم العكس المحاسبي.' });
        return;
      }
      await prismaErpRepository.updateFields(collectionName as CollectionName, id, patch);
      res.json({ ok: true, collection: collectionName, id });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'تعذر تحديث السجل في PostgreSQL.' });
    }
  });

  app.delete('/api/erp/:collection/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const collectionName = String(req.params.collection || '');
    const id = String(req.params.id || '').trim();
    const isHard = req.query.hard === '1' || req.query.hard === 'true';
    const requiredPerm: PermissionAction = isHard ? 'hard_delete' : 'delete';
    if (!req.principal || !hasPermission(req.principal.role, requiredPerm)) {
      res.status(403).json({ error: 'لا تملك الصلاحية الكافية لتنفيذ الحذف.' });
      return;
    }
    if (!VALID_COLLECTIONS.has(collectionName) || !id) {
      res.status(400).json({ error: 'معلمات الحذف غير صالحة.' });
      return;
    }
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'قاعدة بيانات PostgreSQL غير مهيأة (DATABASE_URL غير مضبوط).' });
      return;
    }
    try {
      const existing = await prismaErpRepository.getById<{ orgId?: string; status?: string; isSystem?: boolean }>(
        collectionName as CollectionName,
        id
      );
      if (!existing) {
        res.status(404).json({ error: 'السجل غير موجود.' });
        return;
      }
      if (!req.principal || (existing.orgId && !assertTenantPermission(req.principal, existing.orgId))) {
        res.status(403).json({ error: 'انتهاك عزل الشركات: لا يمكن حذف سجل من شركة أخرى.' });
        return;
      }
      if (existing.status === 'posted' || existing.status === 'reversed' || existing.isSystem) {
        res.status(400).json({ error: 'لا يمكن حذف مستند مرحّل أو نظامي. استخدم العكس المحاسبي.' });
        return;
      }
      if (isHard) {
        await prismaErpRepository.hardDelete(collectionName as CollectionName, id);
      } else {
        const reason = String(req.query.reason || 'حذف منطقي عبر واجهة البرمجة');
        await prismaErpRepository.softDelete(collectionName as CollectionName, id, req.principal.uid, reason);
      }
      res.json({ ok: true, id });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'تعذر تنفيذ الحذف.' });
    }
  });

  app.post('/api/backup/encrypt', requireAuth, requireRolePermission('manage'), (req: AuthenticatedRequest, res: Response) => {
    if (isPlaceholderValue(process.env.BACKUP_ENCRYPTION_KEY)) {
      res.status(503).json({ error: 'مفتاح التشفير BACKUP_ENCRYPTION_KEY غير مهيأ على الخادم.' });
      return;
    }
    const { payload } = (req.body || {}) as { payload?: string };
    if (typeof payload !== 'string' || payload.length === 0) {
      res.status(400).json({ error: 'محتوى النسخة الاحتياطية مطلوب.' });
      return;
    }
    try {
      const encrypted = encryptBackupPayload(payload);
      res.json({ encrypted });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'فشل تشفير النسخة الاحتياطية.' });
    }
  });

  app.post('/api/backup/decrypt', requireAuth, requireRolePermission('manage'), (req: AuthenticatedRequest, res: Response) => {
    if (isPlaceholderValue(process.env.BACKUP_ENCRYPTION_KEY)) {
      res.status(503).json({ error: 'مفتاح التشفير BACKUP_ENCRYPTION_KEY غير مهيأ على الخادم.' });
      return;
    }
    const { envelope } = (req.body || {}) as { envelope?: string };
    if (typeof envelope !== 'string' || envelope.length === 0) {
      res.status(400).json({ error: 'ملف النسخة المشفرة مطلوب.' });
      return;
    }
    try {
      const plaintext = decryptBackupPayload(envelope);
      res.json({ plaintext });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'تعذر فك تشفير النسخة الاحتياطية أو الملف تالف.' });
    }
  });

  const SERVER_BACKUP_COLLECTIONS: CollectionName[] = [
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
    'warehouses',
    'warehouse_locations',
    'product_unit_conversions',
    'consignments',
    'inventory_movements',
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
    'invoices',
    'loans',
    'settlements',
    'vouchers',
    'cashbox_closures',
    'journal_entries',
  ];

  async function buildServerBackupSnapshotJson(orgId: string): Promise<{ jsonText: string; recordCount: number }> {
    const snapshot: Record<string, unknown[]> = {};
    let recordCount = 0;
    for (const colName of SERVER_BACKUP_COLLECTIONS) {
      const rows = await prismaErpRepository.listByOrg<Record<string, unknown>>(colName, orgId);
      snapshot[colName] = rows.map((row) => {
        const copy = { ...row };
        delete copy.createdAt;
        delete copy.updatedAt;
        return copy;
      });
      recordCount += snapshot[colName].length;
    }
    return {
      jsonText: JSON.stringify(
        {
          app: 'FARMER TRUST ERP',
          version: '2.0',
          exportedAt: new Date().toISOString(),
          orgId,
          collections: snapshot,
        },
        null,
        2
      ),
      recordCount,
    };
  }

  app.get('/api/backups/scheduled', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.principal || (!hasPermission(req.principal.role, 'manage') && req.principal.role !== 'AUDITOR')) {
      res.status(403).json({ error: 'لا تملك صلاحية استعراض سجل النسخ الاحتياطي.' });
      return;
    }
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'قاعدة بيانات PostgreSQL غير مهيأة.' });
      return;
    }
    const orgId = String(req.query.orgId || req.principal.orgId || 'farmer_trust_main');
    if (!assertTenantPermission(req.principal, orgId)) {
      res.status(403).json({ error: 'انتهاك عزل الشركات.' });
      return;
    }
    try {
      const prisma = getPrismaClient();
      const rows = await prisma.scheduledBackup.findMany({
        where: { orgId },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
          id: true,
          orgId: true,
          createdBy: true,
          triggerType: true,
          encrypted: true,
          recordCount: true,
          sizeBytes: true,
          notes: true,
          createdAt: true,
        },
      });
      res.json({
        backups: rows.map((r) => ({
          id: r.id,
          orgId: r.orgId,
          triggerType: r.triggerType === 'manual' ? 'manual' : 'scheduled',
          status: 'success' as const,
          recordCount: r.recordCount,
          byteSize: r.sizeBytes,
          encrypted: r.encrypted,
          createdBy: r.createdBy,
          createdAt: r.createdAt.toISOString(),
          notes: r.notes || undefined,
        })),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'تعذر جلب سجل النسخ الاحتياطي.' });
    }
  });

  app.post('/api/backups/run-now', requireAuth, requireRolePermission('manage'), async (req: AuthenticatedRequest, res: Response) => {
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'قاعدة بيانات PostgreSQL غير مهيأة.' });
      return;
    }
    const { orgId: rawOrgId, triggerType, encrypt, retentionCount, schedule } = (req.body || {}) as {
      orgId?: string;
      triggerType?: 'manual' | 'scheduled';
      encrypt?: boolean;
      retentionCount?: number;
      schedule?: Record<string, unknown>;
    };
    const orgId = String(rawOrgId || req.principal?.orgId || 'farmer_trust_main');
    if (!req.principal || !assertTenantPermission(req.principal, orgId)) {
      res.status(403).json({ error: 'انتهاك عزل الشركات.' });
      return;
    }

    try {
      const prisma = getPrismaClient();
      const { jsonText, recordCount } = await buildServerBackupSnapshotJson(orgId);
      const wantEncrypt = Boolean(encrypt) && !isPlaceholderValue(process.env.BACKUP_ENCRYPTION_KEY);
      const payloadText = wantEncrypt ? encryptBackupPayload(jsonText) : jsonText;
      const sizeBytes = Buffer.byteLength(payloadText, 'utf8');
      const id = generateUuid();
      const now = new Date();
      const nowIso = now.toISOString();

      const created = await prisma.scheduledBackup.create({
        data: {
          id,
          orgId,
          createdBy: req.principal.uid,
          triggerType: triggerType === 'manual' ? 'manual' : 'scheduled',
          encrypted: wantEncrypt,
          recordCount,
          sizeBytes,
          payloadText,
          notes: triggerType === 'manual' ? 'نسخة احتياطية يدوية فورية' : 'نسخة احتياطية مجدولة تلقائياً',
        },
      });

      const keep = Math.max(1, Math.min(100, Number(retentionCount) || 7));
      const allForOrg = await prisma.scheduledBackup.findMany({
        where: { orgId },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      });
      if (allForOrg.length > keep) {
        const staleIds = allForOrg.slice(keep).map((r) => r.id);
        await prisma.scheduledBackup.deleteMany({
          where: { id: { in: staleIds } },
        });
      }

      const normalizedSchedule = normalizeBackupSchedule(schedule as Partial<Record<string, unknown>>);
      const nextSchedule = {
        ...normalizedSchedule,
        lastRunAt: nowIso,
        nextRunAt: computeNextBackupRunAt(normalizedSchedule, now),
      };
      await prisma.company.updateMany({
        where: { orgId },
        data: { backupSchedule: nextSchedule as unknown as object },
      });

      res.json({
        backup: {
          id: created.id,
          orgId: created.orgId,
          triggerType: created.triggerType === 'manual' ? 'manual' : 'scheduled',
          status: 'success' as const,
          recordCount: created.recordCount,
          byteSize: created.sizeBytes,
          encrypted: created.encrypted,
          createdBy: created.createdBy,
          createdAt: created.createdAt.toISOString(),
          notes: created.notes || undefined,
        },
        backupSchedule: nextSchedule,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'تعذر إنشاء النسخة الاحتياطية.' });
    }
  });

  app.get('/api/backups/scheduled/:id/download', requireAuth, requireRolePermission('manage'), async (req: AuthenticatedRequest, res: Response) => {
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'قاعدة بيانات PostgreSQL غير مهيأة.' });
      return;
    }
    const id = String(req.params.id || '').trim();
    try {
      const prisma = getPrismaClient();
      const row = await prisma.scheduledBackup.findUnique({ where: { id } });
      if (!row) {
        res.status(404).json({ error: 'النسخة الاحتياطية غير موجودة.' });
        return;
      }
      if (!req.principal || !assertTenantPermission(req.principal, row.orgId)) {
        res.status(403).json({ error: 'انتهاك عزل الشركات.' });
        return;
      }
      const datePart = row.createdAt.toISOString().slice(0, 16).replace(/[:T]/g, '-');
      res.json({
        filename: `farmer-trust-pg-backup-${datePart}${row.encrypted ? '.enc' : ''}.json`,
        content: row.payloadText,
        encrypted: row.encrypted,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'تعذر تنزيل النسخة الاحتياطية.' });
    }
  });

  app.post('/api/backups/scheduled/:id/restore', requireAuth, requireRolePermission('manage'), async (req: AuthenticatedRequest, res: Response) => {
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'قاعدة بيانات PostgreSQL غير مهيأة.' });
      return;
    }
    const id = String(req.params.id || '').trim();
    try {
      const prisma = getPrismaClient();
      const row = await prisma.scheduledBackup.findUnique({ where: { id } });
      if (!row) {
        res.status(404).json({ error: 'النسخة الاحتياطية غير موجودة.' });
        return;
      }
      if (!req.principal || !assertTenantPermission(req.principal, row.orgId)) {
        res.status(403).json({ error: 'انتهاك عزل الشركات.' });
        return;
      }

      const plaintext = row.encrypted ? decryptBackupPayload(row.payloadText) : row.payloadText;
      const parsed = JSON.parse(plaintext) as {
        app?: string;
        collections?: Record<string, Record<string, unknown>[]>;
      };
      if (!parsed || parsed.app !== 'FARMER TRUST ERP' || !parsed.collections) {
        res.status(400).json({ error: 'ملف النسخة الاحتياطية غير صالح.' });
        return;
      }

      const safety = await buildServerBackupSnapshotJson(row.orgId);
      await prisma.scheduledBackup.create({
        data: {
          id: generateUuid(),
          orgId: row.orgId,
          createdBy: req.principal.uid,
          triggerType: 'manual',
          encrypted: false,
          recordCount: safety.recordCount,
          sizeBytes: Buffer.byteLength(safety.jsonText, 'utf8'),
          payloadText: safety.jsonText,
          notes: 'نسخة أمان تلقائية قبل استعادة نسخة مجدولة',
        },
      });

      const restoreOps: { colName: CollectionName; id: string; data: Record<string, unknown> }[] = [];
      for (const colName of SERVER_BACKUP_COLLECTIONS) {
        const items = parsed.collections[colName] || [];
        for (const item of items) {
          const itemId = String(item.id || generateUuid());
          restoreOps.push({
            colName,
            id: itemId,
            data: {
              ...item,
              id: itemId,
              orgId: row.orgId,
              createdBy: String(item.createdBy || req.principal.uid),
            },
          });
        }
      }

      for (let i = 0; i < restoreOps.length; i += 250) {
        const slice = restoreOps.slice(i, i + 250);
        await prismaErpRepository.runTransaction((uow) => {
          for (const op of slice) {
            uow.set(op.colName, op.id, op.data);
          }
        });
      }

      res.json({ ok: true, restoredCount: restoreOps.length });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'تعذر استعادة النسخة الاحتياطية.' });
    }
  });

  app.delete('/api/backups/scheduled/:id', requireAuth, requireRolePermission('manage'), async (req: AuthenticatedRequest, res: Response) => {
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'قاعدة بيانات PostgreSQL غير مهيأة.' });
      return;
    }
    const id = String(req.params.id || '').trim();
    try {
      const prisma = getPrismaClient();
      const row = await prisma.scheduledBackup.findUnique({ where: { id } });
      if (!row) {
        res.status(404).json({ error: 'النسخة الاحتياطية غير موجودة.' });
        return;
      }
      if (!req.principal || !assertTenantPermission(req.principal, row.orgId)) {
        res.status(403).json({ error: 'انتهاك عزل الشركات.' });
        return;
      }
      await prisma.scheduledBackup.delete({ where: { id } });
      res.json({ ok: true, id });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'تعذر حذف النسخة الاحتياطية.' });
    }
  });

  app.post('/api/ai/assistant', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    if (!req.principal || req.principal.role === 'READ_ONLY') {
      res.status(403).json({ error: 'حساب القراءة فقط غير مخول لاستخدام المساعد المالي الذكي.' });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (isPlaceholderValue(apiKey)) {
      res.status(503).json({
        error: 'خدمة المساعد الذكي غير مفعّلة: لم يتم إعداد مفتاح GEMINI_API_KEY على الخادم.',
      });
      return;
    }

    const { question, context } = (req.body || {}) as {
      question?: string;
      context?: Record<string, unknown>;
    };
    const cleanQuestion = typeof question === 'string' ? question.trim().slice(0, 2000) : '';
    if (!cleanQuestion) {
      res.status(400).json({ error: 'يرجى كتابة سؤال أو اختيار تحليل مطلوب.' });
      return;
    }

    const serializedContext = JSON.stringify(context || {}).slice(0, 24000);

    try {
      const ai = new GoogleGenAI({
        apiKey: apiKey!.trim(),
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const systemInstruction = [
        'أنت المساعد المحاسبي والمالي الذكي لنظام FARMER TRUST ERP الخاص بإدارة وكالات أمانات المزارعين والمبيعات والمخزون والتسويات والقروض.',
        'أجب دائماً باللغة العربية الفصحى المهنية المختصرة والواضحة بنقاط منظمة.',
        'التزم بالحياد المحاسبي الصارم: اعتمد فقط على الأرقام والحقائق المرفقة في سياق البيانات (JSON).',
        'يُمنع منعاً باتاً اختلاق أرقام أو أسماء مستندات غير موجودة في السياق؛ إذا نقصت معلومة اذكر ذلك بوضوح.',
        'دورك استشاري وتدقيقي فقط (للقراءة والتحليل)، ولا تُنشئ قيوداً أو تعدّل أرصدة تلقائياً.',
        'عند وجود شذوذ أو ملاحظة مالية (مثل فواتير مسودة، فروق صناديق، قروض متأخرة، أو تفاوت مخزون) اذكر الرقم والمستند الموصى بمراجعته وسبب التنبيه.',
      ].join(' ');

      const prompt = [
        'ملخص بيانات الشركة والعمليات الحالية (JSON):',
        serializedContext,
        '',
        `طلب المراجع/المستخدم: ${cleanQuestion}`,
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction,
        },
      });

      res.json({
        answer: response.text || 'لم يتم استلام رد من النموذج الذكي.',
        model: 'gemini-4-hydrogen',
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'تعذر الاتصال بخدمة التحليل الذكي حالياً.',
      });
    }
  });

  app.get(
    '/api/inventory/positions',
    requireAuth,
    requireDomainPermission('inventory.view'),
    async (req: AuthenticatedRequest, res: Response) => {
      if (!isDatabaseConfigured()) {
        res.status(503).json({ error: 'قاعدة بيانات PostgreSQL غير مهيأة.' });
        return;
      }
      const orgId = String(req.query.orgId || req.principal!.orgId || 'farmer_trust_main');
      if (!assertTenantPermission(req.principal!, orgId)) {
        res.status(403).json({ error: 'انتهاك عزل الشركات.' });
        return;
      }
      const warehouseFilter = String(req.query.warehouseId || '').trim();
      const ownershipFilter = String(req.query.ownership || '').trim();
      if (warehouseFilter && !canAccessWarehouse(req.principal, warehouseFilter)) {
        res.status(403).json({ error: 'غير مصرح بالوصول إلى هذا المستودع.' });
        return;
      }
      try {
        const [movements, reservations, warehouses, produceItems, costLayers] = await Promise.all([
          prismaErpRepository.listByOrg<InventoryMovement>('inventory_movements', orgId),
          prismaErpRepository.listByOrg<StockReservation>('stock_reservations', orgId),
          prismaErpRepository.listByOrg<Warehouse>('warehouses', orgId),
          prismaErpRepository.listByOrg<ProduceItem>('produce_items', orgId),
          prismaErpRepository.listByOrg<InventoryCostLayer>('inventory_cost_layers', orgId),
        ]);
        const canSeeCosts = canViewInventoryCosts(req.principal);
        const positions = computeWarehouseStockPositions({
          movements,
          reservations,
          warehouses,
          produceItems,
          costLayers,
        })
          .filter((p) => (!warehouseFilter || p.warehouseId === warehouseFilter))
          .filter((p) => (!ownershipFilter || p.ownership === ownershipFilter))
          .filter((p) => canAccessWarehouse(req.principal, p.warehouseId))
          .map((p) =>
            canSeeCosts
              ? p
              : { ...p, avgUnitCost: 0, totalStockValue: 0 }
          );
        res.json({ orgId, count: positions.length, data: positions });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'تعذر احتساب أرصدة المخزون.' });
      }
    }
  );

  app.get(
    '/api/reports/inventory-gl-reconciliation',
    requireAuth,
    requireDomainPermission('reports.reconcile.view'),
    async (req: AuthenticatedRequest, res: Response) => {
      if (!isDatabaseConfigured()) {
        res.status(503).json({ error: 'قاعدة بيانات PostgreSQL غير مهيأة.' });
        return;
      }
      const orgId = String(req.query.orgId || req.principal!.orgId || 'farmer_trust_main');
      if (!assertTenantPermission(req.principal!, orgId)) {
        res.status(403).json({ error: 'انتهاك عزل الشركات.' });
        return;
      }
      try {
        const [movements, reservations, warehouses, produceItems, costLayers, chartAccounts, journalEntries] =
          await Promise.all([
            prismaErpRepository.listByOrg<InventoryMovement>('inventory_movements', orgId),
            prismaErpRepository.listByOrg<StockReservation>('stock_reservations', orgId),
            prismaErpRepository.listByOrg<Warehouse>('warehouses', orgId),
            prismaErpRepository.listByOrg<ProduceItem>('produce_items', orgId),
            prismaErpRepository.listByOrg<InventoryCostLayer>('inventory_cost_layers', orgId),
            prismaErpRepository.listByOrg('chart_accounts', orgId),
            prismaErpRepository.listByOrg('journal_entries', orgId),
          ]);
        const positions = computeWarehouseStockPositions({
          movements,
          reservations,
          warehouses,
          produceItems,
          costLayers,
        });
        const report = computeInventoryGlReconciliation({
          stockPositions: positions,
          chartAccounts: chartAccounts as never[],
          journalEntries: journalEntries as never[],
        });
        res.json({ orgId, report });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'تعذر مطابقة المخزون مع الأستاذ العام.' });
      }
    }
  );

  const COMMERCIAL_COLLECTION_ROUTE_MAP: Record<string, { col: CollectionName; perm: DomainPermission }> = {
    warehouses: { col: 'warehouses', perm: 'warehouses.view' },
    'warehouse-locations': { col: 'warehouse_locations', perm: 'warehouses.view' },
    'product-unit-conversions': { col: 'product_unit_conversions', perm: 'warehouses.view' },
    'purchase-requests': { col: 'purchase_requests', perm: 'purchases.view' },
    'purchase-orders': { col: 'purchase_orders', perm: 'purchases.view' },
    'goods-receipts': { col: 'goods_receipts', perm: 'purchases.view' },
    'purchase-invoices': { col: 'purchase_invoices', perm: 'purchases.view' },
    'purchase-returns': { col: 'purchase_returns', perm: 'purchases.view' },
    'supplier-notes': { col: 'supplier_notes', perm: 'purchases.view' },
    'sales-quotations': { col: 'sales_quotations', perm: 'sales.view' },
    'sales-orders': { col: 'sales_orders', perm: 'sales.view' },
    'sales-deliveries': { col: 'sales_deliveries', perm: 'sales.view' },
    'commercial-sales-invoices': { col: 'commercial_sales_invoices', perm: 'sales.view' },
    'sales-returns': { col: 'sales_returns', perm: 'sales.view' },
    'stock-transfers': { col: 'stock_transfers', perm: 'inventory.view' },
    'stock-counts': { col: 'stock_counts', perm: 'inventory.view' },
    'inventory-adjustments': { col: 'inventory_adjustments', perm: 'inventory.view' },
    'ownership-conversions': { col: 'ownership_conversions', perm: 'inventory.view' },
  };

  app.get('/api/commercial/:resource', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const resource = String(req.params.resource || '');
    const meta = COMMERCIAL_COLLECTION_ROUTE_MAP[resource];
    if (!meta) {
      res.status(404).json({ error: 'المسار التجاري المطلوب غير معرف.' });
      return;
    }
    if (!req.principal || !hasDomainPermission(req.principal, meta.perm)) {
      res.status(403).json({ error: 'لا تملك صلاحية عرض هذه المستندات.' });
      return;
    }
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'قاعدة بيانات PostgreSQL غير مهيأة.' });
      return;
    }
    const orgId = String(req.query.orgId || req.principal.orgId || 'farmer_trust_main');
    if (!assertTenantPermission(req.principal, orgId)) {
      res.status(403).json({ error: 'انتهاك عزل الشركات.' });
      return;
    }
    try {
      const rows = await prismaErpRepository.listByOrg<Record<string, unknown>>(meta.col, orgId);
      const filtered = rows.filter((r) => {
        if (r.deletedAt) return false;
        const whId = typeof r.warehouseId === 'string' ? r.warehouseId : undefined;
        return !whId || canAccessWarehouse(req.principal, whId);
      });
      res.json({ resource, orgId, count: filtered.length, data: filtered });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'تعذر جلب المستندات التجارية.' });
    }
  });

  app.post('/api/commercial/:resource', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const resource = String(req.params.resource || '');
    const meta = COMMERCIAL_COLLECTION_ROUTE_MAP[resource];
    if (!meta) {
      res.status(404).json({ error: 'المسار التجاري المطلوب غير معرف.' });
      return;
    }
    if (!req.principal || !hasPermission(req.principal.role, 'create')) {
      res.status(403).json({ error: 'لا تملك صلاحية إنشاء أو حفظ هذا المستند.' });
      return;
    }
    if (!isDatabaseConfigured()) {
      res.status(503).json({ error: 'قاعدة بيانات PostgreSQL غير مهيأة.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const id = String(body.id || generateUuid()).trim();
    const targetOrgId = String(body.orgId || req.principal.orgId || 'farmer_trust_main');
    if (!assertTenantPermission(req.principal, targetOrgId)) {
      res.status(403).json({ error: 'انتهاك عزل الشركات.' });
      return;
    }
    const whId = typeof body.warehouseId === 'string' ? body.warehouseId : undefined;
    if (whId && !canAccessWarehouse(req.principal, whId)) {
      res.status(403).json({ error: 'غير مصرح بتنفيذ عمليات على هذا المستودع.' });
      return;
    }
    try {
      if (meta.col === 'purchase_invoices' && typeof body.supplierInvoiceNo === 'string' && body.supplierInvoiceNo.trim()) {
        const existing = await prismaErpRepository.listByOrg<PurchaseInvoice>('purchase_invoices', targetOrgId, [
          { field: 'supplierInvoiceNo', op: '==', value: body.supplierInvoiceNo.trim() },
        ]);
        const dup = existing.find(
          (r) =>
            !r.deletedAt &&
            r.id !== id &&
            r.supplierId === String(body.supplierId || '') &&
            r.status !== 'cancelled' &&
            r.status !== 'reversed'
        );
        if (dup) {
          res.status(409).json({ error: `رقم فاتورة المورد (${body.supplierInvoiceNo}) مسجل مسبقاً لنفس المورد.` });
          return;
        }
      }
      if (meta.col === 'commercial_sales_invoices' && body.customerId) {
        const existingCust = await prismaErpRepository.getById<Record<string, unknown>>('customers', String(body.customerId));
        const limit = Number(existingCust?.creditLimit || 0);
        const remaining = Number((body as unknown as CommercialSalesInvoice).remainingAmount || 0);
        if (limit > 0 && remaining > limit) {
          res.status(400).json({ error: 'المبلغ الآجل يتجاوز الحد الائتماني المسموح للعميل.' });
          return;
        }
      }

      await prismaErpRepository.upsert(meta.col, id, {
        ...body,
        id,
        orgId: targetOrgId,
        createdBy: String(body.createdBy || req.principal.uid),
      });
      res.status(201).json({ ok: true, id, resource });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'تعذر حفظ السجل التجاري.' });
    }
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const httpServer = http.createServer(app);
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`FARMER TRUST ERP server listening on http://0.0.0.0:${port}`);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void startServer();
}
