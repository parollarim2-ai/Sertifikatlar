import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ClassGroup, Student, TeacherSession, TeacherMessage } from '../types';
import { detectCurrentDevice } from '../utils/deviceDetector';
import { TeacherIncomingNoticeModal } from './TeacherIncomingNoticeModal';
import { TelegramShareModal } from './TelegramShareModal';
import { GoogleSheetsExportModal } from './GoogleSheetsExportModal';
import { 
  formatClassCertificatesForClipboard, 
  downloadAllCertificatesAsZip,
  generateUnifiedCertificatesPdf,
} from '../utils/certificateGenerator';
import {
  getStudentTrackData,
} from '../utils/studentLoginHelper';
import {
  buildGoogleSheetsRows,
  copyRowsToClipboardForGoogleSheets,
  loadGoogleSheetsDefaults,
} from '../utils/googleSheetsExport';
import confetti from 'canvas-confetti';
import { 
  Users, 
  Award, 
  AlertCircle, 
  Copy, 
  Search, 
  ExternalLink, 
  CheckCircle2, 
  Check, 
  X, 
  School, 
  UserCheck, 
  ChevronRight, 
  RefreshCw, 
  Clock, 
  Sparkles, 
  FolderArchive, 
  FileStack, 
  Bell, 
  ArrowLeft, 
  Key, 
  Mail, 
  Layers,
  FileSpreadsheet,
  Eye,
  ShieldCheck
} from 'lucide-react';

function maskBirthDateForPortal(raw?: string): string {
  if (!raw) return '';
  const yearMatch = raw.match(/(19\d{2}|20\d{2})/);
  return yearMatch ? `••.••.${yearMatch[1]}` : '••.••.••••';
}

function maskPassportForPortal(raw?: string): string {
  if (!raw) return '';
  const clean = raw.trim().toUpperCase();
  if (clean.length <= 4) return '••••';
  const match = clean.match(/^([A-ZА-Я]{1,4}[-\s]?[A-ZА-Я]{0,3})\s*(\d+)$/);
  if (match) {
    const series = match[1].replace(/\s+/g, '');
    const digits = match[2];
    const tail = digits.length > 2 ? digits.slice(-2) : digits;
    return `${series} •••••${tail}`;
  }
  return `${clean.slice(0, 2)}••••${clean.slice(-2)}`;
}

function maskAccountForPortal(raw?: string): string {
  if (!raw) return '';
  const s = raw.trim();
  const atIdx = s.indexOf('@');
  if (atIdx > 1) {
    const local = s.slice(0, atIdx);
    const domain = s.slice(atIdx + 1);
    return `${local.slice(0, 2)}***@${domain}`;
  }
  if (s.length <= 4) return '****';
  return `${s.slice(0, 2)}***${s.slice(-2)}`;
}

interface TeacherPortalProps {
  classes: ClassGroup[];
  students: Student[];
  messages: TeacherMessage[];
  onRegisterSession: (session: Partial<TeacherSession> & { deviceId: string }) => void;
  onMarkMessageAsRead: (messageId: string, deviceName?: string) => void;
  onSaveUpdatedStudents?: (updatedStudents: Student[]) => Promise<void> | void;
  onSessionActivity?: (info: { action: string; teacherName?: string; className?: string; classId?: string }) => void;
  initialProjectTrack?: 'ai' | 'developer';
  initialClassId?: string;
  onConsumeInitialSelection?: () => void;
}

export const TeacherPortal: React.FC<TeacherPortalProps> = ({
  classes,
  students,
  messages,
  onRegisterSession,
  onMarkMessageAsRead,
  onSaveUpdatedStudents,
  onSessionActivity,
  initialProjectTrack,
  initialClassId,
  onConsumeInitialSelection,
}) => {
  // Read fresh device info on demand so async Client Hints enrichment is always reflected

  // Active Project Track: 'ai' (Bir million promter) vs 'developer' (Besh million sun'iy intellekt yetakchilari)
  const [activeProject, setActiveProject] = useState<'ai' | 'developer'>(() => {
    try {
      const saved = localStorage.getItem('teacher_portal_active_project');
      if (saved === 'ai' || saved === 'developer') return saved;
    } catch {}
    return 'ai';
  });

  // Track whether teacher explicitly completed project selection screen on entry
  const [hasChosenProject, setHasChosenProject] = useState<boolean>(() => {
    try {
      return localStorage.getItem('teacher_portal_has_chosen') === 'true';
    } catch {
      return false;
    }
  });

  // Currently selected class inside the active project
  const [selectedClassId, setSelectedClassId] = useState<string>('');

  // Sync deep-link selection passed from LandingPagePro
  useEffect(() => {
    if (!initialProjectTrack && !initialClassId) return;
    if (initialProjectTrack) {
      setActiveProject(initialProjectTrack);
      setHasChosenProject(true);
      try {
        localStorage.setItem('teacher_portal_active_project', initialProjectTrack);
        localStorage.setItem('teacher_portal_has_chosen', 'true');
      } catch {}
    }
    if (initialClassId) {
      setHasChosenProject(true);
      setSelectedClassId(initialClassId);
    }
    onConsumeInitialSelection?.();
  }, [initialProjectTrack, initialClassId, onConsumeInitialSelection]);

  // Class list search query (NO autoFocus so phone keyboard stays closed!)
  const [classSearchQuery, setClassSearchQuery] = useState('');

  // Inside selected class: search & filter
  const [studentSearchQuery, setStudentSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'certified' | 'pending' | 'error'>('all');

  // Toasts and notifications
  const [copySuccessToast, setCopySuccessToast] = useState('');

  // Download states
  const [isZipping, setIsZipping] = useState(false);
  const [zipProgress, setZipProgress] = useState(0);
  const downloadMenuRef = useRef<HTMLDivElement>(null);
  const [isDownloadMenuOpen, setIsDownloadMenuOpen] = useState(false);
  const [isGeneratingUnifiedPdf, setIsGeneratingUnifiedPdf] = useState(false);
  const [unifiedProgressText, setUnifiedProgressText] = useState('');
  const [unifiedProgressPercent, setUnifiedProgressPercent] = useState(0);

  // Modals
  const [isMessagesListOpen, setIsMessagesListOpen] = useState(false);
  const [viewingProblemStudent, setViewingProblemStudent] = useState<Student | null>(null);
  const [isSheetsExportOpen, setIsSheetsExportOpen] = useState(false);

  // Telegram Share Modal state after PDF download completes
  const [telegramShareModalData, setTelegramShareModalData] = useState<{
    isOpen: boolean;
    fileName: string;
    className: string;
    teacherName: string;
    studentCount: number;
    pdfBlob?: Blob | null;
  }>({
    isOpen: false,
    fileName: '',
    className: '',
    teacherName: '',
    studentCount: 0,
    pdfBlob: null,
  });

  // Click outside listener to close download menu
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (downloadMenuRef.current && !downloadMenuRef.current.contains(e.target as Node)) {
        setIsDownloadMenuOpen(false);
      }
    };
    if (isDownloadMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isDownloadMenuOpen]);

  // Handle selecting a project track
  const handleSelectProjectTrack = (proj: 'ai' | 'developer') => {
    setActiveProject(proj);
    setHasChosenProject(true);
    setSelectedClassId('');
    setClassSearchQuery('');
    try {
      localStorage.setItem('teacher_portal_active_project', proj);
      localStorage.setItem('teacher_portal_has_chosen', 'true');
    } catch {}
  };

  // Switch project track while keeping choice active
  const handleToggleProject = (proj: 'ai' | 'developer') => {
    setActiveProject(proj);
    setSelectedClassId('');
    setClassSearchQuery('');
    try {
      localStorage.setItem('teacher_portal_active_project', proj);
    } catch {}
  };

  // Re-open project selection screen
  const handleReopenProjectSelection = () => {
    setHasChosenProject(false);
    setSelectedClassId('');
    try {
      localStorage.removeItem('teacher_portal_has_chosen');
    } catch {}
  };

  // Filter classes according to active project:
  // 'ai': classes without projectType or projectType !== 'developer'
  // 'developer': classes with projectType === 'developer'
  const visibleClasses = useMemo(() => {
    return classes.filter(c => {
      if (activeProject === 'developer') {
        return c.projectType === 'developer';
      }
      return c.projectType !== 'developer';
    });
  }, [classes, activeProject]);

  // Filter classes by teacher name or class name in search
  const filteredClasses = useMemo(() => {
    const query = classSearchQuery.trim().toLowerCase();
    if (!query) return visibleClasses;
    return visibleClasses.filter(c => 
      c.teacherName.toLowerCase().includes(query) ||
      c.name.toLowerCase().includes(query) ||
      (c.schoolName ? c.schoolName.toLowerCase().includes(query) : false)
    );
  }, [visibleClasses, classSearchQuery]);

  // Currently selected class
  const currentClass = useMemo(() => {
    return classes.find(c => c.id === selectedClassId) || null;
  }, [classes, selectedClassId]);

  // Students for the currently selected class
  const rawClassStudents = useMemo(() => {
    if (!currentClass) return [];
    return students.filter(s => s.classId === currentClass.id);
  }, [students, currentClass]);

  // Harmonized students with track isolation
  const classStudents = useMemo(() => {
    return rawClassStudents.map(st => {
      const trackData = getStudentTrackData(st, activeProject);
      return {
        ...st,
        status: trackData.status,
        certificateLink: trackData.certificateLink,
        certifiedAt: trackData.certifiedAt,
        hasError: trackData.hasError,
        errorReason: trackData.errorReason,
      };
    });
  }, [rawClassStudents, activeProject]);

  // Precompute O(N) class stats map instead of O(C * N) filtering per card
  const classStatsMap = useMemo(() => {
    const map = new Map<string, { total: number; certified: number }>();
    for (let i = 0; i < students.length; i++) {
      const s = students[i];
      let entry = map.get(s.classId);
      if (!entry) {
        entry = { total: 0, certified: 0 };
        map.set(s.classId, entry);
      }
      entry.total += 1;
      if (getStudentTrackData(s, activeProject).status === 'certified') {
        entry.certified += 1;
      }
    }
    return map;
  }, [students, activeProject]);

  // Session registration & live activity reporting
  const onRegisterSessionRef = useRef(onRegisterSession);
  onRegisterSessionRef.current = onRegisterSession;
  const onSessionActivityRef = useRef(onSessionActivity);
  onSessionActivityRef.current = onSessionActivity;

  useEffect(() => {
    const freshDevice = detectCurrentDevice();
    const trackLabel = activeProject === 'developer' ? '5M AI Yetakchilari' : '1M Promter';
    if (currentClass) {
      onRegisterSessionRef.current({
        id: freshDevice.deviceId,
        deviceId: freshDevice.deviceId,
        hardwareId: freshDevice.hardwareId,
        teacherName: currentClass.teacherName,
        className: currentClass.name,
        classId: currentClass.id,
        deviceName: freshDevice.deviceName,
        browser: freshDevice.browser,
        os: freshDevice.os,
        screen: freshDevice.screen,
        cpuCores: freshDevice.cpuCores,
        gpuRenderer: freshDevice.gpuRenderer,
        currentAction: `${currentClass.name} sinfini ko'rmoqda (${trackLabel})`,
        currentRole: 'teacher',
        lastActiveAt: new Date().toISOString(),
      });
    } else if (hasChosenProject) {
      onSessionActivityRef.current?.({
        action: `Sinflar ro'yxatini ko'rmoqda (${trackLabel})`,
        teacherName: '',
        className: '',
        classId: '',
      });
    } else {
      onSessionActivityRef.current?.({
        action: 'Loyiha turini tanlamoqda',
        teacherName: '',
        className: '',
        classId: '',
      });
    }
  }, [currentClass?.id, hasChosenProject, activeProject]);


  // Statistics for selected class
  const totalStudents = classStudents.length;
  const certifiedStudents = classStudents.filter(s => s.status === 'certified');
  const certifiedCount = certifiedStudents.length;
  const errorStudents = classStudents.filter(s => s.hasError || s.status === 'error');
  const errorCount = errorStudents.length;
  const pendingCount = totalStudents - certifiedCount - errorCount;
  const completionRate = totalStudents > 0 ? Math.round((certifiedCount / totalStudents) * 100) : 0;

  // Financials: 5 000 UZS for 'ai' (Promter) vs 7 000 UZS for 'developer' (5M AI Yetakchilari)
  const pricePerStudent = activeProject === 'developer' ? 7000 : (currentClass?.pricePerStudent || 5000);
  const totalDue = certifiedCount * pricePerStudent;
  const paidAmount = currentClass?.paidAmount || 0;
  const remainingDebt = Math.max(0, totalDue - paidAmount);
  const isFullyPaid = totalDue > 0 && paidAmount >= totalDue;

  // Filter students within current class
  const filteredStudents = classStudents.filter(st => {
    const q = studentSearchQuery.trim().toLowerCase();
    const matchesSearch = !q || 
      st.fullName.toLowerCase().includes(q) ||
      (st.passportOrId ? st.passportOrId.toLowerCase().includes(q) : false) ||
      (st.assignedLogin ? st.assignedLogin.toLowerCase().includes(q) : false) ||
      (st.assignedEmail ? st.assignedEmail.toLowerCase().includes(q) : false);

    if (!matchesSearch) return false;

    if (statusFilter === 'certified') return st.status === 'certified';
    if (statusFilter === 'pending') return st.status !== 'certified' && !st.hasError && st.status !== 'error';
    if (statusFilter === 'error') return st.hasError || st.status === 'error';
    return true;
  });

  // Track unverified official certificate dates among certified students
  const unverifiedSheetsDateCount = useMemo(() => {
    return rawClassStudents.filter((st) => {
      const td = getStudentTrackData(st, activeProject);
      return td.status === 'certified' && Boolean(td.certificateLink) && !(td.certificateDateVerified && td.certificateDate);
    }).length;
  }, [rawClassStudents, activeProject]);

  // Copy all certificates to clipboard (Formatted for Telegram)
  const handleCopyAllCertificates = async () => {
    if (!currentClass) return;

    if (certifiedCount === 0) {
      setCopySuccessToast("Hozircha sertifikat olgan o'quvchilar mavjud emas");
      setTimeout(() => setCopySuccessToast(''), 3000);
      return;
    }

    const text = formatClassCertificatesForClipboard(classStudents, currentClass);
    try {
      await navigator.clipboard.writeText(text);
      confetti({ particleCount: 50, spread: 70, origin: { y: 0.6 } });
      setCopySuccessToast(`✅ ${currentClass.name} sinfi sertifikatlari nusxalandi! Telegramga joylashingiz mumkin.`);
      setTimeout(() => setCopySuccessToast(''), 4000);
    } catch {
      setCopySuccessToast("⚠️ Nusxalashda xatolik yuz berdi. Iltimos qaytadan urining.");
      setTimeout(() => setCopySuccessToast(''), 4000);
    }
  };

  // Copy 11-column Google Sheets table (Instant if all dates verified in DB, otherwise auto-scans first!)
  const handleCopyForGoogleSheets = async () => {
    if (!currentClass) return;

    if (certifiedCount === 0) {
      setCopySuccessToast("Hozircha sertifikat olgan o'quvchilar mavjud emas");
      setTimeout(() => setCopySuccessToast(''), 3000);
      return;
    }

    if (unverifiedSheetsDateCount === 0) {
      try {
        const defaults = loadGoogleSheetsDefaults();
        const rows = buildGoogleSheetsRows(rawClassStudents, activeProject, defaults);
        await copyRowsToClipboardForGoogleSheets(rows, false);
        confetti({ particleCount: 55, spread: 75, origin: { y: 0.6 } });
        setCopySuccessToast(
          `✅ ${rows.length} nafar o'quvchi Google Sheets uchun 11 ustunda nusxalandi! Jadvalda "Lavozimi" katagiga Ctrl+V qiling.`
        );
        setTimeout(() => setCopySuccessToast(''), 5000);
        return;
      } catch {
        setIsSheetsExportOpen(true);
        return;
      }
    }

    // Some certificate dates are not verified yet -> open modal to scan missing links & cache in DB
    setIsSheetsExportOpen(true);
  };

  // Bulk ZIP Download
  const handleDownloadZip = async () => {
    if (!currentClass || certifiedCount === 0) return;

    setIsZipping(true);
    setZipProgress(0);

    try {
      await downloadAllCertificatesAsZip(classStudents, currentClass, (pct) => {
        setZipProgress(Math.round(pct));
      });
      confetti({ particleCount: 40 });
    } catch (err) {
      console.error(err);
      setCopySuccessToast("⚠️ Fayllarni arxivlashda xatolik yuz berdi");
      setTimeout(() => setCopySuccessToast(''), 4000);
    } finally {
      setIsZipping(false);
      setZipProgress(0);
    }
  };

  // Generate Unified Combined PDF
  const handleGenerateUnifiedPdf = async () => {
    if (!currentClass || certifiedCount === 0) return;
    setIsDownloadMenuOpen(false);
    setIsGeneratingUnifiedPdf(true);
    setUnifiedProgressPercent(0);
    setUnifiedProgressText("Jarayon boshlanmoqda...");

    try {
      const result = await generateUnifiedCertificatesPdf(classStudents, currentClass, (statusText, current, total) => {
        setUnifiedProgressText(statusText);
        setUnifiedProgressPercent(Math.round((current / total) * 100));
      });
      confetti({ particleCount: 60, spread: 80, origin: { y: 0.6 } });
      setCopySuccessToast(`✅ ${currentClass.name} sinfi uchun yagona birlashtirilgan PDF tayyorlandi!`);
      setTimeout(() => setCopySuccessToast(''), 4000);

      if (result?.filename) {
        setTelegramShareModalData({
          isOpen: true,
          fileName: result.filename,
          className: currentClass.name,
          teacherName: currentClass.teacherName,
          studentCount: certifiedCount,
          pdfBlob: result.blob || null,
        });
      }
    } catch (err) {
      console.error("Unified PDF generation error:", err);
      setCopySuccessToast("⚠️ PDF yaratishda xatolik yuz berdi");
      setTimeout(() => setCopySuccessToast(''), 4000);
    } finally {
      setIsGeneratingUnifiedPdf(false);
      setUnifiedProgressPercent(0);
      setUnifiedProgressText('');
    }
  };

  // Messages for this class
  const classMessages = currentClass ? messages.filter(m => m.classId === currentClass.id) : [];
  const unreadMessage = classMessages.find(m => !m.isRead);

  // Counts for tracks
  const aiClassesCount = classes.filter(c => c.projectType !== 'developer').length;
  const devClassesCount = classes.filter(c => c.projectType === 'developer').length;

  // =========================================================================
  // VIEW 1: PROJECT TRACK SELECTION ON ENTRY (Asked immediately on entry!)
  // =========================================================================
  if (!hasChosenProject) {
    return (
      <div className="max-w-3xl mx-auto py-6 sm:py-10 px-3 sm:px-4 space-y-6 animate-fade-in">
        
        {/* Welcome Greeting Card */}
        <div className="apple-glass-elevated rounded-3xl p-6 sm:p-9 shadow-xl border border-white/80 dark:border-slate-700/70 text-center space-y-4 relative overflow-hidden bg-white/90 dark:bg-slate-900/80">
          <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-sky-500 text-white flex items-center justify-center mx-auto shadow-lg shadow-blue-500/25">
            <School className="w-8 h-8 text-white" />
          </div>

          <div className="space-y-2 max-w-xl mx-auto">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 dark:bg-sky-950/70 text-blue-700 dark:text-sky-300 border border-blue-200/80 dark:border-sky-700/60 text-xs font-semibold">
              <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400" />
              <span>Sinf Rahbarlari & O'qituvchilar Portali</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
              Assalomu alaykum, hurmatli ustoz!
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Qaysi loyiha bo'yicha sertifikatlar va o'quvchilar ro'yxatini ko'rmoqchisiz? Davom etish uchun quyidagi yo'nalishlardan birini tanlang:
            </p>
          </div>

          {/* Two Big Interactive Project Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 text-left">
            
            {/* Project 1: Bir Million Promter */}
            <button
              type="button"
              onClick={() => handleSelectProjectTrack('ai')}
              className="p-5 sm:p-6 rounded-2xl border-2 border-blue-200 dark:border-sky-500/40 bg-gradient-to-br from-blue-50/90 via-white to-sky-50/50 dark:from-slate-800/85 dark:via-slate-900/90 dark:to-sky-950/50 hover:border-blue-600 dark:hover:border-sky-400 hover:shadow-xl hover:shadow-blue-500/15 transition-all cursor-pointer group relative text-left active:scale-[0.98] flex flex-col justify-between"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="w-12 h-12 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-md shadow-blue-500/20 group-hover:scale-105 transition-transform">
                    <span className="text-xl">🚀</span>
                  </div>
                  <span className="text-xs font-extrabold px-2.5 py-1 rounded-full bg-blue-100 dark:bg-sky-950/90 text-blue-800 dark:text-sky-300 border border-blue-200 dark:border-sky-700/60">
                    5 000 so'm
                  </span>
                </div>

                <div>
                  <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white group-hover:text-blue-700 dark:group-hover:text-sky-400 transition-colors">
                    Bir Million Promter
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                    Xalqaro Coursera ta'lim platformasi hamda AI Leaders dasturi bo'yicha beriladigan sertifikatlar.
                  </p>
                </div>
              </div>

              <div className="pt-4 mt-4 border-t border-blue-200/60 dark:border-slate-700/70 flex items-center justify-between text-xs font-bold text-blue-700 dark:text-sky-400">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-blue-600 dark:bg-sky-400"></span>
                  <span>{aiClassesCount} ta sinf mavjud</span>
                </span>
                <div className="flex items-center gap-1 group-hover:translate-x-1 transition-transform">
                  <span>Kirish</span>
                  <ChevronRight className="w-4 h-4" />
                </div>
              </div>
            </button>

            {/* Project 2: Besh Million Sun'iy Intellekt Yetakchilari */}
            <button
              type="button"
              onClick={() => handleSelectProjectTrack('developer')}
              className="p-5 sm:p-6 rounded-2xl border-2 border-indigo-200 dark:border-violet-500/40 bg-gradient-to-br from-purple-50/90 via-white to-indigo-50/50 dark:from-slate-800/85 dark:via-slate-900/90 dark:to-violet-950/50 hover:border-indigo-600 dark:hover:border-violet-400 hover:shadow-xl hover:shadow-indigo-500/15 transition-all cursor-pointer group relative text-left active:scale-[0.98] flex flex-col justify-between"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="w-12 h-12 rounded-xl bg-gradient-to-tr from-purple-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-purple-500/20 group-hover:scale-105 transition-transform">
                    <span className="text-xl">💡</span>
                  </div>
                  <span className="text-xs font-extrabold px-2.5 py-1 rounded-full bg-purple-100 dark:bg-violet-950/90 text-purple-900 dark:text-violet-300 border border-purple-200 dark:border-violet-700/60">
                    7 000 so'm
                  </span>
                </div>

                <div>
                  <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white group-hover:text-indigo-700 dark:group-hover:text-violet-400 transition-colors">
                    Besh Million AI Yetakchilari
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                    omp.aistudy.uz tizimi orqali Telegram botda tasdiqlanadigan va login bilan beriladigan sertifikatlar.
                  </p>
                </div>
              </div>

              <div className="pt-4 mt-4 border-t border-indigo-200/60 dark:border-slate-700/70 flex items-center justify-between text-xs font-bold text-indigo-700 dark:text-violet-400">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-indigo-600 dark:bg-violet-400"></span>
                  <span>{devClassesCount} ta sinf mavjud</span>
                </span>
                <div className="flex items-center gap-1 group-hover:translate-x-1 transition-transform">
                  <span>Kirish</span>
                  <ChevronRight className="w-4 h-4" />
                </div>
              </div>
            </button>

          </div>

          {/* Reassuring note */}
          <div className="pt-2 text-center text-xs text-slate-500 dark:text-slate-400 ultra-canvas-text">
            <span>Istalgan vaqt yuqori paneldan loyihani bir teginishda almashtirishingiz mumkin.</span>
          </div>

        </div>

      </div>
    );
  }

  // =========================================================================
  // VIEW 2: CLASS SELECTION SCREEN (Clean list on the main page, NO phone-freezing modal!)
  // =========================================================================
  if (!selectedClassId || !currentClass) {
    const isDev = activeProject === 'developer';

    return (
      <div className="max-w-4xl mx-auto py-5 sm:py-8 px-3 sm:px-4 space-y-5 animate-fade-in">
        
        {/* Floating Success Toast */}
        {copySuccessToast && (
          <div className="fixed top-4 left-3 right-3 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 z-50 p-4 rounded-2xl bg-slate-900/95 backdrop-blur-xl text-white font-medium text-xs sm:text-sm shadow-2xl flex items-center justify-center gap-2.5 border border-slate-700 animate-fade-in">
            <Check className="w-4 h-4 text-emerald-400 flex-shrink-0" />
            <span>{copySuccessToast}</span>
          </div>
        )}

        {/* Top Navigation & Project Switcher */}
        <div className="apple-glass rounded-2xl p-4 sm:p-5 shadow-xs border border-slate-200/90 dark:border-slate-700/80 space-y-4 bg-white dark:bg-slate-900/85">
          
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  Faol Yo'nalish
                </span>
              </div>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
                {isDev ? "Besh Million Sun'iy Intellekt Yetakchilari" : "Bir Million Promter (Coursera)"}
              </h2>
            </div>

            {/* Change project button */}
            <button
              type="button"
              onClick={handleReopenProjectSelection}
              className="px-3.5 py-2 apple-btn-secondary text-slate-700 dark:text-slate-200 text-xs font-bold rounded-xl flex items-center gap-1.5 self-start sm:self-auto cursor-pointer hover:border-blue-400"
            >
              <RefreshCw className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400" />
              <span>Loyihani almashtirish</span>
            </button>
          </div>

          {/* Segmented Quick Switcher */}
          <div className="grid grid-cols-2 gap-2 p-1.5 bg-slate-100/90 dark:bg-slate-800/80 rounded-2xl border border-slate-200/80 dark:border-slate-700/80">
            <button
              type="button"
              onClick={() => handleToggleProject('ai')}
              className={`py-2.5 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
                activeProject === 'ai'
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-500/25 ring-1 ring-blue-500'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-white/60 dark:hover:bg-slate-700/60'
              }`}
            >
              <span>🚀 Bir Million Promter</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                activeProject === 'ai' ? 'bg-white/25 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
              }`}>
                {aiClassesCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleToggleProject('developer')}
              className={`py-2.5 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
                activeProject === 'developer'
                  ? 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white shadow-md shadow-purple-500/25 ring-1 ring-purple-500'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-white/60 dark:hover:bg-slate-700/60'
              }`}
            >
              <span>💡 5M AI Yetakchilari</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                activeProject === 'developer' ? 'bg-white/25 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
              }`}>
                {devClassesCount}
              </span>
            </button>
          </div>

          {/* Clean Search Input (NO autoFocus to prevent accidental keyboard opens!) */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-3" />
            <input
              type="text"
              placeholder="O'z sinfingizni topish: ustoz ismi yoki sinf (masalan: 9-B)..."
              value={classSearchQuery}
              onChange={e => setClassSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 bg-slate-50 dark:bg-slate-950/75 border border-slate-200 dark:border-slate-700 rounded-xl text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

        </div>

        {/* Classes Responsive Grid */}
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 px-1 font-medium ultra-canvas-text">
            <span>
              Topilgan sinflar: <strong className="text-slate-900 dark:text-white font-bold">{filteredClasses.length}</strong> ta
            </span>
            <span>Sinfingiz ustiga bosib kiring</span>
          </div>

          {filteredClasses.length === 0 ? (
            <div className="apple-glass rounded-2xl p-8 text-center space-y-3 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/85">
              <div className="w-14 h-14 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-300 flex items-center justify-center mx-auto">
                <School className="w-7 h-7" />
              </div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {classSearchQuery
                  ? `"${classSearchQuery}" bo'yicha sinf topilmadi`
                  : `"${isDev ? "Besh Million Sun'iy Intellekt Yetakchilari" : "Bir Million Promter"}" yo'nalishida hali sinflar yo'q`}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                {classSearchQuery
                  ? "Iltimos, ustoz ismi yoki sinf nomini tekshirib qaytadan urinib ko'ring."
                  : "Ma'muriyat sinf yuklaganda yoki ushbu yo'nalishga import qilganda sinflar shu yerda aks etadi."}
              </p>
              {!classSearchQuery && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => handleToggleProject(isDev ? 'ai' : 'developer')}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl transition-all cursor-pointer shadow-xs"
                  >
                    <span>{isDev ? "Bir Million Promter sinflarini ko'rish" : "5M AI Yetakchilari sinflarini ko'rish"}</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {filteredClasses.map(c => {
                const stats = classStatsMap.get(c.id) || { total: 0, certified: 0 };
                const total = stats.total;
                const cCertified = stats.certified;
                const pct = total > 0 ? Math.round((cCertified / total) * 100) : 0;
                const price = activeProject === 'developer' ? 7000 : (c.pricePerStudent || 5000);
                const debt = Math.max(0, (cCertified * price) - (c.paidAmount || 0));

                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSelectedClassId(c.id);
                      setStudentSearchQuery('');
                      setStatusFilter('all');
                    }}
                    className="apple-glass-card p-4 rounded-2xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900/85 hover:border-blue-500 dark:hover:border-sky-400 hover:shadow-lg hover:shadow-blue-500/10 transition-all cursor-pointer text-left group flex flex-col justify-between space-y-3 active:scale-[0.98] min-h-[110px]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white font-black text-sm flex items-center justify-center flex-shrink-0 shadow-sm group-hover:scale-105 transition-transform">
                          {c.name}
                        </div>
                        <div className="min-w-0">
                          {c.isExternalSchool && (
                            <span className="text-[10px] font-bold text-rose-600 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-700/60 px-1.5 py-0.2 rounded inline-block mb-0.5">
                              {c.schoolName || 'Boshqa maktab'}
                            </span>
                          )}
                          <h3 className="font-bold text-slate-900 dark:text-white text-sm group-hover:text-blue-700 dark:group-hover:text-sky-400 truncate">
                            {c.teacherName}
                          </h3>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 block truncate">
                            {c.name} sinf rahbari
                          </span>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 dark:text-slate-500 group-hover:text-blue-600 dark:group-hover:text-sky-400 group-hover:translate-x-0.5 transition-all flex-shrink-0 mt-1" />
                    </div>

                    {/* Progress & Counts */}
                    <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-500 dark:text-slate-400 font-medium">
                          {total} o'quvchi
                        </span>
                        <span className="font-bold text-slate-900 dark:text-slate-100">
                          {cCertified} ta tayyor <span className="text-blue-600 dark:text-sky-400 font-normal">({pct}%)</span>
                        </span>
                      </div>

                      <div className="w-full bg-slate-100 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden">
                        <div 
                          className="bg-gradient-to-r from-blue-600 to-emerald-500 h-full rounded-full transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        ></div>
                      </div>

                      <div className="flex items-center justify-between pt-1">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                          debt > 0 
                            ? 'bg-amber-50 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-700/60' 
                            : 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-700/60'
                        }`}>
                          {debt > 0 ? `${debt.toLocaleString('uz-UZ')} so'm qarz` : "To'langan ✅"}
                        </span>
                        <span className="text-[11px] font-bold text-blue-600 dark:text-sky-400 group-hover:underline">
                          Ochish →
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

      </div>
    );
  }

  // =========================================================================
  // VIEW 3: CLASS DASHBOARD (Inside Selected Class)
  // =========================================================================
  return (
    <div className="max-w-4xl mx-auto space-y-4 pb-16 animate-fade-in px-3 sm:px-4">
      
      {/* Toast Alert */}
      {copySuccessToast && (
        <div className="fixed top-4 left-3 right-3 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 z-50 p-4 rounded-2xl bg-slate-900/95 backdrop-blur-xl text-white font-medium text-xs sm:text-sm shadow-2xl flex items-center justify-center gap-2.5 border border-slate-700 animate-fade-in">
          <Check className="w-4 h-4 text-emerald-400 flex-shrink-0" />
          <span>{copySuccessToast}</span>
        </div>
      )}

      {/* Top Class Banner in Frosted Glass */}
      <div className="apple-glass-elevated rounded-2xl p-5 sm:p-6 shadow-md space-y-5 bg-white dark:bg-slate-900/90">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/60 dark:border-slate-700/70 pb-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-13 h-13 rounded-2xl apple-btn-blue font-black text-xl flex items-center justify-center flex-shrink-0 shadow-md shadow-blue-500/25">
              {currentClass.name}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap mb-0.5">
                <span className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-md border ${
                  activeProject === 'developer'
                    ? 'bg-purple-100 dark:bg-violet-950/80 text-purple-900 dark:text-violet-300 border-purple-300 dark:border-violet-700/60'
                    : 'bg-blue-100 dark:bg-sky-950/80 text-blue-900 dark:text-sky-300 border-blue-300 dark:border-sky-700/60'
                }`}>
                  {activeProject === 'developer' ? '💡 5M AI Yetakchilari' : '🚀 Bir Million Promter'}
                </span>
                <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/70 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-700/60 inline-flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3" />
                  <span>Maxfiy ma’lumotlar himoyalangan</span>
                </span>
                {currentClass.isExternalSchool && (
                  <span className="text-[10px] font-black text-rose-600 dark:text-rose-300 uppercase bg-rose-50 dark:bg-rose-950/70 px-2 py-0.5 rounded border border-rose-200 dark:border-rose-700/60">
                    {currentClass.schoolName || 'Boshqa maktab'}
                  </span>
                )}
              </div>
              <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white truncate">
                {currentClass.teacherName}
              </h1>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {currentClass.name} sinfi • {pricePerStudent.toLocaleString('uz-UZ')} so'm / o'quvchi
              </span>
            </div>
          </div>

          {/* Action buttons in header */}
          <div className="flex items-center gap-2 flex-wrap">
            {/* Back to all classes */}
            <button
              type="button"
              onClick={() => {
                setSelectedClassId('');
                setClassSearchQuery('');
              }}
              className="px-3.5 py-2 apple-btn-secondary rounded-xl text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 shadow-2xs"
              title="Barcha sinflar ro'yxatiga qaytish"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Sinflar</span>
            </button>

            {/* Change project track */}
            <button
              type="button"
              onClick={handleReopenProjectSelection}
              className="px-3 py-2 apple-btn-secondary hover:border-blue-400 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 shadow-2xs"
              title="Loyihani almashtirish"
            >
              <RefreshCw className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400" />
              <span>Loyiha</span>
            </button>

            {/* Messages */}
            <button
              type="button"
              onClick={() => setIsMessagesListOpen(true)}
              className="px-3 py-2 apple-btn-secondary rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 relative"
              title="Ma'muriyatdan xabarlar"
            >
              <Bell className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>Xabarlar</span>
              {classMessages.length > 0 && (
                <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded-full ${
                  unreadMessage ? 'bg-amber-500 text-white animate-pulse' : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                }`}>
                  {classMessages.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* 3 Metric Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="apple-glass-card rounded-xl p-4 bg-slate-50/60 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/70">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-1.5">
              <span className="text-xs font-semibold">Jami O'quvchilar</span>
              <Users className="w-4 h-4 text-slate-600 dark:text-slate-300" />
            </div>
            <div className="text-2xl font-black text-slate-900 dark:text-white">
              {totalStudents} <span className="text-xs text-slate-500 dark:text-slate-400 font-normal">nafar</span>
            </div>
            <div className="w-full bg-slate-200 dark:bg-slate-700 h-1.5 rounded-full mt-2.5 overflow-hidden">
              <div className="bg-slate-700 dark:bg-sky-500 h-full rounded-full" style={{ width: '100%' }}></div>
            </div>
          </div>

          <div className="apple-glass-card rounded-xl p-4 bg-emerald-50/40 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-700/50">
            <div className="flex items-center justify-between text-emerald-800 dark:text-emerald-300 mb-1.5">
              <span className="text-xs font-semibold">Tayyor Sertifikatlar</span>
              <Award className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="text-2xl font-black text-emerald-950 dark:text-emerald-100">
              {certifiedCount} <span className="text-xs text-emerald-700 dark:text-emerald-300 font-normal">({completionRate}%)</span>
            </div>
            <div className="w-full bg-emerald-200 dark:bg-emerald-900/70 h-1.5 rounded-full mt-2.5 overflow-hidden">
              <div 
                className="bg-emerald-600 dark:bg-emerald-400 h-full rounded-full transition-all duration-300"
                style={{ width: `${completionRate}%` }}
              ></div>
            </div>
          </div>

          <div className="apple-glass-card rounded-xl p-4 bg-blue-50/40 dark:bg-sky-950/35 border border-blue-200 dark:border-sky-700/50">
            <div className="flex items-center justify-between text-blue-900 dark:text-sky-300 mb-1.5">
              <span className="text-xs font-semibold">To'lov Holati</span>
              <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded ${
                isFullyPaid ? 'bg-emerald-100 dark:bg-emerald-900/70 text-emerald-800 dark:text-emerald-300' : 'bg-amber-100 dark:bg-amber-900/70 text-amber-900 dark:text-amber-300'
              }`}>
                {isFullyPaid ? 'To\'langan' : remainingDebt > 0 ? 'Qarz bor' : 'Kutilmoqda'}
              </span>
            </div>
            <div className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
              {totalDue.toLocaleString('uz-UZ')} <span className="text-xs text-slate-500 dark:text-slate-400 font-normal">so'm</span>
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-2 flex justify-between">
              <span>To'langan: {paidAmount.toLocaleString('uz-UZ')} so'm</span>
              {remainingDebt > 0 && <span className="text-amber-700 dark:text-amber-400 font-bold">Qarz: {remainingDebt.toLocaleString('uz-UZ')} so'm</span>}
            </div>
          </div>
        </div>

        {/* Action Buttons: Copy for Telegram, Copy for Google Sheets & Download PDF/ZIP */}
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2.5 pt-3 border-t border-slate-200/60 dark:border-slate-700/70">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={handleCopyAllCertificates}
              className="py-2.5 px-4 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-md shadow-blue-500/20 active:scale-95 transition-all cursor-pointer"
            >
              <Copy className="w-4 h-4" />
              <span>📲 Telegram uchun ({certifiedCount} ta)</span>
            </button>

            <div className="flex items-stretch gap-1.5">
              <button
                type="button"
                onClick={handleCopyForGoogleSheets}
                className="flex-1 sm:flex-initial py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-green-600 hover:from-emerald-700 hover:to-green-700 text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-md shadow-emerald-500/20 active:scale-95 transition-all cursor-pointer"
                title={
                  unverifiedSheetsDateCount === 0
                    ? "Barcha sanalar tayyor — darhol Google Sheets uchun nusxalaydi"
                    : `${unverifiedSheetsDateCount} ta sertifikat sanasini aniqlab Google Sheets uchun tayyorlaydi`
                }
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>📊 Google Sheets uchun nusxalash ({certifiedCount} ta)</span>
                {certifiedCount > 0 && unverifiedSheetsDateCount === 0 && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/20 font-extrabold">
                    ⚡ Tayyor
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setIsSheetsExportOpen(true)}
                disabled={certifiedCount === 0}
                className="px-3 py-2.5 rounded-xl border border-emerald-300 dark:border-emerald-700/60 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 disabled:opacity-40 text-emerald-800 dark:text-emerald-300 text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer"
                title="Google Sheets ustunlarini ko'rish va sozlash"
              >
                <Eye className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Download Menu */}
          <div className="relative" ref={downloadMenuRef}>
            <button
              type="button"
              onClick={() => setIsDownloadMenuOpen(prev => !prev)}
              disabled={certifiedCount === 0}
              className={`w-full lg:w-auto py-2.5 px-4 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all cursor-pointer shadow-md ${
                certifiedCount === 0
                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-700 cursor-not-allowed'
                  : 'bg-gradient-to-r from-teal-600 to-cyan-600 hover:from-teal-700 hover:to-cyan-700 text-white shadow-teal-500/20 active:scale-95'
              }`}
            >
              <FileStack className="w-4 h-4" />
              <span>PDF / ZIP ({certifiedCount} ta)</span>
            </button>

            {isDownloadMenuOpen && (
              <div className="absolute right-0 bottom-full sm:bottom-auto sm:top-full mt-2 w-72 sm:w-80 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl p-3 space-y-2 z-50 animate-fade-in">
                <button
                  type="button"
                  onClick={handleGenerateUnifiedPdf}
                  className="w-full p-3 rounded-xl border border-indigo-200 dark:border-indigo-700/60 bg-indigo-50/70 dark:bg-indigo-950/60 hover:bg-indigo-100/70 dark:hover:bg-indigo-900/60 text-left flex items-start gap-3 transition-all cursor-pointer group"
                >
                  <FileStack className="w-5 h-5 text-indigo-700 dark:text-indigo-400 flex-shrink-0 mt-0.5" />
                  <div>
                    <span className="text-xs sm:text-sm font-bold text-indigo-950 dark:text-indigo-200 block">
                      Yagona Birlashtirilgan PDF
                    </span>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                      Familiya bo'yicha tartiblangan (A-Z) bitta yagona PDF fayl
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsDownloadMenuOpen(false);
                    handleDownloadZip();
                  }}
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-blue-400 dark:hover:border-sky-500 hover:bg-blue-50/60 dark:hover:bg-sky-950/50 text-left flex items-start gap-3 transition-all cursor-pointer group"
                >
                  <FolderArchive className="w-5 h-5 text-blue-700 dark:text-sky-400 flex-shrink-0 mt-0.5" />
                  <div>
                    <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white block">
                      ZIP arxiv (Alohida fayllar)
                    </span>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Barcha o'quvchilar sertifikati alohida PDF sifatida bitta ZIP arxivda
                    </p>
                  </div>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Live Progress Card for PDF */}
        {isGeneratingUnifiedPdf && (
          <div className="p-3.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-700/60 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-indigo-950 dark:text-indigo-200 flex items-center gap-1.5">
                <RefreshCw className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 animate-spin" />
                <span>{unifiedProgressText}</span>
              </span>
              <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">{unifiedProgressPercent}%</span>
            </div>
            <div className="w-full bg-indigo-200 dark:bg-indigo-900 h-1.5 rounded-full overflow-hidden">
              <div className="bg-indigo-600 dark:bg-indigo-400 h-full rounded-full transition-all" style={{ width: `${unifiedProgressPercent}%` }}></div>
            </div>
          </div>
        )}

        {/* Live Progress Card for ZIP */}
        {isZipping && (
          <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-sky-950/60 border border-blue-200 dark:border-sky-700/60 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-blue-950 dark:text-sky-200 flex items-center gap-1.5">
                <RefreshCw className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400 animate-spin" />
                <span>ZIP arxiv tayyorlanmoqda...</span>
              </span>
              <span className="font-mono font-bold text-blue-700 dark:text-sky-300">{zipProgress}%</span>
            </div>
            <div className="w-full bg-blue-200 dark:bg-sky-900 h-1.5 rounded-full overflow-hidden">
              <div className="bg-blue-600 dark:bg-sky-400 h-full rounded-full transition-all" style={{ width: `${zipProgress}%` }}></div>
            </div>
          </div>
        )}

      </div>

      {/* Filter and Search Bar for Students */}
      <div className="apple-glass rounded-xl p-3 shadow-xs space-y-3 bg-white dark:bg-slate-900/85 border border-slate-200 dark:border-slate-700/80">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-blue-600 dark:text-sky-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="O'quvchi F.I.SH bo'yicha qidirish..."
              value={studentSearchQuery}
              onChange={e => setStudentSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 bg-slate-50 dark:bg-slate-950/75 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 text-xs sm:text-sm focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-blue-500"
            />
          </div>

          {/* Filter Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <button
              onClick={() => setStatusFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex-shrink-0 transition-all cursor-pointer ${
                statusFilter === 'all' ? 'bg-blue-600 text-white shadow-xs' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              Barchasi ({totalStudents})
            </button>

            <button
              onClick={() => setStatusFilter('certified')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex-shrink-0 transition-all cursor-pointer ${
                statusFilter === 'certified' ? 'bg-emerald-600 text-white shadow-xs' : 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/70'
              }`}
            >
              Tayyor ({certifiedCount})
            </button>

            <button
              onClick={() => setStatusFilter('pending')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex-shrink-0 transition-all cursor-pointer ${
                statusFilter === 'pending' ? 'bg-amber-600 text-white shadow-xs' : 'bg-amber-50 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/70'
              }`}
            >
              Kutilmoqda ({pendingCount})
            </button>

            {errorCount > 0 && (
              <button
                onClick={() => setStatusFilter('error')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex-shrink-0 transition-all cursor-pointer ${
                  statusFilter === 'error' ? 'bg-rose-600 text-white shadow-xs' : 'bg-rose-50 dark:bg-rose-950/70 text-rose-800 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/70'
                }`}
              >
                Xatolik ({errorCount})
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Students List Cards */}
      <div className="space-y-2.5">
        {filteredStudents.length === 0 ? (
          <div className="p-8 text-center text-slate-500 dark:text-slate-400 text-xs apple-glass rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/85">
            Qidiruv bo'yicha o'quvchilar topilmadi.
          </div>
        ) : (
          filteredStudents.map((st, idx) => {
            const isCertified = st.status === 'certified';
            const isError = st.hasError || st.status === 'error';
            const maskedDate = maskBirthDateForPortal(st.birthDate);
            const maskedPass = maskPassportForPortal(st.passportOrId);
            const maskedAccount = activeProject === 'developer'
              ? maskAccountForPortal(st.assignedLogin)
              : maskAccountForPortal(st.assignedEmail);

            return (
              <div
                key={st.id}
                className="apple-glass-card hover:border-blue-400/60 dark:hover:border-sky-400/60 rounded-xl p-3.5 sm:p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-all bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700/80"
              >
                {/* Student Info (Read-only & PII masked — NO editing or modal access on Teacher Portal) */}
                <div className="flex items-start gap-3 min-w-0 flex-1 select-none">
                  <span className="w-6 h-6 rounded-md bg-blue-50 dark:bg-sky-950/80 border border-blue-200/80 dark:border-sky-700/60 text-blue-700 dark:text-sky-300 font-mono text-xs font-bold flex items-center justify-center flex-shrink-0 mt-0.5">
                    {idx + 1}
                  </span>
                  
                  <div className="min-w-0 space-y-1">
                    <h2 
                      onClick={(e) => {
                        e.stopPropagation();
                        navigator.clipboard.writeText(st.fullName);
                        setCopySuccessToast(`📋 Nusxalandi: "${st.fullName}"`);
                        setTimeout(() => setCopySuccessToast(''), 1500);
                      }}
                      className="font-bold text-slate-900 dark:text-white text-sm sm:text-base leading-snug truncate hover:text-blue-600 dark:hover:text-sky-400 transition-colors cursor-pointer"
                      title="1 marta bosing — ism nusxalanadi"
                    >
                      {st.fullName}
                    </h2>

                    {/* Masked Identity & Track Status Chips (Credentials remain hidden & encrypted) */}
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      {maskedDate && (
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800/90 text-slate-600 dark:text-slate-300 font-mono text-[11px] border border-slate-200/80 dark:border-slate-700/70">
                          📅 {maskedDate}
                        </span>
                      )}

                      {maskedPass && (
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800/90 text-slate-600 dark:text-slate-300 font-mono text-[11px] border border-slate-200/80 dark:border-slate-700/70">
                          🪪 {maskedPass}
                        </span>
                      )}

                      {maskedAccount && (
                        <span className={`px-2 py-0.5 rounded-md font-mono text-[11px] border flex items-center gap-1 ${
                          activeProject === 'developer'
                            ? 'bg-purple-50 dark:bg-violet-950/70 text-purple-800 dark:text-violet-300 border-purple-200 dark:border-violet-700/60'
                            : 'bg-blue-50 dark:bg-sky-950/70 text-blue-800 dark:text-sky-300 border-blue-200 dark:border-sky-700/60'
                        }`}>
                          {activeProject === 'developer' ? (
                            <Key className="w-3 h-3 text-purple-600 dark:text-violet-400" />
                          ) : (
                            <Mail className="w-3 h-3 text-blue-600 dark:text-sky-400" />
                          )}
                          <span>{maskedAccount}</span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Status Badges & Action Buttons */}
                <div className="flex items-center gap-2 self-end sm:self-center flex-shrink-0">
                  {isCertified ? (
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-700/60 flex items-center gap-1.5 shadow-xs">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>Sertifikat tayyor</span>
                      </span>

                      {st.certificateLink && (
                        <a
                          href={st.certificateLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-1.5 text-blue-600 dark:text-sky-400 hover:text-blue-800 dark:hover:text-sky-300 hover:bg-blue-50 dark:hover:bg-sky-950/70 rounded-lg transition-colors border border-blue-200/80 dark:border-sky-700/60 cursor-pointer"
                          title="Sertifikatni ochish"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </a>
                      )}
                    </div>
                  ) : isError ? (
                    <button
                      type="button"
                      onClick={() => setViewingProblemStudent(st)}
                      className="px-2.5 py-1 rounded-full text-xs font-bold bg-rose-50 dark:bg-rose-950/80 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-700/60 flex items-center gap-1.5 cursor-pointer hover:bg-rose-100 dark:hover:bg-rose-900/80 transition-colors"
                    >
                      <AlertCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                      <span>Muammo (Ko'rish)</span>
                    </button>
                  ) : (
                    <span className="px-2.5 py-1 rounded-full text-xs font-medium text-slate-500 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-slate-400 dark:text-slate-400" />
                      <span>Kutilmoqda</span>
                    </span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Teacher Incoming Notice Modal: pops up automatically if unread message exists */}
      {unreadMessage && (
        <TeacherIncomingNoticeModal
          message={unreadMessage}
          isOpen={true}
          onMarkAsRead={(msgId) => onMarkMessageAsRead(msgId, detectCurrentDevice().deviceName)}
        />
      )}

      {/* Teacher Messages History List Modal */}
      {isMessagesListOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/65 dark:bg-black/75 backdrop-blur-xs animate-fade-in">
          <div className="relative w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl p-5 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200/70 dark:border-slate-800 flex-shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 flex items-center justify-center">
                  <Bell className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 dark:text-white text-sm">Ma'muriyatdan Xabarlar</h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">{currentClass.name} sinfi uchun yuborilgan barcha xabarlar</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsMessagesListOpen(false)}
                className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 overflow-y-auto flex-1 pr-1">
              {classMessages.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400 dark:text-slate-500">
                  Hozircha ma'muriyatdan xabar yo'q.
                </div>
              ) : (
                classMessages.map(msg => (
                  <div key={msg.id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900 dark:text-white text-xs">{msg.title}</span>
                      <span className="text-[10px] text-slate-400 dark:text-slate-500">
                        {new Date(msg.createdAt).toLocaleDateString('uz-UZ')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap">{msg.content}</p>
                    {msg.imageUrl && (
                      <img 
                        src={msg.imageUrl} 
                        alt="Rasm" 
                        className="max-h-40 rounded-lg border border-slate-200 dark:border-slate-700 object-contain"
                      />
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={() => setIsMessagesListOpen(false)}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-xl transition-colors cursor-pointer"
              >
                Yopish
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Problem View Modal for Teacher */}
      {viewingProblemStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/65 dark:bg-black/75 backdrop-blur-xs animate-fade-in">
          <div className="relative w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200/70 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400" />
                <h3 className="font-bold text-slate-900 dark:text-white text-sm">O'quvchi ma'lumotlaridagi muammo</h3>
              </div>
              <button
                type="button"
                onClick={() => setViewingProblemStudent(null)}
                className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <span className="text-xs text-slate-500 dark:text-slate-400 block">O'quvchi F.I.SH:</span>
                <span className="text-sm font-bold text-slate-900 dark:text-white">{viewingProblemStudent.fullName}</span>
              </div>

              <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-700/60 text-rose-950 dark:text-rose-200 text-xs leading-relaxed">
                <b>Mas'ul admin izohi:</b> {viewingProblemStudent.errorReason || "O'quvchi kiritgan ma'lumotlarda nomuvofiqlik aniqlandi."}
              </div>

              {viewingProblemStudent.errorImage && (
                <div className="space-y-1">
                  <span className="text-xs text-slate-500 dark:text-slate-400 block font-medium">Asos skrinshoti:</span>
                  <img
                    src={viewingProblemStudent.errorImage}
                    alt="Xatolik skrinshoti"
                    className="w-full max-h-60 object-contain rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setViewingProblemStudent(null)}
              className="w-full py-2.5 apple-btn-secondary text-slate-800 dark:text-slate-200 text-xs font-bold rounded-xl transition-all cursor-pointer"
            >
              Tushunarli, oynani yopish
            </button>
          </div>
        </div>
      )}

      {/* Telegram Share Confirmation Modal after PDF download */}
      <TelegramShareModal
        isOpen={telegramShareModalData.isOpen}
        onClose={() => setTelegramShareModalData(prev => ({ ...prev, isOpen: false }))}
        fileName={telegramShareModalData.fileName}
        className={telegramShareModalData.className}
        teacherName={telegramShareModalData.teacherName}
        studentCount={telegramShareModalData.studentCount}
        pdfBlob={telegramShareModalData.pdfBlob}
      />

      {/* Google Sheets 11-Column Export & Auto Date Scanner Modal */}
      {currentClass && (
        <GoogleSheetsExportModal
          isOpen={isSheetsExportOpen}
          classGroup={currentClass}
          students={rawClassStudents}
          activeTrack={activeProject}
          onClose={() => setIsSheetsExportOpen(false)}
          onSaveUpdatedStudents={onSaveUpdatedStudents}
          onToast={(msg) => {
            setCopySuccessToast(msg);
            setTimeout(() => setCopySuccessToast(''), 5000);
          }}
        />
      )}

    </div>
  );
};
