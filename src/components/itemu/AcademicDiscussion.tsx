import { useEffect, useMemo, useState } from 'react';
import { addDoc, collection, onSnapshot, query, serverTimestamp, where } from 'firebase/firestore';
import { MessageSquare, Paperclip, Send, ExternalLink } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { db, validateUploadFile } from '../../lib/firebase';
import { uploadToMiqDrive } from '../../lib/miqDrive';

type DiscussionMessage = { id:string; threadId:string; userId:string; senderUid:string; senderName:string; senderRole:'student'|'admin'; courseCode:string; assignmentTitle:string; message:string; fileUrl:string; fileName:string; createdAt?:{seconds?:number} };

export function AcademicDiscussion() {
  const { user, profile, isAdmin } = useAuth();
  const [messages,setMessages] = useState<DiscussionMessage[]>([]);
  const [threadId,setThreadId] = useState('');
  const [courseCode,setCourseCode] = useState('');
  const [assignmentTitle,setAssignmentTitle] = useState('');
  const [message,setMessage] = useState('');
  const [file,setFile] = useState<File|null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');

  useEffect(()=>{
    if(!user)return;
    const q=isAdmin?collection(db,'itemuDiscussions'):query(collection(db,'itemuDiscussions'),where('userId','==',user.uid));
    return onSnapshot(q,snap=>setMessages(snap.docs.map(d=>({id:d.id,...d.data()} as DiscussionMessage)).sort((a,b)=>(a.createdAt?.seconds||0)-(b.createdAt?.seconds||0))),e=>setError(e.message));
  },[user,isAdmin]);

  const threads=useMemo(()=>{
    const grouped=new Map<string,DiscussionMessage[]>();
    messages.forEach(m=>grouped.set(m.threadId,[...(grouped.get(m.threadId)||[]),m]));
    return [...grouped.entries()].map(([id,items])=>({id,items,last:items[items.length-1]})).sort((a,b)=>(b.last.createdAt?.seconds||0)-(a.last.createdAt?.seconds||0));
  },[messages]);
  const active=threads.find(t=>t.id===threadId)||threads[0];
  const send=async()=>{
    setError('');setNotice('');
    if(!user||!message.trim()){setError('Masukkan mesej atau soalan terlebih dahulu.');return;}
    if(!isAdmin && (!courseCode.trim()||!assignmentTitle.trim())){setError('Lengkapkan kod kursus dan tajuk tugasan.');return;}
    if(file){const invalid=validateUploadFile(file,'any');if(invalid){setError(invalid);return;}}
    setBusy(true);
    try{
      let uploaded={url:'',fileName:'',storagePath:''};
      if(file){const res=await uploadToMiqDrive(file,'discussion');uploaded={url:res.url,fileName:res.fileName,storagePath:res.storagePath};}
      const currentThread=isAdmin?(active?.id||threadId): (threadId||'thread_'+user.uid+'_'+Date.now());
      await addDoc(collection(db,'itemuDiscussions'),{
        threadId:currentThread,userId:isAdmin?(active?.items[0]?.userId||''):user.uid,
        senderUid:user.uid,senderName:profile?.displayName||user.displayName||'Pengguna',
        senderRole:isAdmin?'admin':'student',
        courseCode:isAdmin?(active?.items[0]?.courseCode||''):courseCode.trim().slice(0,60),
        assignmentTitle:isAdmin?(active?.items[0]?.assignmentTitle||''):assignmentTitle.trim().slice(0,200),
        message:message.trim().slice(0,5000),fileUrl:uploaded.url,fileName:uploaded.fileName,storagePath:uploaded.storagePath,
        createdAt:serverTimestamp()
      });
      setThreadId(currentThread);setMessage('');setFile(null);setNotice('Mesej berjaya dihantar.');
    }catch(e){setError(e instanceof Error?e.message:'Mesej gagal dihantar.');}
    finally{setBusy(false);}
  };
  return <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.8fr)]">
    <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
      <div className="flex items-center gap-2 text-xs font-bold text-[#9A7414]"><MessageSquare className="h-4 w-4"/> i-TEMU · PERBINCANGAN AKADEMIK</div>
      <h2 className="text-xl font-bold text-slate-900">Perbincangan Akademik</h2>
      <p className="text-sm text-slate-600">Gunakan ruang ini untuk bertanya, berbincang dan menghantar draf tugasan kepada pensyarah. Penghantaran akhir dibuat melalui tab Penghantaran Tugasan.</p>
      {!isAdmin && <div className="grid gap-2 sm:grid-cols-2"><input className="rounded-lg border p-2.5 text-sm" placeholder="Kod kursus" value={courseCode} onChange={e=>setCourseCode(e.target.value)}/><input className="rounded-lg border p-2.5 text-sm" placeholder="Tajuk tugasan" value={assignmentTitle} onChange={e=>setAssignmentTitle(e.target.value)}/></div>}
      {isAdmin && <p className="rounded-lg bg-purple-50 p-3 text-xs text-purple-900">{active?'Membalas perbincangan pelajar yang dipilih.':'Pilih perbincangan pelajar di sebelah kanan untuk membalas.'}</p>}
      <textarea className="w-full rounded-lg border border-slate-300 p-3 text-sm" rows={5} placeholder={isAdmin?'Tulis maklum balas atau panduan kepada pelajar...':'Tulis soalan, isu atau penerangan berkaitan draf tugasan...'} value={message} onChange={e=>setMessage(e.target.value)}/>
      <label className="flex items-center gap-2 text-sm font-medium"><Paperclip className="h-4 w-4"/>Lampirkan draf (PDF, Word, PowerPoint atau imej)</label>
      <input type="file" accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,image/*" className="block w-full text-sm" onChange={e=>setFile(e.target.files?.[0]||null)}/>
      {file&&<p className="text-xs text-slate-500">{file.name}</p>}
      <button type="button" disabled={busy||!message.trim()||(isAdmin&&!active)} onClick={()=>void send()} className="inline-flex items-center gap-2 rounded-lg bg-[#4C1D95] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><Send className="h-4 w-4"/>{busy?'Menghantar...':isAdmin?'Hantar Maklum Balas':'Hantar Perbincangan / Draf'}</button>
      {notice&&<p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
      {error&&<p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {active&&<div className="border-t pt-4 space-y-3"><h3 className="font-bold text-sm">Perbualan dipilih</h3>{active.items.map(m=><div key={m.id} className={m.senderRole==='admin'?'ml-4 rounded-xl bg-purple-50 p-3':'mr-4 rounded-xl bg-slate-50 p-3'}><p className="text-xs font-bold">{m.senderName} · {m.senderRole==='admin'?'Pensyarah':'Pelajar'}</p><p className="mt-1 whitespace-pre-wrap text-sm">{m.message}</p>{m.createdAt?.seconds&&<p className="mt-1 text-[11px] text-slate-500">{new Date(m.createdAt.seconds*1000).toLocaleString('ms-MY')}</p>}{m.fileName&&<div className="mt-2 text-xs">{isAdmin&&m.fileUrl?<a className="inline-flex items-center gap-1 text-purple-800 underline" href={m.fileUrl} target="_blank" rel="noreferrer">{m.fileName}<ExternalLink className="h-3 w-3"/></a>:<span className="text-slate-600">Lampiran disimpan dalam storan M-IQ: {m.fileName}</span>}</div>}</div>)}</div>}
    </section>
    <aside className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
      <h3 className="font-bold text-slate-900">{isAdmin?'Perbincangan Pelajar':'Sejarah Perbincangan'}</h3>
      {threads.length===0?<p className="text-sm text-slate-500">Belum ada perbincangan direkodkan.</p>:threads.map(t=><button type="button" key={t.id} onClick={()=>setThreadId(t.id)} className={'w-full rounded-xl border p-3 text-left '+((active?.id===t.id)?'border-purple-400 bg-purple-50':'border-slate-200 hover:bg-slate-50')}><p className="text-sm font-semibold">{t.last.assignmentTitle||'Perbincangan umum'}</p><p className="text-xs text-slate-500">{t.last.courseCode} · {isAdmin?t.items[0].senderName:'Perbualan anda'}</p><p className="mt-1 truncate text-xs text-slate-600">{t.last.message}</p></button>)}
    </aside>
  </div>;
}
