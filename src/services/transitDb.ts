import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  FIELD_LIMITS,
  type AttendanceRecord,
  type BusRoute,
  type ParentNotification,
  type QueuedScanPayload,
  type ScanEvaluationResult,
  type ScanLog,
  type ScanType,
  type Student,
  type UserProfile,
  type UserRole,
} from '../types/transit';
import {
  formatTimeLabel,
  generateStudentQrToken,
  getTodayDateKey,
  verifyQrTokenFormat,
} from '../utils/qr';
import {
  enqueueOfflineScan,
  listOfflineScans,
  removeOfflineScan,
} from './offlineQueue';

function clampStr(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const email = (user.email || '').trim().toLowerCase();
  const isBootstrapped = email === BOOTSTRAPPED_ADMIN_EMAIL && user.emailVerified;
  const userRef = doc(db, 'users', user.uid);

  let existingAdmin = isBootstrapped;
  if (!existingAdmin && user.emailVerified) {
    try {
      const adminSnap = await getDoc(doc(db, 'admins', user.uid));
      existingAdmin = adminSnap.exists();
    } catch {
      existingAdmin = false;
    }
  }

  let snap;
  try {
    snap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${user.uid}`);
  }

  const desiredRole: UserRole = existingAdmin ? 'admin' : 'parent';
  const safeName = clampStr(user.displayName || email.split('@')[0] || 'User', FIELD_LIMITS.maxName);

  if (!snap.exists()) {
    const newProfile = {
      uid: user.uid,
      email,
      displayName: safeName,
      role: desiredRole,
      assignedBusId: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(userRef, newProfile);
      const freshSnap = await getDoc(userRef);
      return freshSnap.data() as UserProfile;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `users/${user.uid}`);
    }
  }

  const current = snap.data() as UserProfile;
  if (isBootstrapped && current.role !== 'admin') {
    try {
      await updateDoc(userRef, {
        role: 'admin',
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
    }
  }

  return {
    ...current,
    role: existingAdmin ? 'admin' : current.role,
  };
}

export async function saveBusRoute(
  bus: Omit<BusRoute, 'createdAt' | 'updatedAt'>,
  isNew: boolean
): Promise<void> {
  const payload = {
    busId: clampStr(bus.busId, 64),
    busNumber: clampStr(bus.busNumber, FIELD_LIMITS.maxBusNumber),
    routeName: clampStr(bus.routeName, FIELD_LIMITS.maxRouteName),
    routeStops: bus.routeStops
      .map((s) => clampStr(s, FIELD_LIMITS.maxStopName))
      .filter(Boolean)
      .slice(0, FIELD_LIMITS.maxStops),
    driverName: clampStr(bus.driverName, 100),
    driverPhone: clampStr(bus.driverPhone, FIELD_LIMITS.maxPhone),
    attendantName: clampStr(bus.attendantName, 100),
    attendantEmail: clampStr(bus.attendantEmail.toLowerCase(), FIELD_LIMITS.maxEmail),
    capacity: Math.max(1, Math.min(120, Math.round(bus.capacity))),
    plateNumber: clampStr(bus.plateNumber, 32),
  };

  if (payload.routeStops.length === 0) {
    payload.routeStops = ['Main School Gate'];
  }

  const ref = doc(db, 'buses', payload.busId);
  try {
    if (isNew) {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, `buses/${payload.busId}`);
  }
}

export async function deleteBusRoute(busId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'buses', busId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `buses/${busId}`);
  }
}

export async function saveStudentRecord(
  student: Omit<Student, 'createdAt' | 'updatedAt'>,
  isNew: boolean
): Promise<void> {
  const payload = {
    studentId: clampStr(student.studentId, 64),
    rollNumber: clampStr(student.rollNumber, FIELD_LIMITS.maxRollNumber),
    fullName: clampStr(student.fullName, FIELD_LIMITS.maxName),
    photoUrl: clampStr(student.photoUrl, FIELD_LIMITS.maxPhotoUrl),
    className: clampStr(student.className, FIELD_LIMITS.maxClassName),
    section: clampStr(student.section, FIELD_LIMITS.maxSection),
    schoolName: clampStr(student.schoolName, FIELD_LIMITS.maxName),
    parentName: clampStr(student.parentName, FIELD_LIMITS.maxName),
    parentPhone: clampStr(student.parentPhone, FIELD_LIMITS.maxPhone),
    parentEmail: clampStr(student.parentEmail.toLowerCase(), FIELD_LIMITS.maxEmail),
    busId: clampStr(student.busId, 64),
    busNumber: clampStr(student.busNumber, FIELD_LIMITS.maxBusNumber),
    routeName: clampStr(student.routeName, FIELD_LIMITS.maxRouteName),
    pickupStop: clampStr(student.pickupStop, FIELD_LIMITS.maxPickupStop),
    attendantEmail: clampStr(student.attendantEmail.toLowerCase(), FIELD_LIMITS.maxEmail),
    qrToken: clampStr(student.qrToken, FIELD_LIMITS.maxQrToken),
    active: Boolean(student.active),
  };

  const ref = doc(db, 'students', payload.studentId);
  try {
    if (isNew) {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      `students/${payload.studentId}`
    );
  }
}

export async function deleteStudentRecord(studentId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'students', studentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `students/${studentId}`);
  }
}

export async function regenerateStudentQrToken(student: Student): Promise<string> {
  const nextToken = generateStudentQrToken(student.studentId, student.rollNumber);
  try {
    await updateDoc(doc(db, 'students', student.studentId), {
      qrToken: nextToken,
      updatedAt: serverTimestamp(),
    });
    return nextToken;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `students/${student.studentId}`);
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), {
      read: true,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

interface ProcessScanInput {
  rawPayload: string;
  scanType: ScanType;
  activeBus: BusRoute;
  students: Student[];
  existingAttendance: AttendanceRecord[];
  scannerUser: { uid: string; name: string; email: string };
  isOffline: boolean;
}

function makeLogId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

async function persistScanLog(log: Omit<ScanLog, 'createdAt'>, isOffline: boolean): Promise<void> {
  if (isOffline) {
    return;
  }
  try {
    await setDoc(doc(db, 'scanLogs', log.logId), {
      ...log,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal audit logging failure should not block UI error presentation
  }
}

export async function processQrScan(input: ProcessScanInput): Promise<ScanEvaluationResult> {
  const trimmedPayload = input.rawPayload.trim();
  const now = new Date();
  const nowIso = now.toISOString();
  const dateKey = getTodayDateKey(now);
  const timeLabel = formatTimeLabel(nowIso);

  const parsed = verifyQrTokenFormat(trimmedPayload);
  const matchedStudent = parsed.valid
    ? input.students.find(
        (s) => s.studentId === parsed.studentId && s.qrToken === trimmedPayload
      )
    : input.students.find((s) => s.qrToken === trimmedPayload);

  if (!parsed.valid || !matchedStudent) {
    const reason = 'Invalid or unrecognized student QR code. Use an official issued ID card.';
    await persistScanLog(
      {
        logId: makeLogId('log'),
        busId: input.activeBus.busId,
        busNumber: input.activeBus.busNumber,
        attendantEmail: input.activeBus.attendantEmail,
        scannedByUid: input.scannerUser.uid,
        rawPayload: clampStr(trimmedPayload || 'EMPTY', 200),
        studentId: '',
        studentName: '',
        scanType: input.scanType,
        outcome: 'invalid_qr',
        reason,
        scannedAtIso: nowIso,
      },
      input.isOffline
    );
    return { ok: false, outcome: 'invalid_qr', message: reason };
  }

  // Verify cryptographic signature against student's official ID & roll number
  const verifiedSig = verifyQrTokenFormat(
    trimmedPayload,
    matchedStudent.studentId,
    matchedStudent.rollNumber
  );
  if (!verifiedSig.valid) {
    const reason = `QR signature verification failed for ${matchedStudent.fullName}.`;
    await persistScanLog(
      {
        logId: makeLogId('log'),
        busId: input.activeBus.busId,
        busNumber: input.activeBus.busNumber,
        attendantEmail: input.activeBus.attendantEmail,
        scannedByUid: input.scannerUser.uid,
        rawPayload: clampStr(trimmedPayload, 200),
        studentId: matchedStudent.studentId,
        studentName: matchedStudent.fullName,
        scanType: input.scanType,
        outcome: 'invalid_qr',
        reason,
        scannedAtIso: nowIso,
      },
      input.isOffline
    );
    return { ok: false, outcome: 'invalid_qr', message: reason, student: matchedStudent };
  }

  if (matchedStudent.busId !== input.activeBus.busId) {
    const reason = `Wrong bus: ${matchedStudent.fullName} is assigned to ${matchedStudent.busNumber} (${matchedStudent.routeName}), not ${input.activeBus.busNumber}.`;
    await persistScanLog(
      {
        logId: makeLogId('log'),
        busId: input.activeBus.busId,
        busNumber: input.activeBus.busNumber,
        attendantEmail: input.activeBus.attendantEmail,
        scannedByUid: input.scannerUser.uid,
        rawPayload: clampStr(trimmedPayload, 200),
        studentId: matchedStudent.studentId,
        studentName: matchedStudent.fullName,
        scanType: input.scanType,
        outcome: 'wrong_bus',
        reason: clampStr(reason, FIELD_LIMITS.maxReason),
        scannedAtIso: nowIso,
      },
      input.isOffline
    );
    return { ok: false, outcome: 'wrong_bus', message: reason, student: matchedStudent };
  }

  const queuedItems = await listOfflineScans();
  const targetRecordId = `${dateKey}_${matchedStudent.studentId}_${input.scanType}`;
  const boardingRecordId = `${dateKey}_${matchedStudent.studentId}_boarding`;

  const alreadyExistsLive = input.existingAttendance.some((a) => a.recordId === targetRecordId);
  const alreadyExistsQueued = queuedItems.some((q) => q.attendance.recordId === targetRecordId);

  if (alreadyExistsLive || alreadyExistsQueued) {
    const priorRecord =
      input.existingAttendance.find((a) => a.recordId === targetRecordId) ||
      queuedItems.find((q) => q.attendance.recordId === targetRecordId)?.attendance;
    const priorTime = priorRecord ? formatTimeLabel(priorRecord.scannedAtIso) : 'earlier today';
    const actionWord = input.scanType === 'boarding' ? 'boarded' : 'dropped off';
    const reason = `Duplicate scan prevented: ${matchedStudent.fullName} was already recorded as ${actionWord} today at ${priorTime}.`;
    await persistScanLog(
      {
        logId: makeLogId('log'),
        busId: input.activeBus.busId,
        busNumber: input.activeBus.busNumber,
        attendantEmail: input.activeBus.attendantEmail,
        scannedByUid: input.scannerUser.uid,
        rawPayload: clampStr(trimmedPayload, 200),
        studentId: matchedStudent.studentId,
        studentName: matchedStudent.fullName,
        scanType: input.scanType,
        outcome: 'duplicate',
        reason: clampStr(reason, FIELD_LIMITS.maxReason),
        scannedAtIso: nowIso,
      },
      input.isOffline
    );
    return { ok: false, outcome: 'duplicate', message: reason, student: matchedStudent };
  }

  if (input.scanType === 'dropoff') {
    const hasBoardingLive = input.existingAttendance.some((a) => a.recordId === boardingRecordId);
    const hasBoardingQueued = queuedItems.some((q) => q.attendance.recordId === boardingRecordId);
    if (!hasBoardingLive && !hasBoardingQueued) {
      const reason = `Missing boarding record: ${matchedStudent.fullName} has not been scanned onto ${input.activeBus.busNumber} today.`;
      await persistScanLog(
        {
          logId: makeLogId('log'),
          busId: input.activeBus.busId,
          busNumber: input.activeBus.busNumber,
          attendantEmail: input.activeBus.attendantEmail,
          scannedByUid: input.scannerUser.uid,
          rawPayload: clampStr(trimmedPayload, 200),
          studentId: matchedStudent.studentId,
          studentName: matchedStudent.fullName,
          scanType: input.scanType,
          outcome: 'not_boarded',
          reason: clampStr(reason, FIELD_LIMITS.maxReason),
          scannedAtIso: nowIso,
        },
        input.isOffline
      );
      return { ok: false, outcome: 'not_boarded', message: reason, student: matchedStudent };
    }
  }

  const attendanceRecord: Omit<AttendanceRecord, 'createdAt'> = {
    recordId: targetRecordId,
    dateKey,
    scanType: input.scanType,
    studentId: matchedStudent.studentId,
    rollNumber: matchedStudent.rollNumber,
    studentName: matchedStudent.fullName,
    classSection: `${matchedStudent.className} - ${matchedStudent.section}`,
    photoUrl: matchedStudent.photoUrl,
    busId: input.activeBus.busId,
    busNumber: input.activeBus.busNumber,
    routeName: input.activeBus.routeName,
    parentName: matchedStudent.parentName,
    parentPhone: matchedStudent.parentPhone,
    parentEmail: matchedStudent.parentEmail,
    attendantEmail: input.activeBus.attendantEmail,
    scannedByUid: input.scannerUser.uid,
    scannedByName: clampStr(input.scannerUser.name, FIELD_LIMITS.maxName),
    scannedAtIso: nowIso,
    syncStatus: input.isOffline ? 'offline_synced' : 'synced',
  };

  const notificationMessage =
    input.scanType === 'boarding'
      ? `Your child ${matchedStudent.fullName} has successfully boarded School Bus ${input.activeBus.busNumber} at ${timeLabel}.`
      : `Your child ${matchedStudent.fullName} has safely exited School Bus ${input.activeBus.busNumber} at ${timeLabel}.`;

  const notification: Omit<ParentNotification, 'createdAt'> = {
    notificationId: `notif_${dateKey}_${matchedStudent.studentId}_${input.scanType}`,
    studentId: matchedStudent.studentId,
    studentName: matchedStudent.fullName,
    busId: input.activeBus.busId,
    busNumber: input.activeBus.busNumber,
    scanType: input.scanType,
    message: clampStr(notificationMessage, FIELD_LIMITS.maxMessage),
    parentName: matchedStudent.parentName,
    parentPhone: matchedStudent.parentPhone,
    parentEmail: matchedStudent.parentEmail,
    attendantEmail: input.activeBus.attendantEmail,
    dateKey,
    eventTimeLabel: timeLabel,
    read: false,
    deliveryChannel: 'fcm_push',
  };

  const scanLog: Omit<ScanLog, 'createdAt'> = {
    logId: makeLogId('log'),
    busId: input.activeBus.busId,
    busNumber: input.activeBus.busNumber,
    attendantEmail: input.activeBus.attendantEmail,
    scannedByUid: input.scannerUser.uid,
    rawPayload: clampStr(trimmedPayload, 200),
    studentId: matchedStudent.studentId,
    studentName: matchedStudent.fullName,
    scanType: input.scanType,
    outcome: 'success',
    reason:
      input.scanType === 'boarding'
        ? `Boarded ${input.activeBus.busNumber} at ${timeLabel}`
        : `Dropped off from ${input.activeBus.busNumber} at ${timeLabel}`,
    scannedAtIso: nowIso,
  };

  if (input.isOffline) {
    const queuedItem: QueuedScanPayload = {
      queueId: targetRecordId,
      attendance: attendanceRecord,
      notification,
      scanLog,
      queuedAtIso: nowIso,
    };
    await enqueueOfflineScan(queuedItem);
    return {
      ok: true,
      outcome: 'success',
      message: `${matchedStudent.fullName} recorded offline (${input.scanType}). Will sync & notify parent automatically once reconnected.`,
      student: matchedStudent,
      attendanceRecord,
      notification,
      offlineQueued: true,
    };
  }

  // Atomic batch write: Attendance + Parent Notification + Scan Audit Log
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'attendance', attendanceRecord.recordId), {
      ...attendanceRecord,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'notifications', notification.notificationId), {
      ...notification,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'scanLogs', scanLog.logId), {
      ...scanLog,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    // If network dropped mid-write, queue safely in IndexedDB
    if (
      error instanceof Error &&
      (error.message.toLowerCase().includes('offline') ||
        error.message.toLowerCase().includes('network') ||
        !navigator.onLine)
    ) {
      await enqueueOfflineScan({
        queueId: targetRecordId,
        attendance: { ...attendanceRecord, syncStatus: 'offline_synced' },
        notification,
        scanLog,
        queuedAtIso: nowIso,
      });
      return {
        ok: true,
        outcome: 'success',
        message: `Connection dropped — ${matchedStudent.fullName} saved offline and queued for automatic sync.`,
        student: matchedStudent,
        attendanceRecord,
        notification,
        offlineQueued: true,
      };
    }
    handleFirestoreError(error, OperationType.WRITE, `attendance/${attendanceRecord.recordId}`);
  }

  return {
    ok: true,
    outcome: 'success',
    message:
      input.scanType === 'boarding'
        ? `Boarding recorded at ${timeLabel}. Parent notification sent to ${matchedStudent.parentName}.`
        : `Drop-off recorded at ${timeLabel}. Parent safety alert sent to ${matchedStudent.parentName}.`,
    student: matchedStudent,
    attendanceRecord,
    notification,
    offlineQueued: false,
  };
}

export async function flushOfflineQueue(): Promise<{ syncedCount: number; failedCount: number }> {
  const items = await listOfflineScans();
  if (items.length === 0) {
    return { syncedCount: 0, failedCount: 0 };
  }

  let syncedCount = 0;
  let failedCount = 0;

  for (const item of items) {
    try {
      // Check if already synced on server to avoid duplicate write conflict
      const existingSnap = await getDoc(doc(db, 'attendance', item.attendance.recordId));
      if (!existingSnap.exists()) {
        const batch = writeBatch(db);
        batch.set(doc(db, 'attendance', item.attendance.recordId), {
          ...item.attendance,
          syncStatus: 'offline_synced',
          createdAt: serverTimestamp(),
        });
        batch.set(doc(db, 'notifications', item.notification.notificationId), {
          ...item.notification,
          createdAt: serverTimestamp(),
        });
        batch.set(doc(db, 'scanLogs', item.scanLog.logId), {
          ...item.scanLog,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      }
      await removeOfflineScan(item.queueId);
      syncedCount += 1;
    } catch {
      failedCount += 1;
    }
  }

  return { syncedCount, failedCount };
}

export function exportAttendanceCsv(
  rows: Array<{
    dateKey: string;
    studentName: string;
    rollNumber: string;
    classSection: string;
    busNumber: string;
    routeName: string;
    boardingStatus: string;
    boardingTime: string;
    dropoffStatus: string;
    dropoffTime: string;
    parentName: string;
    parentPhone: string;
  }>,
  filename: string
): void {
  const headers = [
    'Date',
    'Student Name',
    'Roll Number',
    'Class & Section',
    'Bus Number',
    'Route',
    'Boarding Status',
    'Boarding Time',
    'Drop-off Status',
    'Drop-off Time',
    'Parent Name',
    'Parent Contact',
  ];

  const escapeCell = (val: string) => `"${String(val ?? '').replace(/"/g, '""')}"`;

  const csvContent = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) =>
      [
        r.dateKey,
        r.studentName,
        r.rollNumber,
        r.classSection,
        r.busNumber,
        r.routeName,
        r.boardingStatus,
        r.boardingTime,
        r.dropoffStatus,
        r.dropoffTime,
        r.parentName,
        r.parentPhone,
      ]
        .map(escapeCell)
        .join(',')
    ),
  ].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
