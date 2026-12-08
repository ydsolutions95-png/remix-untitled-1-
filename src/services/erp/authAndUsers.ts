import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { ORG_ID } from '../../data/seedData';
import { db, OperationType } from '../../lib/firebase';
import { getActiveRepository, getApiAuthToken } from '../../repositories';
import { UserProfile, UserRole, UserStatus } from '../../types/accounting';
import { recordAuditLog, rethrowServiceError, stripUndefined } from './tenant';

export async function syncUserProfileOnLogin(firebaseUser: {
  uid: string;
  displayName: string | null;
  email: string | null;
}): Promise<UserProfile> {
  const repo = getActiveRepository();
  const isBootstrapAdmin = firebaseUser.email?.toLowerCase() === 'ydsolutions95@gmail.com';

  try {
    const existing = await repo.getById<UserProfile>('users', firebaseUser.uid);
    if (!existing) {
      const role: UserRole = isBootstrapAdmin ? 'SYSTEM_ADMIN' : 'READ_ONLY';
      const profile: UserProfile = {
        uid: firebaseUser.uid,
        displayName: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'مستخدم جديد',
        role,
        status: 'active',
        branch: 'الوكالة',
        branchId: 'branch_main',
        orgId: ORG_ID,
        allowedOrgIds: [ORG_ID],
      };
      await repo.upsert('users', firebaseUser.uid, {
        ...profile,
        createdAt: repo.serverNow(),
        updatedAt: repo.serverNow(),
      });
      if (repo.engine === 'firestore') {
        const privateRef = doc(db, 'users', firebaseUser.uid, 'private', 'info');
        await setDoc(privateRef, {
          uid: firebaseUser.uid,
          email: firebaseUser.email || '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      return { ...profile, email: firebaseUser.email || '' };
    }

    let data = existing;
    if (!data.allowedOrgIds || data.allowedOrgIds.length === 0) {
      data = { ...data, allowedOrgIds: [data.orgId || ORG_ID] };
    }
    if (isBootstrapAdmin && (data.role !== 'SYSTEM_ADMIN' || data.status !== 'active')) {
      await repo.updateFields('users', firebaseUser.uid, {
        role: 'SYSTEM_ADMIN',
        status: 'active',
        allowedOrgIds: data.allowedOrgIds,
        updatedAt: repo.serverNow(),
      });
      data = { ...data, role: 'SYSTEM_ADMIN', status: 'active' };
    }
    if (repo.engine === 'firestore') {
      try {
        const privateRef = doc(db, 'users', firebaseUser.uid, 'private', 'info');
        const priv = await getDoc(privateRef);
        const privData = priv.exists() ? (priv.data() as { email?: string; phone?: string }) : {};
        return { ...data, email: privData.email || firebaseUser.email || '', phone: privData.phone };
      } catch {
        return { ...data, email: firebaseUser.email || '' };
      }
    }
    return { ...data, email: data.email || firebaseUser.email || '' };
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `users/${firebaseUser.uid}`);
  }
}

export async function updateUserRoleOrStatus(
  targetUid: string,
  updates: {
    role?: UserRole;
    status?: UserStatus;
    branch?: string;
    displayName?: string;
    allowedBranchIds?: string[];
    allowedWarehouseIds?: string[];
    maxDiscountPercent?: number | null;
    maxApprovalAmount?: number | null;
    customPermissions?: UserProfile['customPermissions'];
  }
) {
  const repo = getActiveRepository();
  try {
    const prev = await repo.getById<UserProfile>('users', targetUid);
    if (!prev) throw new Error('المستخدم غير موجود');
    await repo.updateFields('users', targetUid, {
      ...stripUndefined(updates),
      updatedAt: repo.serverNow(),
    });
    await recordAuditLog({
      action: 'UPDATE_USER_ACCESS',
      entityType: 'users',
      entityId: targetUid,
      summary: `تحديث صلاحيات أو حالة المستخدم ${prev.displayName}`,
      beforeSnapshot: JSON.stringify({
        role: prev.role,
        status: prev.status,
        branch: prev.branch,
        allowedBranchIds: prev.allowedBranchIds,
        allowedWarehouseIds: prev.allowedWarehouseIds,
        maxDiscountPercent: prev.maxDiscountPercent,
        maxApprovalAmount: prev.maxApprovalAmount,
      }),
      afterSnapshot: JSON.stringify(updates),
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.UPDATE, `users/${targetUid}`);
  }
}

export async function savePostgresUserAccount(input: {
  uid?: string;
  displayName: string;
  email?: string;
  phone?: string;
  role: UserRole;
  status: UserStatus;
  branch?: string;
  branchId?: string;
  orgId?: string;
  allowedOrgIds?: string[];
  allowedBranchIds?: string[];
  allowedWarehouseIds?: string[];
  maxDiscountPercent?: number | null;
  maxApprovalAmount?: number | null;
  customPermissions?: UserProfile['customPermissions'];
  password?: string;
}): Promise<UserProfile> {
  const token = getApiAuthToken();
  if (!token) {
    throw new Error('يلزم تسجيل الدخول عبر PostgreSQL لإدارة كلمات مرور المستخدمين.');
  }
  const response = await fetch('/api/auth/users', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(input),
  });
  const payload = (await response.json()) as { error?: string; user?: UserProfile };
  if (!response.ok || !payload.user) {
    throw new Error(payload.error || 'تعذر حفظ بيانات المستخدم في PostgreSQL.');
  }
  if (getActiveRepository().engine === 'api') {
    const { apiErpRepository } = await import('../../repositories');
    apiErpRepository.notifyAll();
  }
  await recordAuditLog({
    action: input.uid ? 'UPDATE_USER_ACCESS' : 'CREATE_USER',
    entityType: 'users',
    entityId: payload.user.uid,
    summary: `${input.uid ? 'تحديث' : 'إنشاء'} حساب المستخدم ${payload.user.displayName} (${payload.user.role})`,
  });
  return payload.user;
}

export async function resetPostgresUserPassword(targetUid: string, newPassword: string): Promise<void> {
  const token = getApiAuthToken();
  if (!token) {
    throw new Error('إعادة تعيين كلمة المرور المباشرة تتطلب تسجيل الدخول عبر خادم PostgreSQL.');
  }
  const response = await fetch('/api/auth/reset-password', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ uid: targetUid, newPassword }),
  });
  const payload = (await response.json()) as { error?: string; ok?: boolean };
  if (!response.ok || !payload.ok) {
    throw new Error(payload.error || 'تعذر إعادة تعيين كلمة المرور.');
  }
  await recordAuditLog({
    action: 'RESET_USER_PASSWORD',
    entityType: 'users',
    entityId: targetUid,
    summary: `إعادة تعيين كلمة مرور المستخدم (${targetUid})`,
  });
}

export async function changeOwnPostgresPassword(currentPassword: string, newPassword: string): Promise<void> {
  const token = getApiAuthToken();
  if (!token) {
    throw new Error('تغيير كلمة المرور يتطلب تسجيل الدخول عبر خادم PostgreSQL.');
  }
  const response = await fetch('/api/auth/change-password', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  const payload = (await response.json()) as { error?: string; ok?: boolean };
  if (!response.ok || !payload.ok) {
    throw new Error(payload.error || 'تعذر تغيير كلمة المرور.');
  }
}

export async function saveUserCustomShortcuts(uid: string, customShortcuts: string[]): Promise<void> {
  const repo = getActiveRepository();
  const cleanShortcuts = Array.from(new Set(customShortcuts.map((s) => String(s || '').trim()).filter(Boolean))).slice(0, 30);
  await repo.updateFields('users', uid, {
    customShortcuts: cleanShortcuts,
    updatedAt: repo.serverNow(),
  });
}

