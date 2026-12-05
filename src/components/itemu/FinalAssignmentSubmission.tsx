import { useEffect, useMemo, useState } from 'react';
import { addDoc, collection, doc, onSnapshot, query, serverTimestamp, updateDoc, where } from 'firebase/firestore';
import { FileUp, Send, ExternalLink } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { db, validateUploadFile } from '../../lib/firebase';
import { uploadToMiqDrive } from '../../lib/miqDrive';

type Assignment = { id:string; title:string; courseCode:string; courseName:string; classes:string[]; isOpen:boolean };
type Submission = { id:string; userId:string; studentName:string; studentClass:string; studentRegNo:string; assignmentId:string; assignmentTitle:string; courseCode:string; courseName:string; fileName:string; fileUrl:string; storagePath:string; note:string; status:'dihantar'|'disemak'|'perlu_pindaan'; lecturerFeedback:string; createdAt?:{seconds?:number} };

export function FinalAssignmentSubmission() {
  const { user, profile, isAdmin } = useAuth();
  const [assignments,setAssignments] = useState<Assignment[]>([]);
  const [submissions,setSubmissions] = useState<Submission[]>([]);
  const [assignmentId,setAssignmentId] = useState('');
  const [file,setFile] = useState<File|null>(null);
  const [note,setNote] = useState('');
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const [error,setError] = useState('');
  const [feedbackDrafts,setFeedbackDrafts] = useState<Record<string,string>>({});

  useEffect(()=>onSnapshot(query(collection(db,'groupAssignments'),where('isOpen','==',true)),snap=>{
    setAssignments(snap.docs.map(d=>({id:d.id,...d.data()} as Assignment)));
  },()=>setAssignments([])),[]);
  useEffect(()=>{
    if(!user) return;
    const q = isAdmin ? collection(db,'itemuSubmissions') : query(collection(db,'itemuSubmissions'),where('userId','==',user.uid));
    return onSnapshot(q,snap=>setSubmissions(snap.docs.map(d=>({id:d.id,...d.data()} as Submission)).sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0))),e=>setError(e.message));
  },[user,isAdmin]);

  const available = useMemo(()=>assignments.filter(a=>!profile?.className || a.classes?.some(c=>c.toLowerCase()===profile.className?.toLowerCase())),[assignments,profile?.className]);
  const selected = available.find(a=>a.id===assignmentId);
  const submit = async()=>{
    setError('');setMessage('');
    if(!user || !profile || !selected || !file){setError('Pilih tugasan dan fail penghantaran akhir terlebih dahulu.');return;}
    const invalid=validateUploadFile(file,'document');
    if(invalid){setError(invalid);return;}
    setBusy(true);
    try{
      const uploaded=await uploadToMiqDrive(file,'submission');
      await addDoc(collection(db,'itemuSubmissions'),{
        userId:user.uid,studentName:profile.displayName||user.displayName||'Pelajar',
        studentClass:profile.className||'',studentRegNo:'',
        assignmentId:selected.id,assignmentTitle:selected.title,courseCode:selected.courseCode,courseName:selected.courseName,
        fileName:uploaded.fileName,fileUrl:uploaded.url,storagePath:uploaded.storagePath,note:note.trim().slice(0,2000),
        status:'dihantar',lecturerFeedback:'',createdAt:serverTimestamp(),updatedAt:serverTimestamp()
      });
      setFile(null);setNote('');setAssignmentId('');setMessage('Penghantaran akhir berjaya direkodkan. Sila semak status di bawah.');
    }catch(e){setError(e instanceof Error?e.message:'Penghantaran gagal. Sila cuba semula.');}
    finally{setBusy(false);}
  };
  const review = async(item:Submission,status:'disemak'|'perlu_pindaan')=>{
    setError('');setMessage('');
    try{await updateDoc(doc(db,'itemuSubmissions',item.id),{status,lecturerFeedback:(feedbackDrafts[item.id]||'').trim().slice(0,2000),reviewedBy:user?.uid||'',updatedAt:serverTimestamp()});setMessage('Semakan tugasan berjaya disimpan.');}
    catch(e){setError(e instanceof Error?e.message:'Gagal menyimpan semakan.');}
  };
  return <div className="space-y-5">
    <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
      <div className="flex items-center gap-2 text-xs font-bold text-[#9A7414]"><FileUp className="h-4 w-4"/> i-TEMU · PENGHANTARAN RASMI</div>
      <h2 className="text-xl font-bold text-slate-900">Penghantaran Tugasan Akhir</h2>
      <p className="text-sm text-slate-600">Ruang ini khusus untuk menghantar fail tugasan akhir. Muat naik draf untuk perbincangan dengan pensyarah hendaklah dibuat di ruang Perbincangan Akademik, bukan di sini.</p>
      {!isAdmin && <>
        <label className="block text-sm font-semibold">Pilih kursus dan tugasan</label>
        <select className="w-full rounded-lg border border-slate-300 p-3 text-sm" value={assignmentId} onChange={e=>setAssignmentId(e.target.value)}>
          <option value="">Pilih tugasan yang dibuka</option>
          {available.map(a=><option key={a.id} value={a.id}>{a.courseCode} · {a.courseName} — {a.title}</option>)}
        </select>
        {available.length===0 && <p className="text-xs text-amber-700">Tiada tugasan aktif untuk kelas {profile?.className||'anda'}. Sila rujuk pensyarah.</p>}
        <label className="block text-sm font-semibold">Fail tugasan akhir (PDF, DOC, DOCX, PPT atau PPTX)</label>
        <input type="file" accept=".pdf,.doc,.docx,.ppt,.pptx" className="block w-full rounded-lg border border-slate-200 p-2 text-sm" onChange={e=>setFile(e.target.files?.[0]||null)}/>
        {file && <p className="text-xs text-slate-600">Fail dipilih: {file.name} · {(file.size/1024/1024).toFixed(2)} MB</p>}
        <label className="block text-sm font-semibold">Catatan kepada pensyarah (pilihan)</label>
        <textarea className="w-full rounded-lg border border-slate-300 p-3 text-sm" rows={3} value={note} onChange={e=>setNote(e.target.value)} placeholder="Catatan ringkas berkaitan penghantaran..."/>
        <button type="button" disabled={busy||!file||!assignmentId} onClick={()=>void submit()} className="inline-flex items-center gap-2 rounded-lg bg-[#4C1D95] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><Send className="h-4 w-4"/>{busy?'Sedang menghantar...':'Hantar Tugasan Akhir'}</button>
      </>}
      {message && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p>}
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    </section>
    <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3">
      <h3 className="font-bold text-slate-900">{isAdmin?'Senarai Penghantaran Pelajar':'Rekod Penghantaran Saya'}</h3>
      {submissions.length===0 ? <p className="text-sm text-slate-500">Belum ada rekod penghantaran.</p> : submissions.map(item=><article key={item.id} className="rounded-xl border border-slate-200 p-4 space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-semibold text-sm">{item.assignmentTitle}</p><p className="text-xs text-slate-500">{item.courseCode} · {item.courseName}{isAdmin?' · '+item.studentName+' · '+item.studentClass:''}</p>{item.createdAt?.seconds&&<p className="mt-1 text-[11px] text-slate-500">Dihantar: {new Date(item.createdAt.seconds*1000).toLocaleString('ms-MY')}</p>}</div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold">{item.status==='dihantar'?'Menunggu semakan':item.status==='disemak'?'Telah disemak':'Perlu pindaan'}</span></div>
        {isAdmin?<a className="inline-flex items-center gap-1 text-sm text-purple-800 underline" href={item.fileUrl} target="_blank" rel="noreferrer">{item.fileName}<ExternalLink className="h-3 w-3"/></a>:<p className="text-sm text-slate-600">Fail diterima dan disimpan: {item.fileName}</p>}
        {item.note && <p className="text-xs text-slate-600">Catatan: {item.note}</p>}
        {isAdmin ? <div className="space-y-2"><textarea className="w-full rounded-lg border p-2 text-sm" rows={2} placeholder="Maklum balas pensyarah" value={feedbackDrafts[item.id]??item.lecturerFeedback??''} onChange={e=>setFeedbackDrafts(p=>({...p,[item.id]:e.target.value}))}/><div className="flex flex-wrap gap-2"><button type="button" onClick={()=>void review(item,'disemak')} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white">Tandakan disemak</button><button type="button" onClick={()=>void review(item,'perlu_pindaan')} className="rounded-lg border border-amber-300 px-3 py-2 text-xs font-semibold text-amber-800">Perlu pindaan</button></div></div> : item.lecturerFeedback && <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-900">Maklum balas: {item.lecturerFeedback}</p>}
      </article>)}
    </section>
  </div>;
}
