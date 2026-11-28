import type { Timestamp } from 'firebase/firestore';

export type UserRole = 'admin' | 'attendant' | 'parent';
export type ScanType = 'boarding' | 'dropoff';
export type ScanOutcome = 'success' | 'duplicate' | 'invalid_qr' | 'wrong_bus' | 'not_boarded';
export type SyncStatus = 'synced' | 'offline_synced';
export type DeliveryChannel = 'fcm_push' | 'sms_gateway' | 'in_app';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'sambhaviampajalapu@gmail.com';

export const FIELD_LIMITS = {
  idPattern: /^[a-zA-Z0-9_-]+$/,
  dateKeyPattern: /^\d{4}-\d{2}-\d{2}$/,
  maxId: 128,
  maxName: 120,
  maxEmail: 200,
  maxPhone: 32,
  maxBusNumber: 32,
  maxRouteName: 120,
  maxStops: 15,
  maxStopName: 80,
  maxPhotoUrl: 500,
  maxClassName: 32,
  maxSection: 16,
  maxRollNumber: 32,
  maxQrToken: 160,
  maxPickupStop: 100,
  maxMessage: 320,
  maxReason: 240,
} as const;

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  assignedBusId: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface BusRoute {
  busId: string;
  busNumber: string;
  routeName: string;
  routeStops: string[];
  driverName: string;
  driverPhone: string;
  attendantName: string;
  attendantEmail: string;
  capacity: number;
  plateNumber: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Student {
  studentId: string;
  rollNumber: string;
  fullName: string;
  photoUrl: string;
  className: string;
  section: string;
  schoolName: string;
  parentName: string;
  parentPhone: string;
  parentEmail: string;
  busId: string;
  busNumber: string;
  routeName: string;
  pickupStop: string;
  attendantEmail: string;
  qrToken: string;
  active: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AttendanceRecord {
  recordId: string;
  dateKey: string;
  scanType: ScanType;
  studentId: string;
  rollNumber: string;
  studentName: string;
  classSection: string;
  photoUrl: string;
  busId: string;
  busNumber: string;
  routeName: string;
  parentName: string;
  parentPhone: string;
  parentEmail: string;
  attendantEmail: string;
  scannedByUid: string;
  scannedByName: string;
  scannedAtIso: string;
  syncStatus: SyncStatus;
  createdAt?: Timestamp;
}

export interface ParentNotification {
  notificationId: string;
  studentId: string;
  studentName: string;
  busId: string;
  busNumber: string;
  scanType: ScanType;
  message: string;
  parentName: string;
  parentPhone: string;
  parentEmail: string;
  attendantEmail: string;
  dateKey: string;
  eventTimeLabel: string;
  read: boolean;
  deliveryChannel: DeliveryChannel;
  createdAt?: Timestamp;
}

export interface ScanLog {
  logId: string;
  busId: string;
  busNumber: string;
  attendantEmail: string;
  scannedByUid: string;
  rawPayload: string;
  studentId: string;
  studentName: string;
  scanType: ScanType;
  outcome: ScanOutcome;
  reason: string;
  scannedAtIso: string;
  createdAt?: Timestamp;
}

export interface QueuedScanPayload {
  queueId: string;
  attendance: Omit<AttendanceRecord, 'createdAt'>;
  notification: Omit<ParentNotification, 'createdAt'>;
  scanLog: Omit<ScanLog, 'createdAt'>;
  queuedAtIso: string;
}

export interface ScanEvaluationResult {
  ok: boolean;
  outcome: ScanOutcome;
  message: string;
  student?: Student;
  attendanceRecord?: Omit<AttendanceRecord, 'createdAt'>;
  notification?: Omit<ParentNotification, 'createdAt'>;
  offlineQueued?: boolean;
}
