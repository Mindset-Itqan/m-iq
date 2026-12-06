import { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Bell, CheckCheck, MessageSquare, ClipboardList } from 'lucide-react';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';
import type { ITemuRecord } from '../../types/miq';

type DiscussionMessage = {
  id: string;
  threadId: string;
  userId: string;
  senderName: string;
  senderRole: 'student' | 'admin';
  courseCode: string;
  assignmentTitle: string;
  message: string;
  adminRead?: boolean;
  createdAt?: { seconds?: number };
};

interface Props { itemuRecords: ITemuRecord[]; }

export function AdminNotificationsPanel({ itemuRecords }: Props) {
  const { isAdmin } = useAuth();
  const [messages, setMessages] = useState<DiscussionMessage[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isAdmin) return;
    return onSnapshot(collection(db, 'itemuDiscussions'), (snap) => {
      setMessages(snap.docs.map((item) => ({ id: item.id, ...item.data() } as DiscussionMessage))
        .filter((item) => item.senderRole === 'student' && item.courseCode === 'UMUM' && item.assignmentTitle === 'Perbincangan Umum'));
    }, (err) => setError(err.message));
  }, [isAdmin]);

  const unreadGeneral = useMemo(() => messages.filter((item) => item.adminRead !== true), [messages]);
  const unreadItemu = itemuRecords.filter((item) => item.adminUnread);
  const totalUnread = unreadGeneral.length + unreadItemu.length;

  const markGeneralRead = async (id: string) => {
    try { await updateDoc(doc(db, 'itemuDiscussions', id), { adminRead: true }); }
    catch (err) { setError(err instanceof Error ? err.message : 'Status notifikasi gagal dikemas kini.'); }
  };
  const markItemuRead = async (id: string) => {
    try { await updateDoc(doc(db, 'itemuRecords', id), { adminUnread: false, updatedAt: serverTimestamp() }); }
    catch (err) { setError(err instanceof Error ? err.message : 'Status i-TEMU gagal dikemas kini.'); }
  };

  if (!isAdmin) return null;
  return <section className="space-y-5">
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex items-center gap-3">
        <div className="rounded-lg bg-purple-50 p-3 text-purple-800"><Bell className="h-5 w-5" /></div>
        <div><h2 className="text-lg font-bold text-slate-900">Notifikasi Pentadbir</h2>
          <p className="text-sm text-slate-600">{totalUnread} mesej belum dibaca daripada kedua-dua ruang perbincangan.</p></div>
      </div>
    </div>
    {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
        <h3 className="flex items-center gap-2 font-bold text-slate-900"><ClipboardList className="h-4 w-4" /> Perbincangan Tugasan (i-TEMU) <span className="text-xs text-amber-700">({unreadItemu.length})</span></h3>
        {unreadItemu.length === 0 ? <p className="text-sm text-slate-500">Tiada pertanyaan baharu yang belum dibaca.</p> : unreadItemu.map((item) => <article key={item.id} className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
          <p className="text-sm font-semibold">{item.studentName || 'Pelajar'} · {item.courseCode || 'i-TEMU'}</p>
          <p className="text-xs text-slate-600">{item.assignmentTitle || 'Pertanyaan tugasan'}</p>
          <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-sm text-slate-700">{item.questionOrIssue}</p>
          <button type="button" onClick={() => void markItemuRead(item.id)} className="mt-3 inline-flex items-center gap-1 rounded-lg bg-purple-700 px-3 py-2 text-xs font-semibold text-white"><CheckCheck className="h-3.5 w-3.5" /> Tandakan dibaca</button>
        </article>)}
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
        <h3 className="flex items-center gap-2 font-bold text-slate-900"><MessageSquare className="h-4 w-4" /> Perbincangan Umum <span className="text-xs text-amber-700">({unreadGeneral.length})</span></h3>
        {unreadGeneral.length === 0 ? <p className="text-sm text-slate-500">Tiada mesej baharu yang belum dibaca.</p> : unreadGeneral.sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0)).map((item) => <article key={item.id} className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
          <p className="text-sm font-semibold">{item.senderName || 'Pelajar'}</p>
          <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-sm text-slate-700">{item.message}</p>
          <button type="button" onClick={() => void markGeneralRead(item.id)} className="mt-3 inline-flex items-center gap-1 rounded-lg bg-purple-700 px-3 py-2 text-xs font-semibold text-white"><CheckCheck className="h-3.5 w-3.5" /> Tandakan dibaca</button>
        </article>)}
      </div>
    </div>
  </section>;
}
