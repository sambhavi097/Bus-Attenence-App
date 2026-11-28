import { useMemo, useState } from 'react';
import {
  Bell,
  Bus,
  CheckCircle2,
  ClipboardList,
  Download,
  Edit3,
  FileBarChart2,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import type {
  AttendanceRecord,
  BusRoute,
  ParentNotification,
  Student,
} from '../types/transit';
import {
  exportAttendanceCsv,
  regenerateStudentQrToken,
  saveBusRoute,
  saveStudentRecord,
  deleteBusRoute,
  deleteStudentRecord,
} from '../services/transitDb';
import { STUDENT_PORTRAIT_PRESETS } from '../services/seedData';
import { formatDateTimeLabel, formatTimeLabel, generateStudentQrToken, getTodayDateKey, sanitizeIdSegment } from '../utils/qr';
import { StudentIdCardModal } from './StudentIdCardModal';

type AdminTab = 'attendance' | 'students' | 'buses' | 'reports' | 'notifications';

interface AdminDashboardViewProps {
  buses: BusRoute[];
  students: Student[];
  attendance: AttendanceRecord[];
  notifications: ParentNotification[];
  defaultAdminEmail: string;
  onJumpToScannerWithToken: (qrToken: string) => void;
  onSeedSampleData: () => Promise<void>;
  seeding: boolean;
}

export function AdminDashboardView({
  buses,
  students,
  attendance,
  notifications,
  defaultAdminEmail,
  onJumpToScannerWithToken,
  onSeedSampleData,
  seeding,
}: AdminDashboardViewProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('attendance');
  const [selectedDateKey, setSelectedDateKey] = useState<string>(getTodayDateKey());
  const [busFilter, setBusFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'boarded' | 'dropoff' | 'on_bus' | 'missing'
  >('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [reportPeriod, setReportPeriod] = useState<'daily' | 'weekly' | 'monthly'>('daily');

  const [idCardStudent, setIdCardStudent] = useState<Student | null>(null);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [showStudentForm, setShowStudentForm] = useState(false);

  const [editingBus, setEditingBus] = useState<BusRoute | null>(null);
  const [showBusForm, setShowBusForm] = useState(false);

  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Student form state
  const [sFullName, setSFullName] = useState('');
  const [sRollNumber, setSRollNumber] = useState('');
  const [sClassName, setSClassName] = useState('Grade 5');
  const [sSection, setSSection] = useState('A');
  const [sSchoolName, setSSchoolName] = useState('Maplewood Elementary School');
  const [sPhotoUrl, setSPhotoUrl] = useState<string>(STUDENT_PORTRAIT_PRESETS[0].url);
  const [sParentName, setSParentName] = useState('');
  const [sParentPhone, setSParentPhone] = useState('');
  const [sParentEmail, setSParentEmail] = useState('');
  const [sBusId, setSBusId] = useState('');
  const [sPickupStop, setSPickupStop] = useState('');

  // Bus form state
  const [bBusNumber, setBBusNumber] = useState('');
  const [bRouteName, setBRouteName] = useState('');
  const [bStopsText, setBStopsText] = useState('');
  const [bDriverName, setBDriverName] = useState('');
  const [bDriverPhone, setBDriverPhone] = useState('');
  const [bAttendantName, setBAttendantName] = useState('');
  const [bAttendantEmail, setBAttendantEmail] = useState('');
  const [bCapacity, setBCapacity] = useState('40');
  const [bPlateNumber, setBPlateNumber] = useState('');

  const flash = (msg: string) => {
    setActionFeedback(msg);
    setTimeout(() => setActionFeedback(null), 3500);
  };

  // Daily Attendance Rows combining Enrolled Students + Separate Boarding/Dropoff Records
  const dailyRows = useMemo(() => {
    const dayRecords = attendance.filter((a) => a.dateKey === selectedDateKey);
    const boardingByStudent = new Map<string, AttendanceRecord>();
    const dropoffByStudent = new Map<string, AttendanceRecord>();

    dayRecords.forEach((rec) => {
      if (rec.scanType === 'boarding') boardingByStudent.set(rec.studentId, rec);
      if (rec.scanType === 'dropoff') dropoffByStudent.set(rec.studentId, rec);
    });

    return students.map((stu) => {
      const board = boardingByStudent.get(stu.studentId);
      const drop = dropoffByStudent.get(stu.studentId);
      const state: 'dropoff' | 'on_bus' | 'missing' = drop
        ? 'dropoff'
        : board
          ? 'on_bus'
          : 'missing';

      return {
        student: stu,
        board,
        drop,
        state,
      };
    });
  }, [students, attendance, selectedDateKey]);

  const kpis = useMemo(() => {
    const total = dailyRows.length;
    const boarded = dailyRows.filter((r) => Boolean(r.board)).length;
    const droppedOff = dailyRows.filter((r) => Boolean(r.drop)).length;
    const missingOrOnBus = dailyRows.filter((r) => r.state !== 'dropoff').length;
    const onBusNotDropped = dailyRows.filter((r) => r.state === 'on_bus').length;
    return { total, boarded, droppedOff, missingOrOnBus, onBusNotDropped };
  }, [dailyRows]);

  const filteredDailyRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return dailyRows.filter((row) => {
      if (busFilter !== 'all' && row.student.busId !== busFilter) return false;
      if (statusFilter === 'boarded' && !row.board) return false;
      if (statusFilter === 'dropoff' && !row.drop) return false;
      if (statusFilter === 'on_bus' && row.state !== 'on_bus') return false;
      if (statusFilter === 'missing' && row.state !== 'missing') return false;
      if (
        q &&
        !row.student.fullName.toLowerCase().includes(q) &&
        !row.student.rollNumber.toLowerCase().includes(q) &&
        !row.student.busNumber.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [dailyRows, busFilter, statusFilter, searchQuery]);

  // Report Aggregation (Daily / Weekly / Monthly)
  const reportData = useMemo(() => {
    const anchor = new Date(`${selectedDateKey}T12:00:00`);
    const daysBack = reportPeriod === 'daily' ? 0 : reportPeriod === 'weekly' ? 6 : 29;
    const cutoff = new Date(anchor);
    cutoff.setDate(cutoff.getDate() - daysBack);
    const cutoffKey = getTodayDateKey(cutoff);

    const inRange = attendance.filter(
      (a) => a.dateKey >= cutoffKey && a.dateKey <= selectedDateKey
    );

    const byBus = buses.map((bus) => {
      const busRecords = inRange.filter((r) => r.busId === bus.busId);
      const boardings = busRecords.filter((r) => r.scanType === 'boarding').length;
      const dropoffs = busRecords.filter((r) => r.scanType === 'dropoff').length;
      const assignedCount = students.filter((s) => s.busId === bus.busId).length;
      return {
        bus,
        assignedCount,
        boardings,
        dropoffs,
        unmatched: Math.max(0, boardings - dropoffs),
      };
    });

    // Pair boarding & dropoff by dateKey + studentId for export table
    const pairMap = new Map<
      string,
      {
        dateKey: string;
        studentId: string;
        studentName: string;
        rollNumber: string;
        classSection: string;
        busNumber: string;
        routeName: string;
        parentName: string;
        parentPhone: string;
        boarding?: AttendanceRecord;
        dropoff?: AttendanceRecord;
      }
    >();

    inRange.forEach((rec) => {
      const key = `${rec.dateKey}__${rec.studentId}`;
      const existing = pairMap.get(key) || {
        dateKey: rec.dateKey,
        studentId: rec.studentId,
        studentName: rec.studentName,
        rollNumber: rec.rollNumber,
        classSection: rec.classSection,
        busNumber: rec.busNumber,
        routeName: rec.routeName,
        parentName: rec.parentName,
        parentPhone: rec.parentPhone,
      };
      if (rec.scanType === 'boarding') existing.boarding = rec;
      if (rec.scanType === 'dropoff') existing.dropoff = rec;
      pairMap.set(key, existing);
    });

    const pairedRows = Array.from(pairMap.values()).sort((a, b) =>
      b.dateKey.localeCompare(a.dateKey)
    );

    return {
      cutoffKey,
      totalBoardings: inRange.filter((r) => r.scanType === 'boarding').length,
      totalDropoffs: inRange.filter((r) => r.scanType === 'dropoff').length,
      byBus,
      pairedRows,
    };
  }, [attendance, buses, students, selectedDateKey, reportPeriod]);

  const openAddStudent = () => {
    setEditingStudent(null);
    setSFullName('');
    setSRollNumber(`MW-2026-${String(students.length + 11).padStart(3, '0')}`);
    setSClassName('Grade 5');
    setSSection('A');
    setSSchoolName('Maplewood Elementary School');
    setSPhotoUrl(STUDENT_PORTRAIT_PRESETS[students.length % STUDENT_PORTRAIT_PRESETS.length].url);
    setSParentName('');
    setSParentPhone('');
    setSParentEmail(defaultAdminEmail);
    setSBusId(buses[0]?.busId || '');
    setSPickupStop(buses[0]?.routeStops[0] || 'Main Stop');
    setShowStudentForm(true);
  };

  const openEditStudent = (stu: Student) => {
    setEditingStudent(stu);
    setSFullName(stu.fullName);
    setSRollNumber(stu.rollNumber);
    setSClassName(stu.className);
    setSSection(stu.section);
    setSSchoolName(stu.schoolName);
    setSPhotoUrl(stu.photoUrl);
    setSParentName(stu.parentName);
    setSParentPhone(stu.parentPhone);
    setSParentEmail(stu.parentEmail);
    setSBusId(stu.busId);
    setSPickupStop(stu.pickupStop);
    setShowStudentForm(true);
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetBus = buses.find((b) => b.busId === sBusId) || buses[0];
    if (!targetBus) {
      flash('Please add a school bus route first.');
      return;
    }

    setSaving(true);
    try {
      const studentId =
        editingStudent?.studentId ||
        `stu-${sanitizeIdSegment(sFullName || sRollNumber)}-${Date.now().toString(36).slice(-4)}`;
      const qrToken =
        editingStudent?.qrToken || generateStudentQrToken(studentId, sRollNumber.trim());

      await saveStudentRecord(
        {
          studentId,
          rollNumber: sRollNumber.trim(),
          fullName: sFullName.trim(),
          photoUrl: sPhotoUrl.trim(),
          className: sClassName.trim(),
          section: sSection.trim(),
          schoolName: sSchoolName.trim(),
          parentName: sParentName.trim(),
          parentPhone: sParentPhone.trim(),
          parentEmail: sParentEmail.trim().toLowerCase(),
          busId: targetBus.busId,
          busNumber: targetBus.busNumber,
          routeName: targetBus.routeName,
          pickupStop: sPickupStop.trim() || targetBus.routeStops[0] || 'Campus Stop',
          attendantEmail: targetBus.attendantEmail,
          qrToken,
          active: true,
        },
        !editingStudent
      );
      setShowStudentForm(false);
      flash(editingStudent ? `Updated ${sFullName}` : `Added ${sFullName} & generated QR ID`);
    } finally {
      setSaving(false);
    }
  };

  const openAddBus = () => {
    setEditingBus(null);
    setBBusNumber(`BUS-${300 + buses.length * 10}`);
    setBRouteName('');
    setBStopsText('Central Park Stop, Oak Ave, Maplewood Elementary');
    setBDriverName('');
    setBDriverPhone('');
    setBAttendantName('');
    setBAttendantEmail(defaultAdminEmail);
    setBCapacity('40');
    setBPlateNumber('');
    setShowBusForm(true);
  };

  const openEditBus = (bus: BusRoute) => {
    setEditingBus(bus);
    setBBusNumber(bus.busNumber);
    setBRouteName(bus.routeName);
    setBStopsText(bus.routeStops.join(', '));
    setBDriverName(bus.driverName);
    setBDriverPhone(bus.driverPhone);
    setBAttendantName(bus.attendantName);
    setBAttendantEmail(bus.attendantEmail);
    setBCapacity(String(bus.capacity));
    setBPlateNumber(bus.plateNumber);
    setShowBusForm(true);
  };

  const handleSaveBus = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const busId =
        editingBus?.busId ||
        `bus-${sanitizeIdSegment(bBusNumber)}-${Date.now().toString(36).slice(-3)}`;
      const stops = bStopsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      await saveBusRoute(
        {
          busId,
          busNumber: bBusNumber.trim(),
          routeName: bRouteName.trim(),
          routeStops: stops.length > 0 ? stops : ['Main Gate'],
          driverName: bDriverName.trim(),
          driverPhone: bDriverPhone.trim(),
          attendantName: bAttendantName.trim(),
          attendantEmail: bAttendantEmail.trim().toLowerCase(),
          capacity: Number(bCapacity) || 40,
          plateNumber: bPlateNumber.trim(),
        },
        !editingBus
      );
      setShowBusForm(false);
      flash(editingBus ? `Updated ${bBusNumber}` : `Created route ${bBusNumber}`);
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    if (activeTab === 'reports') {
      exportAttendanceCsv(
        reportData.pairedRows.map((r) => ({
          dateKey: r.dateKey,
          studentName: r.studentName,
          rollNumber: r.rollNumber,
          classSection: r.classSection,
          busNumber: r.busNumber,
          routeName: r.routeName,
          boardingStatus: r.boarding ? 'Boarded' : 'Missing',
          boardingTime: r.boarding ? formatTimeLabel(r.boarding.scannedAtIso) : '-',
          dropoffStatus: r.dropoff ? 'Dropped Off' : r.boarding ? 'On Bus' : 'Pending',
          dropoffTime: r.dropoff ? formatTimeLabel(r.dropoff.scannedAtIso) : '-',
          parentName: r.parentName,
          parentPhone: r.parentPhone,
        })),
        `saferide_${reportPeriod}_report_${selectedDateKey}.csv`
      );
      flash(`Downloaded ${reportPeriod} attendance CSV report.`);
      return;
    }

    exportAttendanceCsv(
      filteredDailyRows.map((row) => ({
        dateKey: selectedDateKey,
        studentName: row.student.fullName,
        rollNumber: row.student.rollNumber,
        classSection: `${row.student.className} - ${row.student.section}`,
        busNumber: row.student.busNumber,
        routeName: row.student.routeName,
        boardingStatus: row.board ? 'Boarded' : 'Not Boarded',
        boardingTime: row.board ? formatTimeLabel(row.board.scannedAtIso) : '-',
        dropoffStatus: row.drop ? 'Dropped Off' : row.board ? 'On Bus' : 'Pending',
        dropoffTime: row.drop ? formatTimeLabel(row.drop.scannedAtIso) : '-',
        parentName: row.student.parentName,
        parentPhone: row.student.parentPhone,
      })),
      `saferide_daily_${selectedDateKey}.csv`
    );
    flash('Downloaded daily attendance CSV.');
  };

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof ClipboardList }> = [
    { id: 'attendance', label: 'Live Attendance', icon: ClipboardList },
    { id: 'students', label: 'Students & QR IDs', icon: Users },
    { id: 'buses', label: 'Buses & Routes', icon: Bus },
    { id: 'reports', label: 'Reports & Export', icon: FileBarChart2 },
    { id: 'notifications', label: 'Parent Alerts', icon: Bell },
  ];

  return (
    <div className="space-y-6">
      {actionFeedback && (
        <div className="px-4 py-3 rounded-xl bg-slate-900 text-white text-xs font-medium flex items-center justify-between">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            {actionFeedback}
          </span>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <span className="text-xs text-slate-500 block">Enrolled Students</span>
          <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1 block">
            {kpis.total}
          </span>
          <span className="text-xs text-slate-500 mt-1 block">
            Across {buses.length} active bus routes
          </span>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <span className="text-xs text-slate-500 block">Total Boarded ({selectedDateKey})</span>
          <span className="text-2xl font-bold text-emerald-700 font-mono tabular-nums mt-1 block">
            {kpis.boarded}
          </span>
          <span className="text-xs text-slate-500 mt-1 block">
            {kpis.total > 0 ? Math.round((kpis.boarded / kpis.total) * 100) : 0}% morning check-in
          </span>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <span className="text-xs text-slate-500 block">Total Dropped Off</span>
          <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1 block">
            {kpis.droppedOff}
          </span>
          <span className="text-xs text-slate-500 mt-1 block">
            Completed safe exit scans
          </span>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <span className="text-xs text-slate-500 block">Missing / On Bus</span>
          <span className="text-2xl font-bold text-amber-700 font-mono tabular-nums mt-1 block">
            {kpis.missingOrOnBus}
          </span>
          <span className="text-xs text-slate-500 mt-1 block">
            {kpis.onBusNotDropped} on bus · {kpis.total - kpis.boarded} not boarded
          </span>
        </div>
      </div>

      {/* Empty Fleet Onboarding Prompt */}
      {buses.length === 0 && students.length === 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Initialize Campus Bus Fleet</h3>
            <p className="text-xs text-slate-600 mt-1">
              Load sample Maplewood Elementary bus routes, students with QR IDs, and attendance records, or create your own buses and students manually.
            </p>
          </div>
          <button
            type="button"
            disabled={seeding}
            onClick={() => void onSeedSampleData()}
            className="px-4 py-2.5 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {seeding ? 'Loading Sample Fleet...' : 'Load Sample Campus Fleet'}
          </button>
        </div>
      )}

      {/* Sidebar + Main Viewport */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-2xl p-2 flex lg:flex-col gap-1 overflow-x-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 text-left ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </aside>

        <section className="lg:col-span-9 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          {/* TAB 1: LIVE ATTENDANCE */}
          {activeTab === 'attendance' && (
            <div>
              <div className="p-5 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Boarding &amp; Drop-off Attendance Ledger
                  </h2>
                  <p className="text-xs text-slate-500">
                    Separate timestamped records for morning boarding and afternoon drop-off
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="date"
                    value={selectedDateKey}
                    onChange={(e) => setSelectedDateKey(e.target.value)}
                    className="h-9 px-2.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download CSV
                  </button>
                </div>
              </div>

              <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-3">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search student name, roll no, or bus..."
                    className="w-full h-9 pl-8 pr-3 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                  />
                </div>
                <select
                  value={busFilter}
                  onChange={(e) => setBusFilter(e.target.value)}
                  className="h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-700"
                >
                  <option value="all">All Buses</option>
                  {buses.map((b) => (
                    <option key={b.busId} value={b.busId}>
                      {b.busNumber}
                    </option>
                  ))}
                </select>
                <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-lg">
                  {(
                    [
                      ['all', 'All'],
                      ['boarded', 'Boarded'],
                      ['dropoff', 'Dropped Off'],
                      ['on_bus', 'On Bus'],
                      ['missing', 'Missing'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setStatusFilter(val)}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        statusFilter === val
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 bg-slate-50/50">
                      <th className="py-3 px-4">Student</th>
                      <th className="py-3 px-4">Bus &amp; Route</th>
                      <th className="py-3 px-4">Boarding Status</th>
                      <th className="py-3 px-4">Drop-off Status</th>
                      <th className="py-3 px-4 text-right">ID Card</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredDailyRows.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-10 text-center text-slate-500">
                          No matching attendance records for {selectedDateKey}.
                        </td>
                      </tr>
                    ) : (
                      filteredDailyRows.map(({ student, board, drop }) => (
                        <tr key={student.studentId} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2.5">
                              {student.photoUrl ? (
                                <img
                                  src={student.photoUrl}
                                  alt={student.fullName}
                                  referrerPolicy="no-referrer"
                                  className="w-8 h-8 rounded-lg object-cover border border-slate-200 shrink-0"
                                />
                              ) : (
                                <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                                  <User className="w-4 h-4 text-slate-500" />
                                </div>
                              )}
                              <div>
                                <p className="font-semibold text-slate-900">{student.fullName}</p>
                                <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                                  {student.rollNumber} · {student.className}-{student.section}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-mono font-semibold text-slate-900">{student.busNumber}</p>
                            <p className="text-[11px] text-slate-500 truncate max-w-[180px]">
                              {student.routeName}
                            </p>
                          </td>
                          <td className="py-3 px-4">
                            {board ? (
                              <div>
                                <span className="font-semibold text-emerald-700 block">Boarded</span>
                                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                                  {board.dateKey} · {formatTimeLabel(board.scannedAtIso)}
                                </span>
                              </div>
                            ) : (
                              <span className="text-red-700 font-medium">Missing Scan</span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            {drop ? (
                              <div>
                                <span className="font-semibold text-emerald-700 block">Dropped Off</span>
                                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                                  {drop.dateKey} · {formatTimeLabel(drop.scannedAtIso)}
                                </span>
                              </div>
                            ) : board ? (
                              <span className="text-amber-700 font-semibold">On Bus (Pending Exit)</span>
                            ) : (
                              <span className="text-slate-400">Pending</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => setIdCardStudent(student)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors cursor-pointer"
                            >
                              <QrCode className="w-3.5 h-3.5" />
                              QR Card
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 2: STUDENTS & QR IDs */}
          {activeTab === 'students' && (
            <div>
              <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Student Directory &amp; QR Credential Management
                  </h2>
                  <p className="text-xs text-slate-500">
                    Add or edit students, register parent contacts, assign buses, and generate unique QR ID cards
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openAddStudent}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  Add Student
                </button>
              </div>

              <div className="divide-y divide-slate-100">
                {students.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500">
                    No students enrolled yet. Click &ldquo;Add Student&rdquo; to register your first student.
                  </div>
                ) : (
                  students.map((stu) => (
                    <div
                      key={stu.studentId}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/70"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        {stu.photoUrl ? (
                          <img
                            src={stu.photoUrl}
                            alt={stu.fullName}
                            referrerPolicy="no-referrer"
                            className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-xl bg-slate-100 flex items-center justify-center shrink-0">
                            <User className="w-5 h-5 text-slate-500" />
                          </div>
                        )}
                        <div className="min-w-0 text-xs">
                          <p className="text-sm font-bold text-slate-900 truncate">{stu.fullName}</p>
                          <p className="text-slate-600 font-mono tabular-nums">
                            {stu.rollNumber} · {stu.className}-{stu.section} · {stu.busNumber}
                          </p>
                          <p className="text-slate-500 truncate">
                            Parent: {stu.parentName} ({stu.parentPhone}) · {stu.parentEmail}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setIdCardStudent(stu)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-900 bg-amber-100 hover:bg-amber-200 rounded-lg transition-colors cursor-pointer"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          QR ID Card
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await regenerateStudentQrToken(stu);
                            flash(`Regenerated secure QR token for ${stu.fullName}`);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                          title="Regenerate QR Token"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditStudent(stu)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                          title="Edit Student"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteStudentRecord(stu.studentId);
                            flash(`Removed ${stu.fullName}`);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-lg transition-colors cursor-pointer"
                          title="Delete Student"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* TAB 3: BUSES & ROUTES */}
          {activeTab === 'buses' && (
            <div>
              <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    School Bus Fleet &amp; Route Assignments
                  </h2>
                  <p className="text-xs text-slate-500">
                    Configure vehicles, stops, driver contacts, and bus attendant emails
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openAddBus}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  Add Bus Route
                </button>
              </div>

              <div className="divide-y divide-slate-100">
                {buses.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500">
                    No buses registered yet.
                  </div>
                ) : (
                  buses.map((bus) => {
                    const assignedCount = students.filter((s) => s.busId === bus.busId).length;
                    return (
                      <div
                        key={bus.busId}
                        className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="space-y-1 text-xs min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-sm text-slate-900">
                              {bus.busNumber}
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className="font-semibold text-slate-800">{bus.routeName}</span>
                            <span className="text-slate-400">·</span>
                            <span className="font-mono text-slate-500 tabular-nums">
                              {assignedCount}/{bus.capacity} students
                            </span>
                          </div>
                          <p className="text-slate-600">
                            Driver: {bus.driverName} ({bus.driverPhone}) · Attendant: {bus.attendantName} ({bus.attendantEmail})
                          </p>
                          <p className="text-slate-500">
                            Stops: {bus.routeStops.join(' → ')}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditBus(bus)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteBusRoute(bus.busId);
                              flash(`Deleted ${bus.busNumber}`);
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-lg transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* TAB 4: REPORTS & EXPORT */}
          {activeTab === 'reports' && (
            <div className="p-5 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Daily, Weekly &amp; Monthly Attendance Reports
                  </h2>
                  <p className="text-xs text-slate-500 font-mono tabular-nums">
                    Range: {reportData.cutoffKey} to {selectedDateKey}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    {(['daily', 'weekly', 'monthly'] as const).map((period) => (
                      <button
                        key={period}
                        type="button"
                        onClick={() => setReportPeriod(period)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md capitalize transition-colors cursor-pointer ${
                          reportPeriod === period
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {period}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export {reportPeriod} CSV
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-xs text-slate-500 block">Total Boarding Scans</span>
                  <span className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1 block">
                    {reportData.totalBoardings}
                  </span>
                </div>
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-xs text-slate-500 block">Total Drop-off Scans</span>
                  <span className="text-xl font-bold font-mono tabular-nums text-emerald-700 mt-1 block">
                    {reportData.totalDropoffs}
                  </span>
                </div>
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-xs text-slate-500 block">Completion Rate</span>
                  <span className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1 block">
                    {reportData.totalBoardings > 0
                      ? Math.round((reportData.totalDropoffs / reportData.totalBoardings) * 100)
                      : 0}
                    %
                  </span>
                </div>
              </div>

              <div className="space-y-3">
                <h3 className="text-xs font-semibold text-slate-700">Bus Route Summary</h3>
                {reportData.byBus.map((item) => {
                  const pct =
                    item.boardings > 0
                      ? Math.min(100, Math.round((item.dropoffs / item.boardings) * 100))
                      : 0;
                  return (
                    <div
                      key={item.bus.busId}
                      className="p-4 rounded-xl border border-slate-200 space-y-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">
                          {item.bus.busNumber} · {item.bus.routeName}
                        </span>
                        <span className="font-mono text-slate-600 tabular-nums">
                          {item.boardings} boarded · {item.dropoffs} dropped off · {item.unmatched} unclosed
                        </span>
                      </div>
                      <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-slate-900 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 5: PARENT NOTIFICATIONS LOG */}
          {activeTab === 'notifications' && (
            <div>
              <div className="p-5 border-b border-slate-200">
                <h2 className="text-base font-bold text-slate-900">
                  Parent Notification Dispatch Log
                </h2>
                <p className="text-xs text-slate-500">
                  Real-time boarding and exit messages automatically sent to parents
                </p>
              </div>
              <div className="divide-y divide-slate-100">
                {notifications.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500">
                    No parent notifications dispatched yet.
                  </div>
                ) : (
                  notifications.slice(0, 40).map((n) => (
                    <div
                      key={n.notificationId}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1 min-w-0">
                        <p className="font-semibold text-slate-900">
                          {n.parentName}{' '}
                          <span className="font-mono font-normal text-slate-500 tabular-nums">
                            ({n.parentPhone} · {n.parentEmail})
                          </span>
                        </p>
                        <p className="text-slate-700">&ldquo;{n.message}&rdquo;</p>
                      </div>
                      <div className="text-right shrink-0">
                        <span
                          className={`font-semibold block ${
                            n.scanType === 'boarding' ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {n.scanType === 'boarding' ? 'Boarding Alert' : 'Exit Alert'} · {n.busNumber}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                          {n.dateKey} · {n.eventTimeLabel}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Student ID Modal */}
      <StudentIdCardModal
        student={idCardStudent}
        onClose={() => setIdCardStudent(null)}
        onQuickTestScan={(token) => onJumpToScannerWithToken(token)}
      />

      {/* Add/Edit Student Modal */}
      {showStudentForm && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveStudent}
            className="bg-white border border-slate-200 rounded-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingStudent ? 'Edit Student Details' : 'Register New Student'}
              </h3>
              <button
                type="button"
                onClick={() => setShowStudentForm(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Student Full Name</label>
                <input
                  required
                  maxLength={120}
                  value={sFullName}
                  onChange={(e) => setSFullName(e.target.value)}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Student ID / Roll No.</label>
                <input
                  required
                  maxLength={32}
                  value={sRollNumber}
                  onChange={(e) => setSRollNumber(e.target.value)}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Class / Grade</label>
                <input
                  required
                  maxLength={32}
                  value={sClassName}
                  onChange={(e) => setSClassName(e.target.value)}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Section</label>
                <input
                  required
                  maxLength={16}
                  value={sSection}
                  onChange={(e) => setSSection(e.target.value)}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">School Name</label>
                <input
                  required
                  maxLength={120}
                  value={sSchoolName}
                  onChange={(e) => setSSchoolName(e.target.value)}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Parent / Guardian Name</label>
                <input
                  required
                  maxLength={120}
                  value={sParentName}
                  onChange={(e) => setSParentName(e.target.value)}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Parent Contact Phone</label>
                <input
                  required
                  maxLength={32}
                  value={sParentPhone}
                  onChange={(e) => setSParentPhone(e.target.value)}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">
                  Parent Account Email (for Parent Portal access)
                </label>
                <input
                  required
                  type="email"
                  maxLength={200}
                  value={sParentEmail}
                  onChange={(e) => setSParentEmail(e.target.value)}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Assigned School Bus</label>
                <select
                  value={sBusId}
                  onChange={(e) => setSBusId(e.target.value)}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                >
                  {buses.map((b) => (
                    <option key={b.busId} value={b.busId}>
                      {b.busNumber} — {b.routeName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Pickup / Drop-off Stop</label>
                <input
                  required
                  maxLength={100}
                  value={sPickupStop}
                  onChange={(e) => setSPickupStop(e.target.value)}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Student Portrait Photo</label>
                <div className="flex items-center gap-2 mb-2">
                  {STUDENT_PORTRAIT_PRESETS.map((preset) => (
                    <button
                      key={preset.url}
                      type="button"
                      onClick={() => setSPhotoUrl(preset.url)}
                      className={`p-0.5 rounded-lg border-2 cursor-pointer ${
                        sPhotoUrl === preset.url ? 'border-slate-900' : 'border-transparent'
                      }`}
                    >
                      <img
                        src={preset.url}
                        alt={preset.label}
                        className="w-10 h-10 rounded-md object-cover"
                      />
                    </button>
                  ))}
                </div>
                <input
                  maxLength={500}
                  value={sPhotoUrl}
                  onChange={(e) => setSPhotoUrl(e.target.value)}
                  placeholder="Or paste photo URL"
                  className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowStudentForm(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Saving...' : editingStudent ? 'Save Changes' : 'Create Student & QR'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add/Edit Bus Modal */}
      {showBusForm && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveBus}
            className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingBus ? 'Edit Bus Route' : 'Add School Bus Route'}
              </h3>
              <button
                type="button"
                onClick={() => setShowBusForm(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Bus Number</label>
                <input
                  required
                  maxLength={32}
                  value={bBusNumber}
                  onChange={(e) => setBBusNumber(e.target.value)}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">License Plate</label>
                <input
                  required
                  maxLength={32}
                  value={bPlateNumber}
                  onChange={(e) => setBPlateNumber(e.target.value)}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">Route Name</label>
                <input
                  required
                  maxLength={120}
                  value={bRouteName}
                  onChange={(e) => setBRouteName(e.target.value)}
                  placeholder="e.g. Eastview Express · Route C"
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-medium text-slate-700 mb-1">
                  Stops (comma-separated, max 15)
                </label>
                <input
                  required
                  value={bStopsText}
                  onChange={(e) => setBStopsText(e.target.value)}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Driver Name</label>
                <input
                  required
                  maxLength={100}
                  value={bDriverName}
                  onChange={(e) => setBDriverName(e.target.value)}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Driver Phone</label>
                <input
                  required
                  maxLength={32}
                  value={bDriverPhone}
                  onChange={(e) => setBDriverPhone(e.target.value)}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Attendant Name</label>
                <input
                  required
                  maxLength={100}
                  value={bAttendantName}
                  onChange={(e) => setBAttendantName(e.target.value)}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Attendant Google Email</label>
                <input
                  required
                  type="email"
                  maxLength={200}
                  value={bAttendantEmail}
                  onChange={(e) => setBAttendantEmail(e.target.value)}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Seat Capacity</label>
                <input
                  required
                  type="number"
                  min={1}
                  max={120}
                  value={bCapacity}
                  onChange={(e) => setBCapacity(e.target.value)}
                  className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg font-mono"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowBusForm(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Saving...' : editingBus ? 'Update Route' : 'Create Route'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
