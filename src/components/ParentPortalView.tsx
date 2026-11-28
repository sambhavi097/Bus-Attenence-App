import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Bus,
  Check,
  CheckCircle2,
  Clock,
  MapPin,
  Phone,
  ShieldCheck,
  User,
} from 'lucide-react';
import type { AttendanceRecord, ParentNotification, Student } from '../types/transit';
import { markNotificationRead } from '../services/transitDb';
import { formatDateTimeLabel, formatTimeLabel, getTodayDateKey } from '../utils/qr';

interface ParentPortalViewProps {
  userEmail: string;
  students: Student[];
  attendance: AttendanceRecord[];
  notifications: ParentNotification[];
}

export function ParentPortalView({
  userEmail,
  students,
  attendance,
  notifications,
}: ParentPortalViewProps) {
  // Strictly scope to children whose registered parentEmail matches the authenticated parent
  const myChildren = useMemo(() => {
    const normalized = userEmail.trim().toLowerCase();
    return students.filter((s) => s.parentEmail.trim().toLowerCase() === normalized);
  }, [students, userEmail]);

  const [selectedChildId, setSelectedChildId] = useState<string>(() => myChildren[0]?.studentId || '');
  const [browserAlertsEnabled, setBrowserAlertsEnabled] = useState<boolean>(
    typeof Notification !== 'undefined' && Notification.permission === 'granted'
  );
  const seenNotifIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!selectedChildId && myChildren.length > 0) {
      setSelectedChildId(myChildren[0].studentId);
    } else if (
      selectedChildId &&
      myChildren.length > 0 &&
      !myChildren.some((c) => c.studentId === selectedChildId)
    ) {
      setSelectedChildId(myChildren[0].studentId);
    }
  }, [myChildren, selectedChildId]);

  const activeChild = useMemo(
    () => myChildren.find((c) => c.studentId === selectedChildId) || myChildren[0] || null,
    [myChildren, selectedChildId]
  );

  const childNotifications = useMemo(() => {
    if (!activeChild) return [];
    return notifications
      .filter((n) => n.studentId === activeChild.studentId)
      .sort((a, b) => b.dateKey.localeCompare(a.dateKey) || b.eventTimeLabel.localeCompare(a.eventTimeLabel));
  }, [notifications, activeChild]);

  // Trigger optional OS/Browser push notification when a brand-new unread alert arrives
  useEffect(() => {
    if (!browserAlertsEnabled || typeof Notification === 'undefined') return;
    childNotifications.forEach((n) => {
      if (!seenNotifIdsRef.current.has(n.notificationId)) {
        seenNotifIdsRef.current.add(n.notificationId);
        if (!n.read) {
          try {
            new Notification(`SafeRide Alert · ${n.busNumber}`, { body: n.message });
          } catch {
            // Ignore notification errors in restricted iframes
          }
        }
      }
    });
  }, [childNotifications, browserAlertsEnabled]);

  const requestPushPermission = async () => {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    setBrowserAlertsEnabled(perm === 'granted');
  };

  const todayKey = getTodayDateKey();

  const childAttendance = useMemo(() => {
    if (!activeChild) return [];
    return attendance
      .filter((a) => a.studentId === activeChild.studentId)
      .sort((a, b) => b.scannedAtIso.localeCompare(a.scannedAtIso));
  }, [attendance, activeChild]);

  const todayBoarding = useMemo(
    () =>
      childAttendance.find((a) => a.dateKey === todayKey && a.scanType === 'boarding') || null,
    [childAttendance, todayKey]
  );

  const todayDropoff = useMemo(
    () =>
      childAttendance.find((a) => a.dateKey === todayKey && a.scanType === 'dropoff') || null,
    [childAttendance, todayKey]
  );

  if (myChildren.length === 0) {
    return (
      <div className="max-w-2xl mx-auto bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
        <ShieldCheck className="w-10 h-10 text-slate-400 mx-auto" />
        <h2 className="text-lg font-bold text-slate-900">No Linked Student Profiles</h2>
        <p className="text-sm text-slate-600 leading-relaxed">
          Your signed-in account (<span className="font-mono text-slate-900">{userEmail}</span>) is not currently registered as a parent email on any student record. Ask your school administrator to register your email under Students &amp; QR IDs.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Child Switcher & Browser Alert Opt-in */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {myChildren.map((child) => (
            <button
              key={child.studentId}
              type="button"
              onClick={() => setSelectedChildId(child.studentId)}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                activeChild?.studentId === child.studentId
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {child.fullName} · {child.className}-{child.section}
            </button>
          ))}
        </div>

        {typeof Notification !== 'undefined' && !browserAlertsEnabled && (
          <button
            type="button"
            onClick={() => void requestPushPermission()}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-white border border-slate-200 text-slate-800 rounded-xl hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap self-start sm:self-auto"
          >
            <Bell className="w-4 h-4 text-amber-600" />
            Enable Mobile Push Alerts
          </button>
        )}
      </div>

      {activeChild && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Child Card + Bus Route */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-5">
              <div className="flex items-center gap-4">
                {activeChild.photoUrl ? (
                  <img
                    src={activeChild.photoUrl}
                    alt={activeChild.fullName}
                    referrerPolicy="no-referrer"
                    className="w-20 h-20 rounded-2xl object-cover border border-slate-200 shrink-0"
                  />
                ) : (
                  <div className="w-20 h-20 rounded-2xl bg-slate-100 flex items-center justify-center shrink-0">
                    <User className="w-8 h-8 text-slate-500" />
                  </div>
                )}
                <div className="min-w-0">
                  <h2 className="text-xl font-bold text-slate-900 truncate">
                    {activeChild.fullName}
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {activeChild.className} · Section {activeChild.section}
                  </p>
                  <p className="text-xs font-mono text-slate-500 tabular-nums mt-0.5">
                    ID: {activeChild.rollNumber} · {activeChild.schoolName}
                  </p>
                </div>
              </div>

              {/* Today's Live Status Summary */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">Today&apos;s Transit Status</span>
                  <span className="font-mono text-slate-500 tabular-nums">{todayKey}</span>
                </div>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="bg-white border border-slate-200 rounded-lg p-3">
                    <span className="text-slate-500 block">Boarding</span>
                    {todayBoarding ? (
                      <>
                        <span className="font-semibold text-emerald-700 mt-0.5 block">Boarded</span>
                        <span className="font-mono text-slate-600 tabular-nums">
                          {formatTimeLabel(todayBoarding.scannedAtIso)}
                        </span>
                      </>
                    ) : (
                      <span className="font-medium text-slate-400 mt-0.5 block">Not scanned yet</span>
                    )}
                  </div>
                  <div className="bg-white border border-slate-200 rounded-lg p-3">
                    <span className="text-slate-500 block">Drop-off</span>
                    {todayDropoff ? (
                      <>
                        <span className="font-semibold text-emerald-700 mt-0.5 block">
                          Safely Exited
                        </span>
                        <span className="font-mono text-slate-600 tabular-nums">
                          {formatTimeLabel(todayDropoff.scannedAtIso)}
                        </span>
                      </>
                    ) : todayBoarding ? (
                      <span className="font-semibold text-amber-700 mt-0.5 block">
                        In Transit on Bus
                      </span>
                    ) : (
                      <span className="font-medium text-slate-400 mt-0.5 block">Pending</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Assigned Bus & Route */}
              <div className="border-t border-slate-100 pt-4 space-y-3 text-xs">
                <h3 className="font-semibold text-slate-900">Assigned Bus &amp; Stop</h3>
                <div className="flex items-start gap-3">
                  <Bus className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
                  <div>
                    <p className="font-mono font-bold text-slate-900">{activeChild.busNumber}</p>
                    <p className="text-slate-600">{activeChild.routeName}</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <MapPin className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
                  <div>
                    <p className="font-medium text-slate-900">Assigned Stop</p>
                    <p className="text-slate-600">{activeChild.pickupStop}</p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Phone className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
                  <div>
                    <p className="font-medium text-slate-900">Registered Parent Contact</p>
                    <p className="text-slate-600 font-mono tabular-nums">
                      {activeChild.parentName} · {activeChild.parentPhone}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Real-Time Parent Notifications + Attendance History */}
          <div className="lg:col-span-7 space-y-6">
            {/* Real-Time Notifications */}
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Bell className="w-4 h-4 text-amber-600" />
                  <h3 className="text-sm font-bold text-slate-900">Real-Time Parent Alerts</h3>
                </div>
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  {childNotifications.filter((n) => !n.read).length} unread
                </span>
              </div>

              <div className="divide-y divide-slate-100">
                {childNotifications.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    Automatic alerts will appear here the moment {activeChild.fullName}&apos;s QR card is scanned on {activeChild.busNumber}.
                  </div>
                ) : (
                  childNotifications.map((notif) => (
                    <div
                      key={notif.notificationId}
                      className={`p-4 flex items-start justify-between gap-4 ${
                        notif.read ? 'bg-white' : 'bg-amber-50/50'
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <CheckCircle2
                          className={`w-5 h-5 shrink-0 mt-0.5 ${
                            notif.scanType === 'boarding' ? 'text-emerald-600' : 'text-slate-900'
                          }`}
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 leading-relaxed">
                            {notif.message}
                          </p>
                          <p className="text-[11px] font-mono text-slate-500 tabular-nums mt-1">
                            {notif.dateKey} · {notif.eventTimeLabel} · Bus {notif.busNumber}
                          </p>
                        </div>
                      </div>
                      {!notif.read && (
                        <button
                          type="button"
                          onClick={() => void markNotificationRead(notif.notificationId)}
                          className="min-h-[36px] px-2.5 text-[11px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg shrink-0 flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Mark Read
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Boarding & Drop-off Attendance History */}
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-slate-500" />
                  <h3 className="text-sm font-bold text-slate-900">
                    Boarding &amp; Drop-off History
                  </h3>
                </div>
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  {childAttendance.length} scans
                </span>
              </div>

              <div className="divide-y divide-slate-100">
                {childAttendance.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    No boarding or drop-off attendance records recorded yet.
                  </div>
                ) : (
                  childAttendance.map((rec) => (
                    <div
                      key={rec.recordId}
                      className="px-5 py-3.5 flex items-center justify-between gap-4 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-slate-900">
                          {rec.scanType === 'boarding' ? 'Bus Boarding Scan' : 'Bus Drop-off Scan'}
                        </p>
                        <p className="text-slate-500 mt-0.5">
                          {rec.busNumber} · {rec.routeName}
                        </p>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <span
                          className={`font-semibold block ${
                            rec.scanType === 'boarding' ? 'text-emerald-700' : 'text-slate-900'
                          }`}
                        >
                          {formatDateTimeLabel(rec.scannedAtIso)}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {rec.syncStatus === 'offline_synced' ? 'Offline Synced' : 'Live Synced'}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
