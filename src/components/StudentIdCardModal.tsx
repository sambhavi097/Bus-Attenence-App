import { useEffect, useState } from 'react';
import { Bus, Check, Copy, Download, Printer, ShieldCheck, User, X } from 'lucide-react';
import type { Student } from '../types/transit';
import { renderQrDataUrl } from '../utils/qr';

interface StudentIdCardModalProps {
  student: Student | null;
  onClose: () => void;
  onQuickTestScan?: (qrToken: string) => void;
}

export function StudentIdCardModal({
  student,
  onClose,
  onQuickTestScan,
}: StudentIdCardModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    if (!student) {
      setQrDataUrl('');
      return undefined;
    }
    void renderQrDataUrl(student.qrToken, 260).then((url) => {
      if (active) setQrDataUrl(url);
    });
    return () => {
      active = false;
    };
  }, [student]);

  if (!student) return null;

  const handleCopyToken = async () => {
    try {
      await navigator.clipboard.writeText(student.qrToken);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `${student.rollNumber}_${student.fullName.replace(/\s+/g, '_')}_QR.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Student QR ID Card for ${student.fullName}`}
    >
      <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full overflow-hidden shadow-xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Student Transit QR ID Card</h3>
            <p className="text-xs text-slate-500">Printable & scannable bus pass credential</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
            aria-label="Close ID card modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 bg-slate-50">
          <div
            id="printable-id-card"
            className="bg-white border border-slate-200 rounded-xl overflow-hidden"
          >
            <div className="bg-slate-900 text-white px-5 py-3.5 flex items-center justify-between">
              <div>
                <p className="text-xs text-amber-400 font-medium tracking-wide">
                  {student.schoolName}
                </p>
                <p className="text-sm font-semibold">Official School Bus Pass</p>
              </div>
              <div className="text-right">
                <p className="text-[11px] text-slate-400">Bus Assigned</p>
                <p className="text-sm font-mono font-semibold text-amber-300 tabular-nums">
                  {student.busNumber}
                </p>
              </div>
            </div>

            <div className="p-5 space-y-4">
              <div className="flex items-center gap-4">
                {student.photoUrl ? (
                  <img
                    src={student.photoUrl}
                    alt={student.fullName}
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 rounded-xl object-cover border border-slate-200 shrink-0"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500 shrink-0">
                    <User className="w-7 h-7" />
                  </div>
                )}
                <div className="min-w-0">
                  <h4 className="text-lg font-bold text-slate-900 truncate">{student.fullName}</h4>
                  <p className="text-sm text-slate-600">
                    {student.className} · Section {student.section}
                  </p>
                  <p className="text-xs font-mono text-slate-500 tabular-nums mt-0.5">
                    ID: {student.rollNumber}
                  </p>
                </div>
              </div>

              <div className="border-t border-b border-slate-100 py-3 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-slate-500 block">Route & Stop</span>
                  <span className="font-medium text-slate-900 block truncate">
                    {student.routeName}
                  </span>
                  <span className="text-slate-600 block truncate">{student.pickupStop}</span>
                </div>
                <div>
                  <span className="text-slate-500 block">Parent Contact</span>
                  <span className="font-medium text-slate-900 block truncate">
                    {student.parentName}
                  </span>
                  <span className="font-mono text-slate-600 tabular-nums block truncate">
                    {student.parentPhone}
                  </span>
                </div>
              </div>

              <div className="flex flex-col items-center pt-1">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt={`QR code for ${student.fullName}`}
                    className="w-44 h-44 border border-slate-200 rounded-lg p-1.5 bg-white"
                  />
                ) : (
                  <div className="w-44 h-44 bg-slate-100 rounded-lg animate-pulse" />
                )}
                <div className="mt-2.5 flex items-center gap-1.5 text-[11px] font-mono text-slate-500">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span className="truncate max-w-[260px]">{student.qrToken}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="px-5 py-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-white">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadQr}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Save QR PNG
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Card
            </button>
            <button
              type="button"
              onClick={handleCopyToken}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy Code'}
            </button>
          </div>
          {onQuickTestScan && (
            <button
              type="button"
              onClick={() => {
                onQuickTestScan(student.qrToken);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Bus className="w-3.5 h-3.5 text-amber-400" />
              Test Scan Now
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
