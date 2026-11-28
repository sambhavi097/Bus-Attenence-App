# Security Specification — SafeRide School Bus Attendance

## 1. Data Invariants
1. **Default Deny**: All paths not explicitly matched are denied for read and write.
2. **Verified Email Identity**: All writes and PII reads require `request.auth != null && request.auth.token.email_verified == true`.
3. **No Self-Assigned Privileges**: A user registering in `/users/{userId}` can only create `role: "parent"`; `admin` and `attendant` roles can only be assigned by an admin.
4. **Parent Data Isolation (PII)**: Parents can read/list `students`, `attendance`, and `notifications` ONLY where `resource.data.parentEmail == request.auth.token.email`, and can only update the `read` boolean on their own notifications.
5. **Bus Attendant Scoping**: Attendants can list/read `buses`, `students`, `attendance`, `notifications`, and `scanLogs` ONLY for buses where `attendantEmail == request.auth.token.email`, and can only create `attendance`, `notifications`, and `scanLogs` for their assigned bus.
6. **Duplicate Scan Prevention & Record Separation**: Attendance documents use deterministic IDs (`${dateKey}_${studentId}_boarding` and `${dateKey}_${studentId}_dropoff`). `allow create` guarantees an immutable write-once record per scan type per day, while `update`/`delete` are restricted to Admins.
7. **Temporal & Referential Integrity**: All `createdAt` / `updatedAt` timestamps must equal `request.time`. Attendance and notification writes verify parent `student` and `bus` documents exist.
8. **Strict Key & Size Enforcement**: Every entity uses strict `hasAll` + `hasOnly` key checks, string `.size()` limits, and `isValidId()` regex checks (`^[a-zA-Z0-9_\-]+$`).

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Admin Escalation**: Unprivileged user creates `/users/{uid}` with `role: "admin"` -> **PERMISSION_DENIED**.
2. **Role Mutation on Update**: Parent updates `/users/{uid}` changing `role` from `"parent"` to `"attendant"` -> **PERMISSION_DENIED**.
3. **Unverified Email Spoofing**: User with `email_verified: false` and admin email attempts to read `/students` -> **PERMISSION_DENIED**.
4. **Cross-Parent PII Scraping**: Parent A tries `get(/students/stu_b)` or `list(/students)` without matching `parentEmail` -> **PERMISSION_DENIED**.
5. **Shadow Ghost Field Injection**: Admin or attendant sends `{ ...validStudent, isVerified: true }` -> **PERMISSION_DENIED** (`hasOnly` rejects extra keys).
6. **1MB String / Resource Poisoning**: Attendant submits a 2,000-char `studentName` or oversized `recordId` -> **PERMISSION_DENIED**.
7. **Orphan Attendance Write**: Attendant creates `/attendance/2026-11-27_fake_boarding` pointing to nonexistent `studentId` -> **PERMISSION_DENIED** (`exists()` fails).
8. **Cross-Bus Attendant Spoofing**: Attendant B attempts to write an attendance scan for Bus A -> **PERMISSION_DENIED**.
9. **Client Timestamp Tampering**: Attendant submits `createdAt` backdated to yesterday -> **PERMISSION_DENIED** (`createdAt == request.time`).
10. **Parent Notification Content Tampering**: Parent updates `/notifications/{id}` trying to alter `message` or `studentName` instead of only `read` -> **PERMISSION_DENIED**.
11. **Attendant Deleting Attendance History**: Attendant attempts `delete(/attendance/{id})` -> **PERMISSION_DENIED**.
12. **Path ID Poisoning**: Attacker writes document with ID containing `../` or invalid characters -> **PERMISSION_DENIED** (`isValidId()` fails).
