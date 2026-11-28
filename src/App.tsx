import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import {
  Bell,
  Bus,
  LogIn,
  LogOut,
  QrCode,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './firebase';
import { AdminDashboardView } from './components/AdminDashboardView';
import { DriverScannerView } from './components/DriverScannerView';
import { ParentPortalView } from './components/ParentPortalView';
import {
  listOfflineScans,
  loadOfflineSnapshot,
  saveOfflineSnapshot,
} from './services/offlineQueue';
import { CAMPUS_BUS_BANNER, seedCampusFleet } from './services/seedData';
import {
  ensureUserProfile,
  flushOfflineQueue,
  processQrScan,
} from './services/transitDb';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  type AttendanceRecord,
  type BusRoute,
  type ParentNotification,
  type QueuedScanPayload,
  type ScanLog,
  type ScanType,
  type Student,
  type UserProfile,
} from './types/transit';

type PortalView = 'admin' | 'driver' | 'parent';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [buses, setBuses] = useState<BusRoute[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [notifications, setNotifications] = useState<ParentNotification[]>([]);
  const [scanLogs, setScanLogs] = useState<ScanLog[]>([]);
  const [busesLoaded, setBusesLoaded] = useState(false);
  const [studentsLoaded, setStudentsLoaded] = useState(false);

  const [activePortal, setActivePortal] = useState<PortalView>('admin');
  const [quickScanToken, setQuickScanToken] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const autoSeededRef = useRef(false);

  const [isNetworkOnline, setIsNetworkOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [simulateOffline, setSimulateOffline] = useState(false);
  const [queuedScans, setQueuedScans] = useState<QueuedScanPayload[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);

  const normalizedEmail = (user?.email || '').trim().toLowerCase();
  const isBootstrappedAdmin =
    Boolean(user?.emailVerified) && normalizedEmail === BOOTSTRAPPED_ADMIN_EMAIL;
  const isAdmin = isBootstrappedAdmin || userProfile?.role === 'admin';
  const isAttendant = isAdmin || buses.length > 0;

  const refreshQueuedScans = useCallback(async () => {
    const items = await listOfflineScans();
    setQueuedScans(items);
  }, []);

  const handleSyncNow = useCallback(async () => {
    if (!isNetworkOnline || simulateOffline || isSyncing) return;
    setIsSyncing(true);
    try {
      await flushOfflineQueue();
      await refreshQueuedScans();
    } finally {
      setIsSyncing(false);
    }
  }, [isNetworkOnline, simulateOffline, isSyncing, refreshQueuedScans]);

  useEffect(() => {
    const handleOnline = () => {
      setIsNetworkOnline(true);
    };
    const handleOffline = () => {
      setIsNetworkOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    void refreshQueuedScans();
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [refreshQueuedScans]);

  // Auto-flush offline queue when connectivity returns and simulation mode is off
  useEffect(() => {
    if (isNetworkOnline && !simulateOffline && queuedScans.length > 0 && user) {
      void handleSyncNow();
    }
  }, [isNetworkOnline, simulateOffline, queuedScans.length, user, handleSyncNow]);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthError(null);
      if (!nextUser) {
        setUserProfile(null);
        setBuses([]);
        setStudents([]);
        setAttendance([]);
        setNotifications([]);
        setScanLogs([]);
        setBusesLoaded(false);
        setStudentsLoaded(false);
        setAuthReady(true);
        return;
      }

      try {
        const profile = await ensureUserProfile(nextUser);
        setUserProfile(profile);
        const nextEmail = (nextUser.email || '').trim().toLowerCase();
        if (nextEmail === BOOTSTRAPPED_ADMIN_EMAIL || profile.role === 'admin') {
          setActivePortal('admin');
        } else {
          setActivePortal('parent');
        }
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Failed to load user profile.');
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, []);

  // Load offline snapshot fallback if device starts offline
  useEffect(() => {
    if (!isNetworkOnline) {
      void loadOfflineSnapshot().then((snap) => {
        if (snap) {
          if (buses.length === 0) setBuses(snap.buses);
          if (students.length === 0) setStudents(snap.students);
          if (attendance.length === 0) setAttendance(snap.attendance);
        }
      });
    }
  }, [isNetworkOnline, buses.length, students.length, attendance.length]);

  // Real-time Firestore listeners (strictly rule-compliant per role!)
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified || !normalizedEmail) {
      return undefined;
    }

    const unsubs: Array<() => void> = [];

    if (isBootstrappedAdmin) {
      unsubs.push(
        onSnapshot(
          collection(db, 'buses'),
          (snap) => {
            setBuses(snap.docs.map((d) => d.data() as BusRoute));
            setBusesLoaded(true);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'buses')
        )
      );

      unsubs.push(
        onSnapshot(
          collection(db, 'students'),
          (snap) => {
            setStudents(snap.docs.map((d) => d.data() as Student));
            setStudentsLoaded(true);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'students')
        )
      );

      unsubs.push(
        onSnapshot(
          collection(db, 'attendance'),
          (snap) => {
            setAttendance(snap.docs.map((d) => d.data() as AttendanceRecord));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'attendance')
        )
      );

      unsubs.push(
        onSnapshot(
          collection(db, 'notifications'),
          (snap) => {
            setNotifications(snap.docs.map((d) => d.data() as ParentNotification));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
        )
      );

      unsubs.push(
        onSnapshot(
          collection(db, 'scanLogs'),
          (snap) => {
            setScanLogs(snap.docs.map((d) => d.data() as ScanLog));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'scanLogs')
        )
      );
    } else {
      // Scoped queries for Parents and Bus Attendants
      const busQ = query(
        collection(db, 'buses'),
        where('attendantEmail', '==', normalizedEmail)
      );
      unsubs.push(
        onSnapshot(
          busQ,
          (snap) => {
            const list = snap.docs.map((d) => d.data() as BusRoute);
            setBuses(list);
            setBusesLoaded(true);
            if (list.length > 0 && activePortal === 'admin') {
              setActivePortal('driver');
            }
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'buses')
        )
      );

      const studentMap = new Map<string, Student>();
      const syncStudentsState = () => setStudents(Array.from(studentMap.values()));

      unsubs.push(
        onSnapshot(
          query(collection(db, 'students'), where('parentEmail', '==', normalizedEmail)),
          (snap) => {
            snap.docs.forEach((d) => studentMap.set(d.id, d.data() as Student));
            syncStudentsState();
            setStudentsLoaded(true);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'students')
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'students'), where('attendantEmail', '==', normalizedEmail)),
          (snap) => {
            snap.docs.forEach((d) => studentMap.set(d.id, d.data() as Student));
            syncStudentsState();
            setStudentsLoaded(true);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'students')
        )
      );

      const attMap = new Map<string, AttendanceRecord>();
      const syncAttState = () => setAttendance(Array.from(attMap.values()));

      unsubs.push(
        onSnapshot(
          query(collection(db, 'attendance'), where('parentEmail', '==', normalizedEmail)),
          (snap) => {
            snap.docs.forEach((d) => attMap.set(d.id, d.data() as AttendanceRecord));
            syncAttState();
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'attendance')
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'attendance'), where('attendantEmail', '==', normalizedEmail)),
          (snap) => {
            snap.docs.forEach((d) => attMap.set(d.id, d.data() as AttendanceRecord));
            syncAttState();
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'attendance')
        )
      );

      const notifMap = new Map<string, ParentNotification>();
      const syncNotifState = () => setNotifications(Array.from(notifMap.values()));

      unsubs.push(
        onSnapshot(
          query(collection(db, 'notifications'), where('parentEmail', '==', normalizedEmail)),
          (snap) => {
            snap.docs.forEach((d) => notifMap.set(d.id, d.data() as ParentNotification));
            syncNotifState();
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'notifications'), where('attendantEmail', '==', normalizedEmail)),
          (snap) => {
            snap.docs.forEach((d) => notifMap.set(d.id, d.data() as ParentNotification));
            syncNotifState();
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'scanLogs'), where('attendantEmail', '==', normalizedEmail)),
          (snap) => {
            setScanLogs(snap.docs.map((d) => d.data() as ScanLog));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'scanLogs')
        )
      );
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, user, normalizedEmail, isBootstrappedAdmin, activePortal]);

  // Persist local offline snapshot whenever Firestore syncs
  useEffect(() => {
    if (students.length > 0 || buses.length > 0) {
      void saveOfflineSnapshot(students, buses, attendance);
    }
  }, [students, buses, attendance]);

  // Auto-seed sample campus fleet once on first Admin boot when database is empty
  const handleSeedFleet = useCallback(async () => {
    if (!user || !user.email || seeding) return;
    setSeeding(true);
    try {
      await seedCampusFleet(user.email, user.uid, user.displayName || 'School Admin');
    } finally {
      setSeeding(false);
    }
  }, [user, seeding]);

  useEffect(() => {
    if (
      isBootstrappedAdmin &&
      busesLoaded &&
      studentsLoaded &&
      buses.length === 0 &&
      students.length === 0 &&
      !autoSeededRef.current
    ) {
      autoSeededRef.current = true;
      void handleSeedFleet();
    }
  }, [isBootstrappedAdmin, busesLoaded, studentsLoaded, buses.length, students.length, handleSeedFleet]);

  const handleSignIn = async () => {
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to sign in with Google right now.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const availablePortals = useMemo(() => {
    const items: Array<{ id: PortalView; label: string }> = [];
    if (isAdmin) {
      items.push({ id: 'admin', label: 'Admin Console' });
    }
    if (isAttendant) {
      items.push({ id: 'driver', label: 'Bus Scanner' });
    }
    items.push({ id: 'parent', label: 'Parent Portal' });
    return items;
  }, [isAdmin, isAttendant]);

  const unreadParentAlerts = useMemo(
    () =>
      notifications.filter(
        (n) => n.parentEmail.toLowerCase() === normalizedEmail && !n.read
      ).length,
    [notifications, normalizedEmail]
  );

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <Bus className="w-8 h-8 text-slate-900 mx-auto" />
          <p className="text-sm font-medium text-slate-600">Connecting to SafeRide Transit...</p>
        </div>
      </div>
    );
  }

  // Signed-Out Landing / Login Screen
  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <header className="bg-white border-b border-slate-200 px-6 py-4">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-8">
            <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              SafeRide Transit
            </span>
            <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
              <a href="#features" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
                QR Boarding
              </a>
              <a href="#features" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
                Parent Alerts
              </a>
              <a href="#features" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
                Offline Sync
              </a>
              <a href="#features" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
                Fleet Reports
              </a>
            </nav>
            <button
              type="button"
              disabled={signingIn}
              onClick={() => void handleSignIn()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogIn className="w-3.5 h-3.5" />
              {signingIn ? 'Signing In...' : 'Sign In'}
            </button>
          </div>
        </header>

        <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-10 lg:py-16 space-y-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <div className="space-y-3">
                <p className="text-xs font-semibold text-amber-700 tracking-wide">
                  School Bus Attendance &amp; Parent Safety Alerts
                </p>
                <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-slate-900 tracking-tight leading-[1.1] [text-wrap:balance]">
                  Every student scan verified from curb to classroom.
                </h1>
                <p className="text-base text-slate-600 leading-relaxed max-w-xl">
                  Scan student QR ID cards on board to log separate boarding and drop-off timestamps, block duplicate scans, queue attendance offline, and notify parents the second their child steps onto or exits the bus.
                </p>
              </div>

              {authError && (
                <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
                  {authError}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => void handleSignIn()}
                  className="min-h-[48px] inline-flex items-center gap-2.5 px-6 py-3 text-sm font-semibold text-white bg-slate-900 rounded-xl hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4 text-amber-400" />
                  {signingIn ? 'Opening Google Sign-In...' : 'Sign In with Google'}
                </button>
                <span className="text-xs text-slate-500">
                  Role-verified access for School Admins, Bus Attendants &amp; Parents
                </span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[280px] lg:min-h-[380px] rounded-2xl overflow-hidden border border-slate-200 bg-slate-100">
                <img
                  src={CAMPUS_BUS_BANNER}
                  alt="Yellow school bus parked at Maplewood Elementary drop-off bay"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>

          <section id="features" className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-4 border-t border-slate-200">
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-2">
              <QrCode className="w-5 h-5 text-slate-900" />
              <h2 className="text-base font-bold text-slate-900">Driver QR Scanner</h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Camera and fixed hardware scanner support with instant student photo verification, duplicate scan blocking, and missing drop-off alerts.
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-2">
              <Bell className="w-5 h-5 text-amber-600" />
              <h2 className="text-base font-bold text-slate-900">Instant Parent Alerts</h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Parents log in securely to see only their child&apos;s bus route, boarding and exit history, and real-time notifications on every scan.
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-2">
              <WifiOff className="w-5 h-5 text-slate-900" />
              <h2 className="text-base font-bold text-slate-900">Offline-First Sync</h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Records and validates attendance locally in IndexedDB during cellular dead zones and automatically syncs with Firestore once reconnected.
              </p>
            </div>
          </section>
        </main>
      </div>
    );
  }

  // Signed-In Workspace
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* 3-Zone Top Bar Contract */}
      <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3.5 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-8">
          <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            SafeRide Transit
          </span>

          <nav className="flex items-center gap-5 overflow-x-auto">
            {availablePortals.map((portal) => (
              <button
                key={portal.id}
                type="button"
                onClick={() => setActivePortal(portal.id)}
                className={`text-sm font-semibold transition-colors whitespace-nowrap shrink-0 py-1 border-b-2 cursor-pointer ${
                  activePortal === portal.id
                    ? 'text-slate-900 border-slate-900'
                    : 'text-slate-500 border-transparent hover:text-slate-900'
                }`}
              >
                {portal.label}
                {portal.id === 'parent' && unreadParentAlerts > 0
                  ? ` (${unreadParentAlerts})`
                  : ''}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline text-xs text-slate-600 truncate max-w-[180px]">
              {user.displayName || user.email}
            </span>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        {activePortal === 'admin' && isAdmin && (
          <AdminDashboardView
            buses={buses}
            students={students}
            attendance={attendance}
            notifications={notifications}
            defaultAdminEmail={normalizedEmail}
            onJumpToScannerWithToken={(token) => {
              setQuickScanToken(token);
              setActivePortal('driver');
            }}
            onSeedSampleData={handleSeedFleet}
            seeding={seeding}
          />
        )}

        {activePortal === 'driver' && isAttendant && (
          <DriverScannerView
            buses={buses}
            students={students}
            attendance={attendance}
            scanLogs={scanLogs}
            queuedScans={queuedScans}
            isNetworkOnline={isNetworkOnline}
            simulateOffline={simulateOffline}
            onToggleSimulateOffline={() => setSimulateOffline((prev) => !prev)}
            onSyncNow={handleSyncNow}
            isSyncing={isSyncing}
            initialQuickToken={quickScanToken}
            onClearInitialQuickToken={() => setQuickScanToken(null)}
            onProcessScan={async (rawPayload: string, scanType: ScanType, bus: BusRoute) => {
              const res = await processQrScan({
                rawPayload,
                scanType,
                activeBus: bus,
                students,
                existingAttendance: attendance,
                scannerUser: {
                  uid: user.uid,
                  name: user.displayName || user.email || 'Bus Attendant',
                  email: normalizedEmail,
                },
                isOffline: !isNetworkOnline || simulateOffline,
              });
              await refreshQueuedScans();
              return res;
            }}
          />
        )}

        {activePortal === 'parent' && (
          <ParentPortalView
            userEmail={normalizedEmail}
            students={students}
            attendance={attendance}
            notifications={notifications}
          />
        )}
      </main>
    </div>
  );
}
