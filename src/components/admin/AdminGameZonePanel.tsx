import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import { Gamepad2, Search, Trophy } from 'lucide-react';
import { db } from '../../lib/firebase';
import { useAuth } from '../../context/AuthContext';

type Student = { uid:string; displayName?:string; className?:string; role?:string; active?:boolean };
type Attempt = { id:string; userId:string; userName:string; className?:string; gameId:string; gameTitle:string; score:number; totalQuestions:number; completedAt?:{seconds:number}; };

const GAMES = [
 {id:'topik1-misi-acuan-malaysia',title:'Penghayatan Etika dan Peradaban',topic:'Topik 1 · Misi Acuan Malaysia'},
 {id:'topik1-islam-al-din',title:'Pengajian Islam (MPU23152)',topic:'Topik 1 · Islam sebagai Al-Din'}
];

export function AdminGameZonePanel() {
 const { isAdmin } = useAuth();
 const [students,setStudents]=useState<Student[]>([]);
 const [attempts,setAttempts]=useState<Attempt[]>([]);
 const [loading,setLoading]=useState(true);
 const [search,setSearch]=useState('');
 const [error,setError]=useState('');
 useEffect(()=>{
  if(!isAdmin)return;
  let ready=0;
  const done=()=>{ready++;if(ready===2)setLoading(false);};
  const u1=onSnapshot(collection(db,'users'),snap=>{setStudents(snap.docs.map(d=>({...d.data(),uid:d.id} as Student)).filter(s=>s.role!=='admin'&&s.active!==false));done();},e=>{setError(e.message);done();});
  const u2=onSnapshot(query(collection(db,'gameAttempts'),orderBy('completedAt','desc')),snap=>{setAttempts(snap.docs.map(d=>({...d.data(),id:d.id} as Attempt)));done();},e=>{setError(e.message);done();});
  return()=>{u1();u2();};
 },[isAdmin]);
 const latestByUser=useMemo(()=>{const map=new Map<string,Attempt>();for(const a of attempts){const k=a.userId+'|'+a.gameId;if(!map.has(k))map.set(k,a);}return map;},[attempts]);
 const rows=useMemo(()=>students.filter(s=>{const q=search.toLowerCase();return !q||[s.displayName,s.className,s.uid].some(v=>(v||'').toLowerCase().includes(q));}).map(student=>({student,gameAttempts:GAMES.map(game=>({game,attempt:latestByUser.get(student.uid+'|'+game.id)}))})),[students,latestByUser,search]);
 const totalCompleted=GAMES.reduce((sum,game)=>sum+students.filter(s=>latestByUser.has(s.uid+'|'+game.id)).length,0);
 if(!isAdmin)return <div className="rounded-xl border bg-white p-6">Akses pentadbir diperlukan.</div>;
 return <div className="space-y-5">
  <header className="rounded-2xl bg-gradient-to-r from-[#0A1128] to-[#312E81] text-white p-6"><div className="flex items-center gap-3"><Gamepad2 className="w-8 h-8 text-amber-300"/><div><h2 className="text-2xl font-bold">Pemantauan GAME ZONE</h2><p className="text-sm text-slate-200">Pemantauan penyertaan mengikut kursus dan permainan.</p></div></div></header>
  <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
   <div className="rounded-xl bg-white border p-4"><div className="text-2xl font-bold">{students.length}</div><div className="text-xs text-slate-500">Jumlah pelajar aktif</div></div>
   <div className="rounded-xl bg-white border p-4"><div className="text-2xl font-bold text-emerald-700">{totalCompleted}</div><div className="text-xs text-slate-500">Rekod permainan selesai</div></div>
   <div className="rounded-xl bg-white border p-4"><div className="text-2xl font-bold">{attempts.length}</div><div className="text-xs text-slate-500">Jumlah percubaan direkodkan</div></div>
  </div>
  <section className="rounded-2xl border bg-white overflow-hidden">
   <div className="p-4 sm:p-5 border-b flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between"><div><h3 className="font-bold">Rekod pelajar mengikut permainan</h3><p className="text-xs text-slate-500 mt-1">Status dan markah dipaparkan secara berasingan bagi setiap permainan.</p></div><div className="relative"><Search className="w-4 h-4 absolute left-3 top-3 text-slate-400"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Cari nama atau kelas" className="border rounded-lg pl-9 pr-3 py-2 text-sm w-full sm:w-64"/></div></div>
   {loading?<div className="p-8 text-center text-sm text-slate-500">Memuatkan rekod…</div>:error?<div className="p-5 text-sm text-rose-700">{error}</div>:<div className="overflow-x-auto"><table className="w-full text-sm"><thead className="bg-slate-50 text-slate-600"><tr><th className="p-3 text-left">Nama pelajar</th><th className="p-3 text-left">Kelas</th>{GAMES.map(g=><th key={g.id} className="p-3 text-left min-w-48">{g.title}<div className="font-normal text-xs">{g.topic}</div></th>)}</tr></thead><tbody>{rows.map(({student,gameAttempts})=><tr key={student.uid} className="border-t"><td className="p-3 font-medium">{student.displayName||'—'}</td><td className="p-3">{student.className||'—'}</td>{gameAttempts.map(({game,attempt})=><td key={game.id} className="p-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${attempt?'bg-emerald-50 text-emerald-700':'bg-amber-50 text-amber-700'}`}>{attempt?'Selesai':'Belum menjawab'}</span>{attempt&&<><div className="font-bold mt-1">{attempt.score}/{attempt.totalQuestions}</div><div className="text-xs text-slate-500">{attempt.completedAt?new Date(attempt.completedAt.seconds*1000).toLocaleString('ms-MY'):'—'}</div></>}</td>)}</tr>)}</tbody></table>{rows.length===0&&<p className="p-6 text-center text-slate-500">Tiada pelajar ditemui.</p>}</div>}
  </section>
  <p className="text-xs text-slate-500 flex items-center gap-2"><Trophy className="w-4 h-4 text-amber-600"/>Markah dan status dikemas kini secara langsung apabila pelajar selesai dan menyimpan permainan.</p>
 </div>;
}
