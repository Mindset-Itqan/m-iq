import { useEffect, useMemo, useState } from 'react';
import { CheckSquare, Edit3, ListChecks, Square, Download } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { useAuth } from '../context/AuthContext';
import {
  ITQAN_FIVE_PHASES,
  type ChecklistItem,
  type StudentProgress,
} from '../types/miq';

interface ChecklistViewProps {
  items: ChecklistItem[];
  progress: StudentProgress | null;
  onToggleItem: (itemId: string) => Promise<void>;
  onOpenAdminChecklist: (subTab?: 'checklist') => void;
}

export function ChecklistView({
  items,
  progress,
  onToggleItem,
  onOpenAdminChecklist,
}: ChecklistViewProps) {
  const { isAdmin, profile } = useAuth();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selectedPhaseFilter, setSelectedPhaseFilter] = useState<string>('all');
  const [studentName, setStudentName] = useState(profile?.displayName ?? '');
  const [studentClass, setStudentClass] = useState(profile?.className ?? '');

  useEffect(() => {
    setStudentName(profile?.displayName ?? '');
    setStudentClass(profile?.className ?? '');
  }, [profile?.displayName, profile?.className]);

  const visibleItems = useMemo(
    () => (isAdmin ? items : items.filter((i) => i.status === 'published')),
    [isAdmin, items]
  );

  const checkedIds = progress?.checkedChecklistIds ?? [];
  const completedCount = visibleItems.filter((i) => checkedIds.includes(i.id)).length;
  const pct = visibleItems.length > 0 ? Math.round((completedCount / visibleItems.length) * 100) : 0;

  const grouped = useMemo(() => {
    const map = new Map<string, ChecklistItem[]>();
    for (const phase of ITQAN_FIVE_PHASES) map.set(phase, []);
    for (const item of visibleItems) {
      const cat = item.category || 'Umum';
      const arr = map.get(cat) || [];
      arr.push(item);
      map.set(cat, arr);
    }
    return Array.from(map.entries()).filter(([, list]) => list.length > 0);
  }, [visibleItems]);

  const visibleGrouped = useMemo(
    () => selectedPhaseFilter === 'all' ? grouped : grouped.filter(([category]) => category === selectedPhaseFilter),
    [grouped, selectedPhaseFilter]
  );

  const handleToggle = async (id: string) => {
    if (busyId) return;
    setBusyId(id);
    try {
      await onToggleItem(id);
    } finally {
      setBusyId(null);
    }
  };

  const downloadPdf = () => {
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const margin = 16;
    const pageWidth = doc.internal.pageSize.getWidth();
    const maxWidth = pageWidth - margin * 2;
    let y = 18;
    const addLine = (text: string, size = 10, bold = false) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(size);
      const lines = doc.splitTextToSize(text, maxWidth);
      if (y + lines.length * 5 > 280) {
        doc.addPage();
        y = 18;
      }
      doc.text(lines, margin, y);
      y += lines.length * 5 + 2;
    };

    doc.setTextColor(20, 35, 70);
    addLine('INSTRUMEN SEMAKAN KENDIRI AMALAN ITQAN', 14, true);
    doc.setTextColor(70, 70, 70);
    addLine('M-IQ (Mindset Itqan) – Panduan Penghayatan Nilai Itqan dalam Pelaksanaan Tugasan', 9);
    addLine(`Nama Pelajar: ${studentName.trim() || '-'}`, 10, true);
    addLine(`Kelas: ${studentClass.trim() || '-'}`, 10, true);
    addLine(`Tarikh: ${new Date().toLocaleDateString('ms-MY')}`, 10);
    addLine(`Tahap pelaksanaan: ${completedCount}/${visibleItems.length} (${pct}%)`, 10, true);
    y += 2;

    for (const [category, catItems] of grouped) {
      addLine(category, 11, true);
      for (const item of catItems) {
        const checked = checkedIds.includes(item.id);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        const titleLines = doc.splitTextToSize(item.title, maxWidth - 7);
        if (y + titleLines.length * 5 > 280) {
          doc.addPage();
          y = 18;
        }
        // Lukis kotak dan tanda semak secara grafik supaya simbol dipaparkan dengan konsisten dalam PDF.
        doc.setDrawColor(70, 70, 70);
        doc.setLineWidth(0.35);
        doc.rect(margin, y - 3.2, 3.2, 3.2);
        if (checked) {
          doc.setDrawColor(22, 101, 52);
          doc.setLineWidth(0.7);
          doc.line(margin + 0.6, y - 1.5, margin + 1.35, y - 0.65);
          doc.line(margin + 1.35, y - 0.65, margin + 2.75, y - 2.65);
        }
        doc.setTextColor(40, 40, 40);
        doc.text(titleLines, margin + 6, y);
        y += titleLines.length * 5 + 2;
        if (item.description) {
          doc.setTextColor(90, 90, 90);
          addLine(item.description, 8);
          doc.setTextColor(70, 70, 70);
        }
      }
      y += 2;
    }

    addLine('Catatan: Kotak bertanda menunjukkan amalan yang telah dilaksanakan.', 8);
    const safeName = (studentName.trim() || 'Pelajar').replace(/[^a-zA-Z0-9_-]+/g, '_');
    doc.save(`Instrumen_Semakan_Itqan_${safeName}.pdf`);
  };

  return (
    <div className="space-y-6">
      <header className="rounded-xl bg-white border border-slate-200 p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="max-w-2xl">
          <div className="text-xs font-semibold text-[#9A7414] mb-1.5">
            Bahagian 09 · Instrumen Semakan Kendiri Amalan Itqan
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#0F172A] mb-2">
            Instrumen Semakan Kendiri Amalan Itqan
          </h1>
          <p className="text-sm text-slate-600 text-justify leading-relaxed">
            Tandakan setiap amalan yang telah anda laksanakan sepanjang menyiapkan tugasan berdasarkan lima fasa M-IQ. Lengkapkan maklumat diri dan muat turun rekod semakan kendiri dalam format PDF.
          </p>
        </div>
        <div className="shrink-0 flex flex-col items-start lg:items-end gap-2">
          <div className="text-3xl font-bold text-[#4C1D95] tabular-nums">{pct}%</div>
          <div className="text-xs text-slate-500 tabular-nums">
            {completedCount} daripada {visibleItems.length} amalan ditandakan
          </div>
          {isAdmin && (
            <button type="button" onClick={() => onOpenAdminChecklist('checklist')} className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0A1128] text-[#F5E6B8] text-xs font-semibold hover:bg-[#1E293B] transition-colors whitespace-nowrap">
              <Edit3 className="w-3.5 h-3.5" />
              <span>Urus Senarai Semak</span>
            </button>
          )}
        </div>
      </header>

      <section className="rounded-xl bg-white border border-slate-200 p-5 sm:p-6 grid sm:grid-cols-2 gap-4">
        <label className="block text-sm font-semibold text-slate-700">
          Nama Pelajar
          <input value={studentName} onChange={(e) => setStudentName(e.target.value)} placeholder="Masukkan nama pelajar" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-normal outline-none focus:border-[#4C1D95]" />
        </label>
        <label className="block text-sm font-semibold text-slate-700">
          Kelas
          <input value={studentClass} onChange={(e) => setStudentClass(e.target.value)} placeholder="Masukkan kelas" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-normal outline-none focus:border-[#4C1D95]" />
        </label>
        <div className="sm:col-span-2 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <p className="text-xs text-slate-500">Maklumat ini akan dipaparkan pada dokumen PDF yang dimuat turun.</p>
          <button type="button" onClick={downloadPdf} disabled={!studentName.trim() || !studentClass.trim() || visibleItems.length === 0} className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#4C1D95] text-white text-sm font-semibold hover:bg-[#3B0764] disabled:opacity-50">
            <Download className="w-4 h-4" />
            Muat Turun PDF
          </button>
        </div>
      </section>

      {/* Ringkasan kemajuan lima fasa */}
      <div className="rounded-xl bg-white border border-slate-200 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-[#0F172A]">Kemajuan Mengikut Lima Fasa M-IQ</h2>
            <p className="text-xs text-slate-500 mt-0.5">Pilih fasa untuk menapis amalan atau tandakan item di bawah.</p>
          </div>
          <span className="text-xs font-semibold text-[#4C1D95] tabular-nums">Keseluruhan: {completedCount}/{visibleItems.length} ({pct}%)</span>
        </div>
        <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
          <div className="h-full bg-[#4C1D95] transition-all duration-300" style={{ width: `${pct}%` }} />
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {grouped.map(([category, catItems]) => {
            const doneInCat = catItems.filter((i) => checkedIds.includes(i.id)).length;
            const catPct = catItems.length > 0 ? Math.round((doneInCat / catItems.length) * 100) : 0;
            const isSelected = selectedPhaseFilter === category;
            return (
              <button key={category} type="button" onClick={() => setSelectedPhaseFilter((prev) => prev === category ? 'all' : category)} className={`text-left p-3.5 rounded-lg border transition-colors ${isSelected ? 'border-[#4C1D95] bg-[#4C1D95]/5' : 'border-slate-200 bg-[#F8F9FC] hover:border-slate-300'}`}>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-xs font-bold text-[#0F172A] truncate">{category}</span>
                  <span className="text-xs font-mono font-semibold text-[#4C1D95] tabular-nums shrink-0">{catPct}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden mb-1.5">
                  <div className="h-full bg-[#C59B27] transition-all duration-300" style={{ width: `${catPct}%` }} />
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">{doneInCat}/{catItems.length} amalan ditandakan</div>
              </button>
            );
          })}
        </div>
        {selectedPhaseFilter !== 'all' && (
          <button type="button" onClick={() => setSelectedPhaseFilter('all')} className="text-xs font-semibold text-[#4C1D95] hover:underline">
            Papar semua fasa ({grouped.length})
          </button>
        )}
      </div>

      {visibleGrouped.length === 0 ? (
        <div className="rounded-xl bg-white border border-slate-200 p-8 text-center text-sm text-slate-600">Tiada item senarai semak diterbitkan setakat ini.</div>
      ) : (
        <div className="space-y-5">
          {visibleGrouped.map(([category, catItems]) => {
            const doneInCat = catItems.filter((i) => checkedIds.includes(i.id)).length;
            return (
              <section key={category} className="rounded-xl bg-white border border-slate-200 overflow-hidden">
                <div className="px-6 py-4 bg-[#F8F9FC] border-b border-slate-200 flex items-center justify-between gap-4">
                  <h2 className="text-base font-semibold text-[#0F172A]">{category}</h2>
                  <span className="text-xs font-medium text-slate-600 tabular-nums">{doneInCat}/{catItems.length} selesai</span>
                </div>
                <div className="divide-y divide-slate-100">
                  {catItems.map((item) => {
                    const checked = checkedIds.includes(item.id);
                    return (
                      <button key={item.id} type="button" onClick={() => void handleToggle(item.id)} disabled={busyId === item.id} className="w-full text-left px-6 py-4 hover:bg-slate-50 transition-colors flex items-start gap-4">
                        {checked ? <CheckSquare className="w-5 h-5 text-[#4C1D95] shrink-0 mt-0.5" /> : <Square className="w-5 h-5 text-slate-300 shrink-0 mt-0.5" />}
                        <div className="flex-1 min-w-0">
                          <div className={`text-sm font-semibold ${checked ? 'text-[#4C1D95]' : 'text-[#0F172A]'}`}>{item.title}{item.status === 'draft' ? ' (Draf)' : ''}</div>
                          {item.description && <p className="text-xs text-slate-600 text-justify leading-relaxed mt-1">{item.description}</p>}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
