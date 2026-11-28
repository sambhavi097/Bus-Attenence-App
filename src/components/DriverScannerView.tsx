import { useEffect, useMemo, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  AlertCircle,
  Bus,
  Camera,
  CameraOff,
  CheckCircle2,
  CloudOff,
  Keyboard,
  Phone,
  QrCode,
  RefreshCw,
  ShieldAlert,
  User,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type {
  AttendanceRecord,
  BusRoute,
  QueuedScanPayload,
  ScanEvaluationResult,
  ScanLog,
  ScanType,
  Student,
} from '../types/transit';
import { formatDateTimeLabel, formatTimeLabel, getTodayDateKey } from '../utils/qr';
import { StudentIdCardModal } from './StudentIdCardModal';

interface DriverScannerViewProps {
  buses: BusRoute[];
  students: Student[];
  attendance: AttendanceRecord[];
  scanLogs: ScanLog[];
  queuedScans: QueuedScanPayload[];
  isNetworkOnline: boolean;
  simulateOffline: boolean;
  onToggleSimulateOffline: () => void;
  onSyncNow: () => Promise<void>;
  isSyncing: boolean;
  onProcessScan: (
    rawPayload: string,
    scanType: ScanType,
    bus: BusRoute
  ) => Promise<ScanEvaluationResult>;
  initialQuickToken?: string | null;
  onClearInitialQuickToken?: () => void;
}

export function DriverScannerView({
  buses,
  students,
  attendance,
  scanLogs,
  queuedScans,
  isNetworkOnline,
  simulateOffline,
  onToggleSimulateOffline,
  onSyncNow,
  isSyncing,
  onProcessScan,
  initialQuickToken,
  onClearInitialQuickToken,
}: DriverScannerViewProps) {
  const [selectedBusId, setSelectedBusId] = useState<string>(() => buses[0]?.busId || '');
  const [scanType, setScanType] = useState<ScanType>('boarding');
  const [manualPayload, setManualPayload] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<ScanEvaluationResult | null>(null);
  const [rosterTab, setRosterTab] = useState<'boarded' | 'missing_dropoff' | 'logs'>('boarded');
  const [inspectStudent, setInspectStudent] = useState<Student | null>(null);
  const [processingScan, setProcessingScan] = useState(false);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const cameraCooldownRef = useRef<{ payload: string; ts: number }>({ payload: '', ts: 0 });
  const manualInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!selectedBusId && buses.length > 0) {
      setSelectedBusId(buses[0].busId);
    } else if (selectedBusId && buses.length > 0 && !buses.some((b) => b.busId === selectedBusId)) {
      setSelectedBusId(buses[0].busId);
    }
  }, [buses, selectedBusId]);

  const activeBus = useMemo(
    () => buses.find((b) => b.busId === selectedBusId) || buses[0] || null,
    [buses, selectedBusId]
  );

  const todayKey = getTodayDateKey();
  const effectiveOffline = !isNetworkOnline || simulateOffline;

  // Combine live Firestore attendance with locally queued offline attendance for real-time bus display
  const mergedTodayAttendance = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    attendance
      .filter((a) => a.dateKey === todayKey)
      .forEach((a) => map.set(a.recordId, a));
    queuedScans
      .filter((q) => q.attendance.dateKey === todayKey)
      .forEach((q) => map.set(q.attendance.recordId, q.attendance));
    return Array.from(map.values());
  }, [attendance, queuedScans, todayKey]);

  const busStudents = useMemo(
    () => (activeBus ? students.filter((s) => s.busId === activeBus.busId) : []),
    [students, activeBus]
  );

  const busTodayAttendance = useMemo(
    () => (activeBus ? mergedTodayAttendance.filter((a) => a.busId === activeBus.busId) : []),
    [mergedTodayAttendance, activeBus]
  );

  const boardedRecords = useMemo(
    () =>
      busTodayAttendance
        .filter((a) => a.scanType === 'boarding')
        .sort((a, b) => b.scannedAtIso.localeCompare(a.scannedAtIso)),
    [busTodayAttendance]
  );

  const dropoffStudentIds = useMemo(
    () => new Set(busTodayAttendance.filter((a) => a.scanType === 'dropoff').map((a) => a.studentId)),
    [busTodayAttendance]
  );

  const missingDropoffStudents = useMemo(() => {
    const boardedIds = new Set(boardedRecords.map((b) => b.studentId));
    return busStudents.filter((s) => boardedIds.has(s.studentId) && !dropoffStudentIds.has(s.studentId));
  }, [busStudents, boardedRecords, dropoffStudentIds]);

  const busLogs = useMemo(() => {
    if (!activeBus) return [];
    const queuedLogs: ScanLog[] = queuedScans
      .filter((q) => q.scanLog.busId === activeBus.busId)
      .map((q) => q.scanLog);
    return [...queuedLogs, ...scanLogs.filter((l) => l.busId === activeBus.busId)]
      .sort((a, b) => b.scannedAtIso.localeCompare(a.scannedAtIso))
      .slice(0, 30);
  }, [activeBus, scanLogs, queuedScans]);

  const triggerScan = async (payload: string) => {
    if (!activeBus || !payload.trim() || processingScan) return;
    setProcessingScan(true);
    try {
      const result = await onProcessScan(payload.trim(), scanType, activeBus);
      setLastResult(result);
    } finally {
      setProcessingScan(false);
    }
  };

  useEffect(() => {
    if (initialQuickToken && activeBus) {
      void triggerScan(initialQuickToken);
      onClearInitialQuickToken?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuickToken, activeBus?.busId]);

  const stopCamera = async () => {
    if (scannerRef.current) {
      try {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop();
        }
        scannerRef.current.clear();
      } catch {
        // Ignore cleanup errors when element already unmounted
      }
      scannerRef.current = null;
    }
    setCameraActive(false);
  };

  const startCamera = async () => {
    setCameraError(null);
    if (!activeBus) {
      setCameraError('Select a bus route before starting the camera scanner.');
      return;
    }
    try {
      await stopCamera();
      setCameraActive(true);
      // Wait next animation frame for DOM container
      await new Promise((resolve) => setTimeout(resolve, 60));
      const qr = new Html5Qrcode('bus-qr-reader');
      scannerRef.current = qr;
      await qr.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        (decodedText) => {
          const now = Date.now();
          if (
            cameraCooldownRef.current.payload === decodedText &&
            now - cameraCooldownRef.current.ts < 2500
          ) {
            return;
          }
          cameraCooldownRef.current = { payload: decodedText, ts: now };
          void triggerScan(decodedText);
        },
        () => {
          // Ignore frame decode misses
        }
      );
    } catch (err) {
      setCameraActive(false);
      setCameraError(
        err instanceof Error
          ? `Camera unavailable: ${err.message}. Use the hardware/manual QR input or student pass selector below.`
          : 'Camera permission denied or unavailable on this device.'
      );
    }
  };

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, []);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualPayload.trim()) return;
    void triggerScan(manualPayload);
    setManualPayload('');
    manualInputRef.current?.focus();
  };

  if (!activeBus) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center max-w-2xl mx-auto">
        <Bus className="w-10 h-10 text-slate-400 mx-auto mb-3" />
        <h2 className="text-lg font-semibold text-slate-900">No Buses Assigned Yet</h2>
        <p className="text-sm text-slate-600 mt-1">
          Ask your school administrator to assign a bus route to your account or seed the campus fleet in the Admin Console.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Connectivity & Bus Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div>
            <label htmlFor="bus-selector" className="block text-xs font-medium text-slate-500 mb-1">
              Active Bus Assignment
            </label>
            <select
              id="bus-selector"
              value={activeBus.busId}
              onChange={(e) => {
                setSelectedBusId(e.target.value);
                setLastResult(null);
              }}
              className="h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
            >
              {buses.map((bus) => (
                <option key={bus.busId} value={bus.busId}>
                  {bus.busNumber} — {bus.routeName}
                </option>
              ))}
            </select>
          </div>

          <div className="hidden sm:block h-10 w-px bg-slate-200" />

          <div className="text-xs text-slate-600 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-900">Driver: {activeBus.driverName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{activeBus.driverPhone}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{activeBus.plateNumber}</span>
            </div>
            <div className="text-slate-500 truncate max-w-xl">
              Stops: {activeBus.routeStops.join(' → ')}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-medium px-3 py-2 rounded-lg bg-slate-50 border border-slate-200">
            {effectiveOffline ? (
              <>
                <WifiOff className="w-4 h-4 text-amber-600" />
                <span className="text-amber-800">Offline Storage Active</span>
              </>
            ) : (
              <>
                <Wifi className="w-4 h-4 text-emerald-600" />
                <span className="text-emerald-800">Cloud Sync Live</span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleSimulateOffline}
            className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
              simulateOffline
                ? 'bg-amber-50 border-amber-300 text-amber-900'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {simulateOffline ? 'Exit Offline Test' : 'Simulate Offline Zone'}
          </button>

          {queuedScans.length > 0 && (
            <button
              type="button"
              disabled={effectiveOffline || isSyncing}
              onClick={() => void onSyncNow()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              Sync {queuedScans.length} Queued
            </button>
          )}
        </div>
      </div>

      {/* Main Split: Scanner Input (Left) + Live Scan Result & Bus Roster (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Scanner Column */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">Bus QR Scanner</h2>
              <p className="text-xs text-slate-500">
                Select scan mode and read student ID cards
              </p>
            </div>
            <div className="text-xs font-mono text-slate-600 tabular-nums">
              {busTodayAttendance.filter((a) => a.scanType === 'boarding').length}/{busStudents.length} boarded
            </div>
          </div>

          {/* Scan Mode Segmented Switch */}
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setScanType('boarding')}
              className={`min-h-[44px] px-3 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                scanType === 'boarding'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Morning / Boarding Scan
            </button>
            <button
              type="button"
              onClick={() => setScanType('dropoff')}
              className={`min-h-[44px] px-3 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                scanType === 'dropoff'
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Exit / Drop-off Scan
            </button>
          </div>

          {/* Camera Viewfinder */}
          <div className="border border-slate-200 rounded-xl overflow-hidden bg-slate-950">
            {cameraActive ? (
              <div className="p-3 space-y-3">
                <div id="bus-qr-reader" className="w-full rounded-lg overflow-hidden bg-black" />
                <button
                  type="button"
                  onClick={() => void stopCamera()}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-700 rounded-lg transition-colors cursor-pointer"
                >
                  <CameraOff className="w-4 h-4" />
                  Stop Camera Scanner
                </button>
              </div>
            ) : (
              <div className="p-6 text-center space-y-3">
                <div className="w-12 h-12 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center mx-auto text-amber-400">
                  <Camera className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-white">Camera QR Reader</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Point device camera at a student&apos;s printed ID card QR code
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 text-xs font-semibold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg transition-colors cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  Start Camera Scanner
                </button>
              </div>
            )}
          </div>

          {cameraError && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>{cameraError}</span>
            </div>
          )}

          {/* Fixed Hardware / Manual QR Token Entry */}
          <form onSubmit={handleManualSubmit} className="space-y-2 pt-2 border-t border-slate-100">
            <label
              htmlFor="hardware-qr-input"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700"
            >
              <Keyboard className="w-3.5 h-3.5 text-slate-500" />
              Fixed Bus Scanner / Manual QR Input
            </label>
            <div className="flex gap-2">
              <input
                ref={manualInputRef}
                id="hardware-qr-input"
                type="text"
                value={manualPayload}
                onChange={(e) => setManualPayload(e.target.value)}
                placeholder="Scan or paste QR code (e.g. SBUS1:...)"
                className="flex-1 min-w-0 h-11 px-3 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
              <button
                type="submit"
                disabled={processingScan || !manualPayload.trim()}
                className="h-11 px-4 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {processingScan ? 'Checking...' : 'Record Scan'}
              </button>
            </div>
          </form>

          {/* Quick-Scan Student ID Pass Drawer for Immediate Testing */}
          <div className="pt-3 border-t border-slate-100 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">
                Assigned Students on {activeBus.busNumber}
              </span>
              <span className="text-[11px] text-slate-500">Tap to simulate QR card scan</span>
            </div>
            {busStudents.length === 0 ? (
              <p className="text-xs text-slate-500 py-2">No students assigned to this bus yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {busStudents.map((stu) => {
                  const hasBoarded = boardedRecords.some((b) => b.studentId === stu.studentId);
                  const hasExited = dropoffStudentIds.has(stu.studentId);
                  return (
                    <div
                      key={stu.studentId}
                      className="flex items-center justify-between gap-3 px-3 py-2.5 bg-white hover:bg-slate-50 transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {stu.photoUrl ? (
                          <img
                            src={stu.photoUrl}
                            alt={stu.fullName}
                            referrerPolicy="no-referrer"
                            className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                            <User className="w-4 h-4 text-slate-500" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 truncate">{stu.fullName}</p>
                          <p className="text-[11px] text-slate-500 font-mono tabular-nums truncate">
                            {stu.rollNumber} · {hasExited ? 'Dropped Off' : hasBoarded ? 'On Bus' : 'Pending'}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setInspectStudent(stu)}
                          className="min-h-[36px] px-2.5 text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                          title="View Student QR ID Card"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={processingScan}
                          onClick={() => void triggerScan(stu.qrToken)}
                          className="min-h-[36px] px-3 text-[11px] font-semibold bg-slate-900 text-white hover:bg-slate-800 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                        >
                          Scan {scanType === 'boarding' ? 'In' : 'Out'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Live Scan Feedback + Bus Roster */}
        <div className="lg:col-span-7 space-y-6">
          {/* Scan Evaluation Result Card */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5">
            <h3 className="text-sm font-semibold text-slate-900 mb-3">Latest Scan Verification</h3>
            {!lastResult ? (
              <div className="py-8 text-center border border-dashed border-slate-200 rounded-xl bg-slate-50/60">
                <QrCode className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-700">Ready for Student QR Scan</p>
                <p className="text-xs text-slate-500 mt-1">
                  Scan a student ID card to display verified profile details and trigger parent notifications.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div
                  className={`p-3.5 rounded-xl border flex items-start gap-3 ${
                    lastResult.ok
                      ? lastResult.offlineQueued
                        ? 'bg-amber-50 border-amber-200 text-amber-950'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                      : 'bg-red-50 border-red-200 text-red-950'
                  }`}
                >
                  {lastResult.ok ? (
                    lastResult.offlineQueued ? (
                      <CloudOff className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                    ) : (
                      <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                    )
                  ) : (
                    <ShieldAlert className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">
                      {lastResult.ok
                        ? lastResult.offlineQueued
                          ? 'Saved Offline — Pending Cloud Sync'
                          : 'Attendance Recorded & Parent Notified'
                        : lastResult.outcome === 'duplicate'
                          ? 'Duplicate QR Scan Blocked'
                          : 'Scan Verification Rejected'}
                    </p>
                    <p className="text-xs mt-0.5 leading-relaxed">{lastResult.message}</p>
                  </div>
                </div>

                {lastResult.student && (
                  <div className="border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row gap-4 items-start bg-slate-50/50">
                    {lastResult.student.photoUrl ? (
                      <img
                        src={lastResult.student.photoUrl}
                        alt={lastResult.student.fullName}
                        referrerPolicy="no-referrer"
                        className="w-20 h-20 rounded-xl object-cover border border-slate-200 shrink-0"
                      />
                    ) : (
                      <div className="w-20 h-20 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                        <User className="w-8 h-8 text-slate-500" />
                      </div>
                    )}
                    <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs">
                      <div>
                        <span className="text-slate-500 block">Student Name & ID</span>
                        <span className="text-sm font-bold text-slate-900 block">
                          {lastResult.student.fullName}
                        </span>
                        <span className="font-mono text-slate-600 tabular-nums">
                          {lastResult.student.rollNumber}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Class & School</span>
                        <span className="font-semibold text-slate-900 block">
                          {lastResult.student.className} · Section {lastResult.student.section}
                        </span>
                        <span className="text-slate-600 block truncate">
                          {lastResult.student.schoolName}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Parent Contact</span>
                        <span className="font-semibold text-slate-900 block">
                          {lastResult.student.parentName}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono text-slate-700 tabular-nums">
                          <Phone className="w-3 h-3 text-slate-400" />
                          {lastResult.student.parentPhone}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Assigned Bus & Route</span>
                        <span className="font-mono font-semibold text-slate-900 block">
                          {lastResult.student.busNumber}
                        </span>
                        <span className="text-slate-600 block truncate">
                          {lastResult.student.routeName}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {lastResult.notification && (
                  <div className="text-xs bg-slate-900 text-slate-100 rounded-xl px-4 py-3 flex items-center justify-between gap-3">
                    <div>
                      <span className="text-amber-300 font-semibold block">
                        Parent Notification {lastResult.offlineQueued ? 'Queued' : 'Dispatched'}
                      </span>
                      <span className="text-slate-200 mt-0.5 block">
                        &ldquo;{lastResult.notification.message}&rdquo;
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Bus Roster & Scan Feed */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setRosterTab('boarded')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    rosterTab === 'boarded'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Boarded ({boardedRecords.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRosterTab('missing_dropoff')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    rosterTab === 'missing_dropoff'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Not Dropped Off ({missingDropoffStudents.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRosterTab('logs')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    rosterTab === 'logs'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Scan Attempts ({busLogs.length})
                </button>
              </div>
              <span className="text-xs font-mono text-slate-500 tabular-nums">{todayKey}</span>
            </div>

            <div className="divide-y divide-slate-100">
              {rosterTab === 'boarded' &&
                (boardedRecords.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    No boarding scans recorded on {activeBus.busNumber} today yet.
                  </div>
                ) : (
                  boardedRecords.map((rec) => {
                    const exited = busTodayAttendance.find(
                      (a) => a.studentId === rec.studentId && a.scanType === 'dropoff'
                    );
                    return (
                      <div
                        key={rec.recordId}
                        className="px-5 py-3 flex items-center justify-between gap-4 text-xs"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {rec.photoUrl ? (
                            <img
                              src={rec.photoUrl}
                              alt={rec.studentName}
                              referrerPolicy="no-referrer"
                              className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                              <User className="w-4 h-4 text-slate-500" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 truncate">{rec.studentName}</p>
                            <p className="text-slate-500 font-mono tabular-nums truncate">
                              {rec.rollNumber} · {rec.classSection}
                            </p>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-mono font-medium text-emerald-700 tabular-nums">
                            Boarded {formatTimeLabel(rec.scannedAtIso)}
                          </p>
                          <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                            {exited
                              ? `Dropped off ${formatTimeLabel(exited.scannedAtIso)}`
                              : 'Currently on bus'}
                          </p>
                        </div>
                      </div>
                    );
                  })
                ))}

              {rosterTab === 'missing_dropoff' &&
                (missingDropoffStudents.length === 0 ? (
                  <div className="p-8 text-center text-xs text-emerald-700 font-medium">
                    All boarded students on {activeBus.busNumber} have been safely dropped off.
                  </div>
                ) : (
                  missingDropoffStudents.map((stu) => {
                    const boardRec = boardedRecords.find((b) => b.studentId === stu.studentId);
                    return (
                      <div
                        key={stu.studentId}
                        className="px-5 py-3 flex items-center justify-between gap-4 text-xs bg-amber-50/40"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {stu.photoUrl ? (
                            <img
                              src={stu.photoUrl}
                              alt={stu.fullName}
                              referrerPolicy="no-referrer"
                              className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                              <User className="w-4 h-4 text-slate-500" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 truncate">{stu.fullName}</p>
                            <p className="text-slate-500 truncate">
                              Stop: {stu.pickupStop} · Parent: {stu.parentPhone}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="text-amber-800 font-medium font-mono tabular-nums">
                            Boarded {boardRec ? formatTimeLabel(boardRec.scannedAtIso) : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setScanType('dropoff');
                              void onProcessScan(stu.qrToken, 'dropoff', activeBus).then(setLastResult);
                            }}
                            className="px-3 py-1.5 bg-amber-600 text-white font-semibold rounded-lg hover:bg-amber-700 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            Record Drop-off
                          </button>
                        </div>
                      </div>
                    );
                  })
                ))}

              {rosterTab === 'logs' &&
                (busLogs.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    No scan attempts logged for {activeBus.busNumber} yet.
                  </div>
                ) : (
                  busLogs.map((log) => (
                    <div
                      key={log.logId}
                      className="px-5 py-3 flex items-center justify-between gap-4 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900">
                          {log.studentName || 'Unrecognized QR'}{' '}
                          <span className="font-normal text-slate-500">
                            · {log.scanType === 'boarding' ? 'Boarding' : 'Drop-off'}
                          </span>
                        </p>
                        <p className="text-slate-600 truncate mt-0.5">{log.reason}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <span
                          className={`font-semibold ${
                            log.outcome === 'success' ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {log.outcome === 'success'
                            ? 'Success'
                            : log.outcome === 'duplicate'
                              ? 'Duplicate Blocked'
                              : log.outcome === 'wrong_bus'
                                ? 'Wrong Bus'
                                : log.outcome === 'not_boarded'
                                  ? 'Not Boarded'
                                  : 'Invalid QR'}
                        </span>
                        <span className="block text-[11px] font-mono text-slate-400 tabular-nums">
                          {formatDateTimeLabel(log.scannedAtIso)}
                        </span>
                      </div>
                    </div>
                  ))
                ))}
            </div>
          </div>
        </div>
      </div>

      <StudentIdCardModal
        student={inspectStudent}
        onClose={() => setInspectStudent(null)}
        onQuickTestScan={(token) => void triggerScan(token)}
      />
    </div>
  );
}
