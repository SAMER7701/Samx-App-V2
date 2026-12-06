// ================================================================
//  SAMX Server Security, CORS, Rate Limiting, RBAC & Revision Sync
//  Cross-Runtime: Node 22 Express + Cloudflare Workers
// ================================================================

export const ROLE_PERMISSIONS = {
  admin: {
    enterDailySales: true,
    editTarget: true,
    manageBranches: true,
    manageStaff: true,
    exportReports: true,
    viewFinancialReports: true,
    editPastDays: true,
  },
  manager: {
    enterDailySales: true,
    editTarget: true,
    manageBranches: false,
    manageStaff: false,
    exportReports: true,
    viewFinancialReports: true,
    editPastDays: true,
  },
  branch_manager: {
    enterDailySales: true,
    editTarget: true,
    manageBranches: false,
    manageStaff: false,
    exportReports: true,
    viewFinancialReports: true,
    editPastDays: false,
  },
  cashier: {
    enterDailySales: true,
    editTarget: false,
    manageBranches: false,
    manageStaff: false,
    exportReports: false,
    viewFinancialReports: false,
    editPastDays: false,
  },
  viewer: {
    enterDailySales: false,
    editTarget: false,
    manageBranches: false,
    manageStaff: false,
    exportReports: true,
    viewFinancialReports: true,
    editPastDays: false,
  },
};

export function normalizePermissions(role, perms) {
  const base = ROLE_PERMISSIONS[role] || ROLE_PERMISSIONS.viewer;
  if (!perms || typeof perms !== 'object') return { ...base };
  return {
    enterDailySales: perms.enterDailySales !== undefined ? Boolean(perms.enterDailySales) : base.enterDailySales,
    editTarget: perms.editTarget !== undefined ? Boolean(perms.editTarget) : base.editTarget,
    manageBranches: perms.manageBranches !== undefined ? Boolean(perms.manageBranches) : base.manageBranches,
    manageStaff: perms.manageStaff !== undefined ? Boolean(perms.manageStaff) : base.manageStaff,
    exportReports: perms.exportReports !== undefined ? Boolean(perms.exportReports) : base.exportReports,
    viewFinancialReports: perms.viewFinancialReports !== undefined ? Boolean(perms.viewFinancialReports) : base.viewFinancialReports,
    editPastDays: perms.editPastDays !== undefined ? Boolean(perms.editPastDays) : base.editPastDays,
  };
}

export function validatePasswordComplexity(password) {
  if (typeof password !== 'string') return { ok: false, error: 'Password must be a string' };
  const clean = password.trim();
  if (clean.length < 8) {
    return { ok: false, error: 'Password must be at least 8 characters long' };
  }
  if (clean.length > 128) {
    return { ok: false, error: 'Password is too long' };
  }
  const weakList = new Set(['12345678', '123456789', '1234567890', 'password', 'qwerty123', 'admin123', 'samx1234']);
  if (weakList.has(clean.toLowerCase())) {
    return { ok: false, error: 'Password is too weak; choose a stronger password' };
  }
  return { ok: true };
}

export function sanitizeUserForClient(user, viewerRole = 'viewer', viewerId = '') {
  if (!user || typeof user !== 'object') return null;
  const safe = {
    id: String(user.id || ''),
    username: String(user.username || ''),
    fullName: String(user.fullName || ''),
    role: String(user.role || 'viewer'),
    branchId: String(user.branchId || ''),
  };
  if (viewerRole === 'admin' || (viewerId && viewerId === safe.id)) {
    safe.permissions = normalizePermissions(safe.role, user.permissions);
    safe.mustChangePassword = Boolean(user.mustChangePassword);
    safe.hashAlg = user.hashAlg || 'pbkdf2';
    safe.updatedAt = user.updatedAt || null;
  }
  return safe;
}

export function sanitizeUsersForClient(users, viewerRole = 'viewer', viewerId = '') {
  if (!Array.isArray(users)) return [];
  return users.map(u => sanitizeUserForClient(u, viewerRole, viewerId)).filter(Boolean);
}

export function parseAllowedOrigins(envVal) {
  if (!envVal || typeof envVal !== 'string') return [];
  return envVal
    .split(',')
    .map(s => s.trim())
    .filter(s => s && s !== '*');
}

export function isOriginAllowed(requestOrigin, selfOrigin, allowedOrigins = []) {
  if (!requestOrigin) return true; // Non-CORS same-origin or server-to-server without Origin header
  if (requestOrigin === 'null') return false;
  if (selfOrigin && requestOrigin === selfOrigin) return true;
  return allowedOrigins.includes(requestOrigin);
}

export function buildCorsHeaders(requestOrigin, selfOrigin, allowedOrigins = []) {
  const base = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Vary': 'Origin',
  };
  if (requestOrigin && isOriginAllowed(requestOrigin, selfOrigin, allowedOrigins)) {
    return {
      ...base,
      'Access-Control-Allow-Origin': requestOrigin,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Cache-Control, Pragma',
    };
  }
  return base;
}

// Sliding window IP rate limiter (compatible with Node & per-isolate Worker memory)
export class MemoryRateLimiter {
  constructor() {
    this.buckets = new Map();
  }

  check(key, maxRequests = 20, windowMs = 60000) {
    const now = Date.now();
    const cutoff = now - windowMs;
    const arr = (this.buckets.get(key) || []).filter(ts => ts > cutoff);
    if (arr.length >= maxRequests) {
      this.buckets.set(key, arr);
      const retryAfterSec = Math.max(1, Math.ceil((arr[0] + windowMs - now) / 1000));
      return { allowed: false, remaining: 0, retryAfterSec };
    }
    arr.push(now);
    this.buckets.set(key, arr);
    if (this.buckets.size > 5000) {
      // Bound memory footprint
      for (const [k, v] of this.buckets.entries()) {
        if (!v.length || v[v.length - 1] < cutoff) this.buckets.delete(k);
      }
    }
    return { allowed: true, remaining: maxRequests - arr.length, retryAfterSec: 0 };
  }
}

export function isFiniteNonNegative(val, max = 1e11) {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 && val <= max;
}

export function isValidDateKey(str) {
  return typeof str === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(str);
}

export function isValidMonthKey(str) {
  return typeof str === 'string' && /^\d{4}-\d{2}$/.test(str);
}

export function cleanSafeText(val, maxLen = 180) {
  return String(val ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function serverTodayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function validateSyncPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, error: 'Payload must be an object' };
  }
  if (payload.branches !== undefined && !Array.isArray(payload.branches)) {
    return { ok: false, error: 'branches must be an array' };
  }
  if (payload.staff !== undefined && !Array.isArray(payload.staff)) {
    return { ok: false, error: 'staff must be an array' };
  }
  if (payload.branches && payload.branches.length > 500) {
    return { ok: false, error: 'branches limit exceeded' };
  }
  if (payload.staff && payload.staff.length > 5000) {
    return { ok: false, error: 'staff limit exceeded' };
  }

  const checkObj = (val) => val === undefined || (val && typeof val === 'object' && !Array.isArray(val));
  if (!checkObj(payload.daily) || !checkObj(payload.monthlyTargets) || !checkObj(payload.monthlyHeroesTargets) || !checkObj(payload.attendance) || !checkObj(payload.closedDays)) {
    return { ok: false, error: 'Invalid map structure in sync payload' };
  }
  if (payload.closedDays && Object.keys(payload.closedDays).length > 20000) {
    return { ok: false, error: 'closedDays limit exceeded' };
  }

  if (payload.daily) {
    for (const [k, rec] of Object.entries(payload.daily)) {
      const parts = k.split('|');
      if (parts.length !== 2 || !isValidDateKey(parts[0]) || !parts[1]) {
        return { ok: false, error: `Invalid daily key: ${k}` };
      }
      if (!rec || typeof rec !== 'object') return { ok: false, error: `Invalid daily record: ${k}` };
      for (const f of ['baseTarget', 'heroesTarget', 'manualExtra', 'invoices', 'pieces', 'mtdSales']) {
        if (rec[f] !== undefined && !isFiniteNonNegative(Number(rec[f]))) {
          return { ok: false, error: `Invalid numeric value for ${k}.${f}` };
        }
      }
      if (rec.staffData && typeof rec.staffData === 'object') {
        for (const [sid, sd] of Object.entries(rec.staffData)) {
          if (!sd || typeof sd !== 'object') continue;
          for (const f of ['sales', 'target', 'heroesTarget']) {
            if (sd[f] !== undefined && !isFiniteNonNegative(Number(sd[f]))) {
              return { ok: false, error: `Invalid staff metric for ${k}.${sid}.${f}` };
            }
          }
        }
      }
    }
  }

  for (const field of ['monthlyTargets', 'monthlyHeroesTargets']) {
    if (payload[field]) {
      for (const [k, v] of Object.entries(payload[field])) {
        const parts = k.split('|');
        if (parts.length !== 2 || !isValidMonthKey(parts[0]) || !parts[1]) {
          return { ok: false, error: `Invalid ${field} key: ${k}` };
        }
        if (!isFiniteNonNegative(Number(v))) {
          return { ok: false, error: `Invalid target value for ${field}.${k}` };
        }
      }
    }
  }

  return { ok: true };
}

function sameNumbers(a, b) {
  return Math.round(Number(a || 0) * 100) === Math.round(Number(b || 0) * 100);
}

function sameStaffData(a = {}, b = {}) {
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  for (const k of keys) {
    const sa = a[k] || {};
    const sb = b[k] || {};
    if (!sameNumbers(sa.sales, sb.sales) || !sameNumbers(sa.target, sb.target) || !sameNumbers(sa.heroesTarget, sb.heroesTarget)) {
      return false;
    }
  }
  return true;
}

function sameStaffSalesOnly(a = {}, b = {}) {
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  for (const k of keys) {
    if (!sameNumbers((a[k] || {}).sales, (b[k] || {}).sales)) return false;
  }
  return true;
}

function sameStaffTargetsOnly(a = {}, b = {}) {
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  for (const k of keys) {
    const sa = a[k] || {};
    const sb = b[k] || {};
    if (!sameNumbers(sa.target, sb.target) || !sameNumbers(sa.heroesTarget, sb.heroesTarget)) return false;
  }
  return true;
}

export function scopeDataForUser(state, actorUser) {
  const safeState = {
    branches: Array.isArray(state.branches) ? state.branches : [],
    staff: Array.isArray(state.staff) ? state.staff : [],
    daily: state.daily && typeof state.daily === 'object' ? state.daily : {},
    monthlyTargets: state.monthlyTargets && typeof state.monthlyTargets === 'object' ? state.monthlyTargets : {},
    monthlyHeroesTargets: state.monthlyHeroesTargets && typeof state.monthlyHeroesTargets === 'object' ? state.monthlyHeroesTargets : {},
    attendance: state.attendance && typeof state.attendance === 'object' ? state.attendance : {},
    closedDays: state.closedDays && typeof state.closedDays === 'object' ? state.closedDays : {},
    activityLog: Array.isArray(state.activityLog) ? state.activityLog : [],
    branding: state.branding || null,
    deletedUsers: Array.isArray(state.deletedUsers) ? state.deletedUsers : [],
    users: sanitizeUsersForClient(state.users || [], actorUser.role, actorUser.id),
  };

  if (actorUser.role === 'admin' || actorUser.role === 'manager' || !actorUser.branchId) {
    return safeState;
  }

  const allowedBranchId = String(actorUser.branchId);
  const allowedStaffIds = new Set(safeState.staff.filter(s => String(s.branchId) === allowedBranchId).map(s => String(s.id)));

  const filterBranchMap = (obj) => {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      const parts = k.split('|');
      if (parts[1] === allowedBranchId || k.startsWith(`${allowedBranchId}_`) || k.endsWith(`_${allowedBranchId}`)) {
        out[k] = v;
      }
    }
    return out;
  };

  const filterAttendance = (att) => {
    const out = {};
    for (const [k, v] of Object.entries(att)) {
      const parts = k.split('|');
      if (allowedStaffIds.has(parts[1])) out[k] = v;
    }
    return out;
  };

  return {
    ...safeState,
    branches: safeState.branches.filter(b => String(b.id) === allowedBranchId),
    staff: safeState.staff.filter(s => String(s.branchId) === allowedBranchId),
    daily: filterBranchMap(safeState.daily),
    monthlyTargets: filterBranchMap(safeState.monthlyTargets),
    monthlyHeroesTargets: filterBranchMap(safeState.monthlyHeroesTargets),
    attendance: filterAttendance(safeState.attendance),
    closedDays: filterBranchMap(safeState.closedDays),
    activityLog: safeState.activityLog.filter(l => !l.branchId || String(l.branchId) === allowedBranchId),
  };
}

export function enforceSyncAndMerge({
  actorUser,
  existingState,
  incomingPayload,
  baseRevision,
  forceResolveConflict = false,
  todayStr = serverTodayStr(),
}) {
  const validation = validateSyncPayload(incomingPayload);
  if (!validation.ok) {
    return { status: 400, code: 'invalid_payload', error: validation.error };
  }

  const currentRev = Number(existingState.revision || 0);
  if (
    baseRevision !== undefined &&
    baseRevision !== null &&
    currentRev > 0 &&
    Number(baseRevision) !== currentRev &&
    !forceResolveConflict
  ) {
    return {
      status: 409,
      code: 'revision_conflict',
      error: 'Cloud dataset was updated by another session; review conflict before syncing',
      currentRevision: currentRev,
      serverData: scopeDataForUser(existingState, actorUser),
    };
  }

  const perms = normalizePermissions(actorUser.role, actorUser.permissions);
  const isAdmin = actorUser.role === 'admin';
  const isManagement = isAdmin || actorUser.role === 'manager';
  const scopedBranchId = !isManagement && actorUser.branchId ? String(actorUser.branchId) : null;

  const existingBranches = Array.isArray(existingState.branches) ? existingState.branches : [];
  const existingStaff = Array.isArray(existingState.staff) ? existingState.staff : [];
  const incomingBranches = Array.isArray(incomingPayload.branches) ? incomingPayload.branches : [];
  const incomingStaff = Array.isArray(incomingPayload.staff) ? incomingPayload.staff : [];

  // Zero-size wipe guard
  if ((existingBranches.length > 0 || existingStaff.length > 0) && incomingBranches.length === 0 && incomingStaff.length === 0 && !incomingPayload.allowEmptyBranches) {
    return {
      status: 400,
      code: 'invalid_payload',
      error: 'Zero-size wipe rejected: cannot clear all branches and staff in sync',
    };
  }

  const normalizeBranchItem = (b) => ({
    id: cleanSafeText(b?.id, 64),
    name: cleanSafeText(b?.name, 100),
    code: cleanSafeText(b?.code, 40),
  });
  const normalizeStaffItem = (s, forcedBranchId = null) => ({
    id: cleanSafeText(s?.id, 64),
    name: cleanSafeText(s?.name, 100),
    code: cleanSafeText(s?.code, 40),
    branchId: forcedBranchId || cleanSafeText(s?.branchId, 64),
    jobTitle: cleanSafeText(s?.jobTitle || 'بائع', 60),
    photo: typeof s?.photo === 'string' && s.photo.startsWith('data:image/') && s.photo.length <= 700000 ? s.photo : (s?.photo || undefined),
  });

  // Build merged branches
  let mergedBranches = existingBranches;
  if (incomingBranches.length > 0) {
    const normIncomingBranches = incomingBranches.map(normalizeBranchItem).filter(b => b.id && b.name);
    const normExistingBranches = existingBranches.map(normalizeBranchItem).filter(b => b.id && b.name);
    const branchesChanged = JSON.stringify(normIncomingBranches) !== JSON.stringify(normExistingBranches);
    if (branchesChanged) {
      if (scopedBranchId) {
        // Scoped users cannot add/delete/rename global branch list; silently keep server branches if echoing scoped subset
        const nonScopedIncoming = normIncomingBranches.filter(b => String(b.id) !== scopedBranchId);
        const scopedIncoming = normIncomingBranches.filter(b => String(b.id) === scopedBranchId);
        const scopedExisting = normExistingBranches.filter(b => String(b.id) === scopedBranchId);
        if (nonScopedIncoming.length > 0 || (JSON.stringify(scopedIncoming) !== JSON.stringify(scopedExisting) && !perms.manageBranches && !isAdmin)) {
          return { status: 403, code: 'forbidden', error: 'Forbidden: branch-scoped user cannot alter branches' };
        }
      } else if (!isAdmin && !perms.manageBranches) {
        return { status: 403, code: 'forbidden', error: 'Forbidden: manageBranches permission required' };
      } else {
        mergedBranches = normIncomingBranches;
      }
    }
  }

  // Build merged staff
  let mergedStaff = existingStaff;
  if (incomingStaff.length > 0) {
    if (scopedBranchId) {
      const incomingForBranch = incomingStaff
        .filter(s => String(s.branchId) === scopedBranchId)
        .map(s => normalizeStaffItem(s, scopedBranchId))
        .filter(s => s.id && s.name);
      const existingForBranch = existingStaff
        .filter(s => String(s.branchId) === scopedBranchId)
        .map(s => normalizeStaffItem(s, scopedBranchId))
        .filter(s => s.id && s.name);
      const changedScoped = JSON.stringify(incomingForBranch) !== JSON.stringify(existingForBranch);
      if (changedScoped && !isAdmin && !perms.manageStaff) {
        return { status: 403, code: 'forbidden', error: 'Forbidden: manageStaff permission required' };
      }
      if (changedScoped) {
        const untouched = existingStaff.filter(s => String(s.branchId) !== scopedBranchId);
        mergedStaff = [...untouched, ...incomingForBranch];
      }
    } else {
      const normIncomingStaff = incomingStaff.map(s => normalizeStaffItem(s)).filter(s => s.id && s.name);
      const normExistingStaff = existingStaff.map(s => normalizeStaffItem(s)).filter(s => s.id && s.name);
      const staffChanged = JSON.stringify(normIncomingStaff) !== JSON.stringify(normExistingStaff);
      if (staffChanged) {
        if (!isAdmin && !perms.manageStaff) {
          return { status: 403, code: 'forbidden', error: 'Forbidden: manageStaff permission required' };
        }
        mergedStaff = normIncomingStaff;
      }
    }
  }

  // Enforce RBAC + Branch scope + Sealed Day + Past Day locks on `daily`
  const existingDaily = existingState.daily && typeof existingState.daily === 'object' ? existingState.daily : {};
  const mergedDaily = { ...existingDaily };
  if (incomingPayload.daily) {
    for (const [key, inc] of Object.entries(incomingPayload.daily)) {
      const [dateStr, branchId] = key.split('|');
      if (scopedBranchId && branchId !== scopedBranchId) {
        // Ignore untouched entries, reject if modified
        continue;
      }
      const prev = existingDaily[key];

      const targetsChanged = !prev
        ? (Number(inc.baseTarget || 0) > 0 || Number(inc.heroesTarget || 0) > 0 || !sameStaffTargetsOnly(inc.staffData, {}))
        : (!sameNumbers(inc.baseTarget, prev.baseTarget) || !sameNumbers(inc.heroesTarget, prev.heroesTarget) || !sameStaffTargetsOnly(inc.staffData, prev.staffData));

      const salesChanged = !prev
        ? (Number(inc.manualExtra || 0) > 0 || Number(inc.invoices || 0) > 0 || Number(inc.pieces || 0) > 0 || Number(inc.mtdSales || 0) > 0 || !sameStaffSalesOnly(inc.staffData, {}))
        : (!sameNumbers(inc.manualExtra, prev.manualExtra) || !sameNumbers(inc.invoices, prev.invoices) || !sameNumbers(inc.pieces, prev.pieces) || !sameNumbers(inc.mtdSales, prev.mtdSales) || !sameStaffSalesOnly(inc.staffData, prev.staffData));

      const closeFlagChanged = Boolean(inc.isClosed) !== Boolean(prev && prev.isClosed);

      // Nothing actually changed -> skip
      if (prev && !targetsChanged && !salesChanged && !closeFlagChanged && cleanSafeText(inc.closeNote, 200) === cleanSafeText(prev.closeNote, 200)) {
        continue;
      }

      // 1. Sealed day enforcement
      if (prev && prev.isClosed) {
        if (!isAdmin) {
          return { status: 403, code: 'forbidden', error: `Forbidden: day ${key} is sealed and can only be modified or reopened by an Admin` };
        }
      }

      // 2. Reopen vs Close permissions
      if (closeFlagChanged && !inc.isClosed && !isAdmin) {
        return { status: 403, code: 'forbidden', error: 'Forbidden: only Admin can reopen a closed day' };
      }
      if (closeFlagChanged && inc.isClosed && !isAdmin && !['manager', 'branch_manager'].includes(actorUser.role) && !perms.enterDailySales) {
        return { status: 403, code: 'forbidden', error: 'Forbidden: insufficient permission to close day' };
      }

      // 3. Past-day edit check
      if (dateStr < todayStr && (targetsChanged || salesChanged) && !isAdmin && !perms.editPastDays) {
        return { status: 403, code: 'forbidden', error: `Forbidden: editPastDays permission required to edit ${dateStr}` };
      }

      // 4. Granular field permissions
      if (targetsChanged && !isAdmin && !perms.editTarget) {
        return { status: 403, code: 'forbidden', error: 'Forbidden: editTarget permission required' };
      }
      if (salesChanged && !isAdmin && !perms.enterDailySales) {
        return { status: 403, code: 'forbidden', error: 'Forbidden: enterDailySales permission required' };
      }

      const nextRec = {
        ...(prev || {}),
        ...inc,
        baseTarget: Math.round(Number(inc.baseTarget) || 0),
        heroesTarget: Math.round(Number(inc.heroesTarget) || 0),
        manualExtra: Math.round(Number(inc.manualExtra) || 0),
        invoices: Math.round(Number(inc.invoices) || 0),
        pieces: Math.round(Number(inc.pieces) || 0),
        mtdSales: Math.round(Number(inc.mtdSales) || 0),
        staffData: inc.staffData && typeof inc.staffData === 'object' ? inc.staffData : {},
        isClosed: Boolean(inc.isClosed),
        updatedAt: Date.now(),
      };

      if (nextRec.isClosed && !(prev && prev.isClosed)) {
        nextRec.closedAt = inc.closedAt || new Date().toISOString();
        nextRec.closedBy = actorUser.fullName || actorUser.username;
        nextRec.closedRole = actorUser.role;
        nextRec.closeNote = cleanSafeText(inc.closeNote || '', 240);
      } else if (!nextRec.isClosed && prev && prev.isClosed) {
        nextRec.reopenedAt = new Date().toISOString();
        nextRec.reopenedBy = actorUser.fullName || actorUser.username;
        nextRec.reopenReason = cleanSafeText(inc.reopenReason || '', 240);
      }

      mergedDaily[key] = nextRec;
    }
  }

  // Monthly targets RBAC + branch scope
  const existingMT = existingState.monthlyTargets && typeof existingState.monthlyTargets === 'object' ? existingState.monthlyTargets : {};
  const existingMHT = existingState.monthlyHeroesTargets && typeof existingState.monthlyHeroesTargets === 'object' ? existingState.monthlyHeroesTargets : {};
  const mergedMT = { ...existingMT };
  const mergedMHT = { ...existingMHT };

  for (const [src, dst] of [[incomingPayload.monthlyTargets, mergedMT], [incomingPayload.monthlyHeroesTargets, mergedMHT]]) {
    if (!src) continue;
    for (const [k, rawVal] of Object.entries(src)) {
      const [, branchId] = k.split('|');
      if (scopedBranchId && branchId !== scopedBranchId) continue;
      const val = Math.round(Number(rawVal) || 0);
      const prevVal = Number(dst[k] || 0);
      if (val !== prevVal) {
        if (!isAdmin && !perms.editTarget) {
          return { status: 403, code: 'forbidden', error: 'Forbidden: editTarget permission required to modify monthly targets' };
        }
        dst[k] = val;
      }
    }
  }

  // Attendance RBAC + branch scope
  const staffBranchMap = new Map(mergedStaff.map(s => [String(s.id), String(s.branchId)]));
  const existingAtt = existingState.attendance && typeof existingState.attendance === 'object' ? existingState.attendance : {};
  const mergedAtt = { ...existingAtt };
  const canAttendance = isAdmin || isManagement || actorUser.role === 'branch_manager' || perms.enterDailySales || perms.editTarget || perms.manageStaff;

  if (incomingPayload.attendance) {
    for (const [k, rawPresent] of Object.entries(incomingPayload.attendance)) {
      const [dateStr, staffId] = k.split('|');
      const branchId = staffBranchMap.get(staffId);
      if (scopedBranchId && branchId && branchId !== scopedBranchId) continue;
      const nextBool = rawPresent !== false;
      const prevBool = existingAtt[k] !== false;
      if (existingAtt[k] === undefined && nextBool === true) {
        mergedAtt[k] = true;
        continue;
      }
      if (nextBool !== prevBool) {
        if (!canAttendance) {
          return { status: 403, code: 'forbidden', error: 'Forbidden: insufficient permission to manage attendance' };
        }
        if (dateStr < todayStr && !isAdmin && !perms.editPastDays) {
          return { status: 403, code: 'forbidden', error: `Forbidden: editPastDays permission required to edit attendance for ${dateStr}` };
        }
        if (branchId && mergedDaily[`${dateStr}|${branchId}`]?.isClosed && !isAdmin) {
          return { status: 403, code: 'forbidden', error: `Forbidden: day ${dateStr} is closed` };
        }
        mergedAtt[k] = nextBool;
      }
    }
  }

  // Preserve & RBAC-enforce closedDays alongside daily shift seals
  const existingClosedDays = existingState.closedDays && typeof existingState.closedDays === 'object' ? existingState.closedDays : {};
  const mergedClosedDays = { ...existingClosedDays };
  const canCloseShift = isAdmin || ['manager', 'branch_manager'].includes(actorUser.role) || perms.enterDailySales;

  // Keep closedDays aligned with any daily record transitions processed above
  for (const [key, rec] of Object.entries(mergedDaily)) {
    if (rec && rec.isClosed) {
      mergedClosedDays[key] = {
        ...(mergedClosedDays[key] || {}),
        closedAt: rec.closedAt || mergedClosedDays[key]?.closedAt || new Date().toISOString(),
        closedBy: rec.closedBy || mergedClosedDays[key]?.closedBy || actorUser.fullName || actorUser.username,
        closedRole: rec.closedRole || mergedClosedDays[key]?.closedRole || actorUser.role,
        note: cleanSafeText(rec.closeNote ?? mergedClosedDays[key]?.note ?? '', 240),
      };
    } else if (existingDaily[key]?.isClosed && !rec?.isClosed) {
      delete mergedClosedDays[key];
    }
  }

  if (incomingPayload.closedDays && typeof incomingPayload.closedDays === 'object') {
    for (const [k, rawMeta] of Object.entries(incomingPayload.closedDays)) {
      const parts = String(k).split('|');
      const keyBranchId = parts.length >= 2 ? parts.slice(1).join('|') : '';
      if (scopedBranchId && keyBranchId && keyBranchId !== scopedBranchId) continue;
      if (rawMeta === false || rawMeta === null) {
        if (existingClosedDays[k]) {
          if (!isAdmin) {
            return { status: 403, code: 'forbidden', error: 'Forbidden: only Admin can reopen a closed day' };
          }
          delete mergedClosedDays[k];
        }
        continue;
      }
      if (rawMeta && typeof rawMeta === 'object') {
        if (!existingClosedDays[k] && !canCloseShift) {
          return { status: 403, code: 'forbidden', error: 'Forbidden: insufficient permission to close day' };
        }
        if (existingClosedDays[k]) {
          // Existing closed shift seal remains immutable unless Admin
          if (isAdmin) {
            mergedClosedDays[k] = {
              closedAt: cleanSafeText(rawMeta.closedAt || existingClosedDays[k].closedAt || new Date().toISOString(), 64),
              closedBy: cleanSafeText(rawMeta.closedBy || existingClosedDays[k].closedBy || actorUser.fullName || actorUser.username, 100),
              closedRole: cleanSafeText(rawMeta.closedRole || existingClosedDays[k].closedRole || actorUser.role, 40),
              note: cleanSafeText(rawMeta.note ?? existingClosedDays[k].note ?? '', 240),
            };
          }
        } else {
          mergedClosedDays[k] = {
            closedAt: cleanSafeText(rawMeta.closedAt || new Date().toISOString(), 64),
            closedBy: cleanSafeText(rawMeta.closedBy || actorUser.fullName || actorUser.username, 100),
            closedRole: cleanSafeText(rawMeta.closedRole || actorUser.role, 40),
            note: cleanSafeText(rawMeta.note || '', 240),
          };
        }
      }
    }

    // Handle explicit removal from incoming closedDays when Admin reopened a shift
    for (const existingKey of Object.keys(existingClosedDays)) {
      if (incomingPayload.closedDays[existingKey] !== undefined) continue;
      const parts = String(existingKey).split('|');
      const keyBranchId = parts.length >= 2 ? parts.slice(1).join('|') : '';
      if (scopedBranchId && keyBranchId && keyBranchId !== scopedBranchId) continue;
      if (mergedDaily[existingKey]?.isClosed) continue;
      if (!isAdmin) {
        return { status: 403, code: 'forbidden', error: 'Forbidden: only Admin can reopen a closed day' };
      }
      delete mergedClosedDays[existingKey];
    }
  }

  // Users & tombstones: authoritative server store; `/api/auth/users` manages credentials cleanly
  // Never allow `/api/sync` to resurrect tombstoned users or overwrite password hashes directly
  const existingUsers = Array.isArray(existingState.users) ? existingState.users : [];
  const deletedUsers = Array.isArray(existingState.deletedUsers) ? existingState.deletedUsers : [];

  // Branding: admin-only edits
  let mergedBranding = existingState.branding || null;
  if (incomingPayload.branding && typeof incomingPayload.branding === 'object') {
    if (isAdmin) {
      mergedBranding = incomingPayload.branding;
    } else if (!mergedBranding) {
      mergedBranding = incomingPayload.branding;
    }
  }

  // Cumulative bounded Audit Log merge
  const existingAudit = Array.isArray(existingState.activityLog) ? existingState.activityLog : [];
  const incomingAudit = Array.isArray(incomingPayload.activityLog) ? incomingPayload.activityLog : [];
  const auditMap = new Map();

  for (const entry of [...incomingAudit, ...existingAudit]) {
    if (!entry || typeof entry !== 'object') continue;
    const key = String(entry.id || `${entry.timestamp}_${entry.action}`);
    if (!auditMap.has(key)) {
      auditMap.set(key, {
        ...entry,
        action: cleanSafeText(entry.action, 160),
        details: cleanSafeText(entry.details, 400),
      });
    }
  }

  const mergedAudit = Array.from(auditMap.values())
    .sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0))
    .slice(0, 1000);

  const nextRevision = currentRev + 1;
  const mergedState = {
    branches: mergedBranches,
    staff: mergedStaff,
    daily: mergedDaily,
    monthlyTargets: mergedMT,
    monthlyHeroesTargets: mergedMHT,
    attendance: mergedAtt,
    closedDays: mergedClosedDays,
    activityLog: mergedAudit,
    branding: mergedBranding,
    users: existingUsers,
    deletedUsers,
    revision: nextRevision,
    updated_at: Date.now(),
  };

  return { status: 200, mergedState };
}
