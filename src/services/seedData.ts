import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { BusRoute, Student } from '../types/transit';
import { generateStudentQrToken, getTodayDateKey } from '../utils/qr';

export const CAMPUS_BUS_BANNER = '/src/assets/images/school_bus_campus_1795841743541.jpg';

export const STUDENT_PORTRAIT_PRESETS = [
  {
    label: 'Maya Portrait',
    url: '/src/assets/images/student_avatar_maya_1795841742555.jpg',
  },
  {
    label: 'Liam Portrait',
    url: '/src/assets/images/student_avatar_liam_1795841743336.jpg',
  },
  {
    label: 'Aarav Portrait',
    url: '/src/assets/images/student_avatar_aarav_1795841744145.jpg',
  },
  {
    label: 'Sofia Portrait',
    url: '/src/assets/images/student_avatar_sofia_1795841743855.jpg',
  },
] as const;

export async function seedCampusFleet(adminEmail: string, adminUid: string, adminName: string): Promise<void> {
  const normalizedAdminEmail = adminEmail.trim().toLowerCase();

  const buses: Omit<BusRoute, 'createdAt' | 'updatedAt'>[] = [
    {
      busId: 'bus-104',
      busNumber: 'BUS-104',
      routeName: 'Northridge Express · Route A',
      routeStops: [
        'Cedar Park Gate',
        'Oak & 14th Ave',
        'Maple Ridge Plaza',
        'Maplewood Elementary Bay 1',
      ],
      driverName: 'Marcus Vance',
      driverPhone: '+1 (555) 234-8891',
      attendantName: 'Elena Brooks',
      attendantEmail: normalizedAdminEmail,
      capacity: 42,
      plateNumber: 'SCH-4092',
    },
    {
      busId: 'bus-208',
      busNumber: 'BUS-208',
      routeName: 'Westside Commons · Route B',
      routeStops: [
        'Harbor View Circle',
        'Birchwood Library',
        'Summit Hill Stop',
        'Maplewood Elementary Bay 2',
      ],
      driverName: 'David Reyes',
      driverPhone: '+1 (555) 391-4402',
      attendantName: 'Hannah Park',
      attendantEmail: normalizedAdminEmail,
      capacity: 38,
      plateNumber: 'SCH-7715',
    },
  ];

  const students: Omit<Student, 'createdAt' | 'updatedAt'>[] = [
    {
      studentId: 'stu-maya-lin',
      rollNumber: 'MW-2026-014',
      fullName: 'Maya Lin',
      photoUrl: STUDENT_PORTRAIT_PRESETS[0].url,
      className: 'Grade 5',
      section: 'A',
      schoolName: 'Maplewood Elementary School',
      parentName: 'Claire Lin',
      parentPhone: '+1 (555) 612-3019',
      parentEmail: normalizedAdminEmail,
      busId: 'bus-104',
      busNumber: 'BUS-104',
      routeName: 'Northridge Express · Route A',
      pickupStop: 'Oak & 14th Ave',
      attendantEmail: normalizedAdminEmail,
      qrToken: generateStudentQrToken('stu-maya-lin', 'MW-2026-014', 'M5A1'),
      active: true,
    },
    {
      studentId: 'stu-liam-oconnor',
      rollNumber: 'MW-2026-027',
      fullName: "Liam O'Connor",
      photoUrl: STUDENT_PORTRAIT_PRESETS[1].url,
      className: 'Grade 6',
      section: 'B',
      schoolName: 'Maplewood Elementary School',
      parentName: "Daniel O'Connor",
      parentPhone: '+1 (555) 824-1940',
      parentEmail: 'daniel.oconnor@example.com',
      busId: 'bus-104',
      busNumber: 'BUS-104',
      routeName: 'Northridge Express · Route A',
      pickupStop: 'Maple Ridge Plaza',
      attendantEmail: normalizedAdminEmail,
      qrToken: generateStudentQrToken('stu-liam-oconnor', 'MW-2026-027', 'L6B2'),
      active: true,
    },
    {
      studentId: 'stu-aarav-patel',
      rollNumber: 'MW-2026-039',
      fullName: 'Aarav Patel',
      photoUrl: STUDENT_PORTRAIT_PRESETS[2].url,
      className: 'Grade 4',
      section: 'C',
      schoolName: 'Maplewood Elementary School',
      parentName: 'Priya Patel',
      parentPhone: '+1 (555) 479-5521',
      parentEmail: normalizedAdminEmail,
      busId: 'bus-104',
      busNumber: 'BUS-104',
      routeName: 'Northridge Express · Route A',
      pickupStop: 'Cedar Park Gate',
      attendantEmail: normalizedAdminEmail,
      qrToken: generateStudentQrToken('stu-aarav-patel', 'MW-2026-039', 'A4C3'),
      active: true,
    },
    {
      studentId: 'stu-sofia-mendez',
      rollNumber: 'MW-2026-052',
      fullName: 'Sofia Mendez',
      photoUrl: STUDENT_PORTRAIT_PRESETS[3].url,
      className: 'Grade 6',
      section: 'A',
      schoolName: 'Maplewood Elementary School',
      parentName: 'Carlos Mendez',
      parentPhone: '+1 (555) 903-7784',
      parentEmail: 'carlos.mendez@example.com',
      busId: 'bus-208',
      busNumber: 'BUS-208',
      routeName: 'Westside Commons · Route B',
      pickupStop: 'Birchwood Library',
      attendantEmail: normalizedAdminEmail,
      qrToken: generateStudentQrToken('stu-sofia-mendez', 'MW-2026-052', 'S6A4'),
      active: true,
    },
  ];

  for (const bus of buses) {
    try {
      await setDoc(doc(db, 'buses', bus.busId), {
        ...bus,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `buses/${bus.busId}`);
    }
  }

  for (const student of students) {
    try {
      await setDoc(doc(db, 'students', student.studentId), {
        ...student,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `students/${student.studentId}`);
    }
  }

  // Seed 2 realistic attendance scans for today so dashboards start populated while leaving Aarav & Sofia ready for live scanning
  const todayKey = getTodayDateKey();
  const morningIso = new Date(new Date().setHours(7, 42, 0, 0)).toISOString();
  const dropoffIso = new Date(new Date().setHours(8, 18, 0, 0)).toISOString();

  const maya = students[0];
  const liam = students[1];

  const sampleAttendance = [
    {
      recordId: `${todayKey}_${maya.studentId}_boarding`,
      dateKey: todayKey,
      scanType: 'boarding' as const,
      studentId: maya.studentId,
      rollNumber: maya.rollNumber,
      studentName: maya.fullName,
      classSection: `${maya.className} - ${maya.section}`,
      photoUrl: maya.photoUrl,
      busId: maya.busId,
      busNumber: maya.busNumber,
      routeName: maya.routeName,
      parentName: maya.parentName,
      parentPhone: maya.parentPhone,
      parentEmail: maya.parentEmail,
      attendantEmail: maya.attendantEmail,
      scannedByUid: adminUid,
      scannedByName: adminName,
      scannedAtIso: morningIso,
      syncStatus: 'synced' as const,
    },
    {
      recordId: `${todayKey}_${maya.studentId}_dropoff`,
      dateKey: todayKey,
      scanType: 'dropoff' as const,
      studentId: maya.studentId,
      rollNumber: maya.rollNumber,
      studentName: maya.fullName,
      classSection: `${maya.className} - ${maya.section}`,
      photoUrl: maya.photoUrl,
      busId: maya.busId,
      busNumber: maya.busNumber,
      routeName: maya.routeName,
      parentName: maya.parentName,
      parentPhone: maya.parentPhone,
      parentEmail: maya.parentEmail,
      attendantEmail: maya.attendantEmail,
      scannedByUid: adminUid,
      scannedByName: adminName,
      scannedAtIso: dropoffIso,
      syncStatus: 'synced' as const,
    },
    {
      recordId: `${todayKey}_${liam.studentId}_boarding`,
      dateKey: todayKey,
      scanType: 'boarding' as const,
      studentId: liam.studentId,
      rollNumber: liam.rollNumber,
      studentName: liam.fullName,
      classSection: `${liam.className} - ${liam.section}`,
      photoUrl: liam.photoUrl,
      busId: liam.busId,
      busNumber: liam.busNumber,
      routeName: liam.routeName,
      parentName: liam.parentName,
      parentPhone: liam.parentPhone,
      parentEmail: liam.parentEmail,
      attendantEmail: liam.attendantEmail,
      scannedByUid: adminUid,
      scannedByName: adminName,
      scannedAtIso: morningIso,
      syncStatus: 'synced' as const,
    },
  ];

  for (const record of sampleAttendance) {
    try {
      await setDoc(doc(db, 'attendance', record.recordId), {
        ...record,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `attendance/${record.recordId}`);
    }
  }

  const mayaBoardTime = new Date(morningIso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const mayaExitTime = new Date(dropoffIso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  const sampleNotifications = [
    {
      notificationId: `notif_${todayKey}_${maya.studentId}_boarding`,
      studentId: maya.studentId,
      studentName: maya.fullName,
      busId: maya.busId,
      busNumber: maya.busNumber,
      scanType: 'boarding' as const,
      message: `Your child ${maya.fullName} has successfully boarded School Bus ${maya.busNumber} at ${mayaBoardTime}.`,
      parentName: maya.parentName,
      parentPhone: maya.parentPhone,
      parentEmail: maya.parentEmail,
      attendantEmail: maya.attendantEmail,
      dateKey: todayKey,
      eventTimeLabel: mayaBoardTime,
      read: true,
      deliveryChannel: 'fcm_push' as const,
    },
    {
      notificationId: `notif_${todayKey}_${maya.studentId}_dropoff`,
      studentId: maya.studentId,
      studentName: maya.fullName,
      busId: maya.busId,
      busNumber: maya.busNumber,
      scanType: 'dropoff' as const,
      message: `Your child ${maya.fullName} has safely exited School Bus ${maya.busNumber} at ${mayaExitTime}.`,
      parentName: maya.parentName,
      parentPhone: maya.parentPhone,
      parentEmail: maya.parentEmail,
      attendantEmail: maya.attendantEmail,
      dateKey: todayKey,
      eventTimeLabel: mayaExitTime,
      read: false,
      deliveryChannel: 'fcm_push' as const,
    },
  ];

  for (const notif of sampleNotifications) {
    try {
      await setDoc(doc(db, 'notifications', notif.notificationId), {
        ...notif,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `notifications/${notif.notificationId}`);
    }
  }
}
