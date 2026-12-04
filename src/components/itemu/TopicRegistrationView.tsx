import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  addDoc, collection, deleteDoc, doc, getDoc, getDocs, onSnapshot, query, runTransaction, serverTimestamp, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { Download, FileSpreadsheet, FileText, Image as ImageIcon, Plus, Users } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { useAuth } from '../../context/AuthContext';
import { db, uploadMediaToStorage } from '../../lib/firebase';

type Course = { id: string; code: string; name: string; classes: string[]; active: boolean };
type AssignmentTopic = { title: string; focus: string };
type Assignment = { id: string; courseId: string; courseCode: string; courseName: string; title: string; topics: (string | AssignmentTopic)[]; classes: string[]; maxMembers: number; isOpen: boolean; guideText?: string; guideImageData?: string; guideImageUrl?: string; guideImageURL?: string; guideImage?: string; guideImagePath?: string };
type GroupMember = { name: string; registrationNo: string };
type Registration = { id: string; courseId: string; courseCode: string; courseName: string; assignmentId: string; assignmentTitle: string; className: string; topic: string; leaderName: string; leaderUid: string; members: string[]; memberDetails?: GroupMember[]; createdAt?: { seconds?: number } };

const clean = (s: string) => s.trim().replace(/\s+/g, ' ');
const key = (s: string) => clean(s).toLocaleLowerCase('ms');
const dateText = (v?: { seconds?: number }) => v?.seconds ? new Date(v.seconds * 1000).toLocaleString('ms-MY') : '-';

const DEFAULT_GUIDE_TEXT = `Panduan Penghasilan Slaid Pembentangan

FORMAT PERSEMBAHAN
• Gunakan format slaid 16:9.
• Pilih font yang jelas dan mudah dibaca.
• Susun kandungan secara kemas, sistematik dan menarik.

KANDUNGAN SLAID
• Slaid 1 – Muka hadapan: logo JPPKK dan PUO, kod dan nama kursus, tajuk pembentangan, nama pensyarah serta nama penuh dan nombor pendaftaran semua ahli kumpulan.
• Slaid 2 – Pengenalan ringkas tentang tajuk pembentangan dan latar belakang isu.
• Slaid 3 dan seterusnya – Huraian isi yang jelas, tersusun dan berfokus mengikut tajuk, disokong fakta dan contoh yang sesuai.
• Slaid akhir – Rumusan keseluruhan perbincangan dan senarai rujukan.

PANDUAN PENULISAN
• Gunakan huruf biasa, bukan huruf besar sepenuhnya.
• Tulis ayat yang lengkap, padat, jelas dan mudah difahami.
• Tetapkan penjajaran perenggan kepada Justify.

KUALITI REKA BENTUK
• Gunakan grafik dan infografik yang relevan.
• Elakkan teks yang terlalu padat.
• Pastikan penggunaan warna dan font konsisten.

PANDUAN PEMBENTANGAN
• Masa pembentangan: 15–20 minit.
• Setiap individu perlu membuat pengenalan diri, memberikan salutasi yang sesuai, menyampaikan sedikit ulasan tentang tajuk atau pembentangan rakan, dan membuat kesimpulan bagi bahagian masing-masing.`;

async function compressGuideImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Sila pilih fail imej seperti PNG atau JPG.');
  const source = await new Promise<string>((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Imej tidak dapat dibaca.'));
    reader.onerror = () => reject(new Error('Imej tidak dapat dibaca.'));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve,reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Imej tidak dapat diproses.'));
    image.src = source;
  });
  const scale = Math.min(1, 1400 / Math.max(img.width,img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1,Math.round(img.width*scale));
  canvas.height = Math.max(1,Math.round(img.height*scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Pelayar tidak menyokong pemprosesan imej.');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(img,0,0,canvas.width,canvas.height);
  let result = canvas.toDataURL('image/jpeg',0.76);
  if (result.length > 760000) result = canvas.toDataURL('image/jpeg',0.55);
  if (result.length > 900000) throw new Error('Saiz imej masih terlalu besar. Sila gunakan imej yang lebih kecil.');
  return result;
}

function downloadExcel(rows: Registration[]) {
  const headers = ['Kod Kursus','Nama Kursus','Tugasan','Kelas','Tajuk','Nama','No. Pendaftaran','Peranan','Tarikh Daftar'];
  const esc = (v: unknown) => String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  const table = [headers, ...rows.flatMap(r => (r.memberDetails?.length ? r.memberDetails : [{name:r.leaderName,registrationNo:''},...r.members.slice(1).map(name=>({name,registrationNo:''}))]).map((m,i)=>[r.courseCode,r.courseName,r.assignmentTitle,r.className,r.topic,m.name,m.registrationNo,i===0?'Ketua':'Ahli',dateText(r.createdAt)]))];
  const html = '<html><head><meta charset="utf-8"></head><body><table border="1">' +
    table.map((row,i) => '<tr>' + row.map(v => '<td>' + esc(v) + '</td>').join('') + '</tr>').join('') +
    '</table></body></html>';
  const blob = new Blob(['\ufeff', html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob); const a = document.createElement('a');
  a.href = url; a.download = 'Laporan_Pendaftaran_Kumpulan.xls'; a.click(); URL.revokeObjectURL(url);
}

function downloadPdf(rows: Registration[], title: string) {
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  pdf.setFontSize(15); pdf.text(title, 14, 15);
  pdf.setFontSize(8);
  const cols = ['Kursus / Tugasan','Kelas','Tajuk','Nama','No. Daftar','Peranan','Tarikh'];
  const widths = [43,20,42,38,30,22,31];
  let y = 23;
  const drawRow = (vals: string[], bold = false) => {
    let x = 14; const lines = vals.map((v,i) => pdf.splitTextToSize(v, widths[i]-3));
    const h = Math.max(7, ...lines.map(a => a.length * 3.5 + 2));
    if (y + h > 195) { pdf.addPage(); y = 15; }
    if (bold) pdf.setFont('helvetica','bold'); else pdf.setFont('helvetica','normal');
    vals.forEach((_,i) => { pdf.rect(x,y,widths[i],h); pdf.text(lines[i],x+1.5,y+4.5); x += widths[i]; });
    y += h;
  };
  drawRow(cols,true);
  rows.forEach(r => (r.memberDetails?.length ? r.memberDetails : [{name:r.leaderName,registrationNo:''},...r.members.slice(1).map(name=>({name,registrationNo:''}))]).forEach((m,i)=>drawRow([r.courseCode+' '+r.courseName+'\n'+r.assignmentTitle,r.className,r.topic,m.name,m.registrationNo,i===0?'Ketua':'Ahli',dateText(r.createdAt)])));
  pdf.save('Laporan_Pendaftaran_Kumpulan.pdf');
}

export function TopicRegistrationView() {
  const { user, profile, isAdmin } = useAuth();
  const [courses,setCourses] = useState<Course[]>([]);
  const [assignments,setAssignments] = useState<Assignment[]>([]);
  const [registrations,setRegistrations] = useState<Registration[]>([]);
  const [courseId,setCourseId] = useState('');
  const [assignmentId,setAssignmentId] = useState('');
  const [topic,setTopic] = useState('');
  const [memberRows,setMemberRows] = useState<GroupMember[]>([{name:profile?.displayName || user?.displayName || '',registrationNo:''}]);
  const [busy,setBusy] = useState(false);
  const [uploadingGuide,setUploadingGuide] = useState(false);
  const [guideUploadProgress,setGuideUploadProgress] = useState(0);
  const [savingAssignment,setSavingAssignment] = useState(false);
  const [savingGuide,setSavingGuide] = useState(false);
  const [notice,setNotice] = useState('');
  const [error,setError] = useState('');
  const [adminCourseCode,setAdminCourseCode] = useState('');
  const [adminCourseName,setAdminCourseName] = useState('');
  const [adminClasses,setAdminClasses] = useState('');
  const [courseClassDrafts,setCourseClassDrafts] = useState<Record<string,string>>({});
  const [assignmentTargetClasses,setAssignmentTargetClasses] = useState<string[]>([]);
  const [adminAssignmentTitle,setAdminAssignmentTitle] = useState('');
  const [adminTopicRows,setAdminTopicRows] = useState<{title:string;focus:string}[]>([{title:'',focus:''}]);
  const [maxMembers,setMaxMembers] = useState('5');
  const [filterCourse,setFilterCourse] = useState('all');
  const [filterAssignment,setFilterAssignment] = useState('all');
  const [filterClass,setFilterClass] = useState('all');
  const [expandedAssignmentId,setExpandedAssignmentId] = useState('');
  const [editingAssignmentId,setEditingAssignmentId] = useState('');
  const [editAssignmentTitle,setEditAssignmentTitle] = useState('');
  const [editAssignmentTopics,setEditAssignmentTopics] = useState<{title:string;focus:string}[]>([]);
  const [editAssignmentClasses,setEditAssignmentClasses] = useState<string[]>([]);
  const [editAssignmentMaxMembers,setEditAssignmentMaxMembers] = useState('5');
  const [adminGuideText,setAdminGuideText] = useState(DEFAULT_GUIDE_TEXT);
  const [adminGuideImage,setAdminGuideImage] = useState('');
  const [adminGuideImagePath,setAdminGuideImagePath] = useState('');
  const [editAssignmentGuideText,setEditAssignmentGuideText] = useState(DEFAULT_GUIDE_TEXT);
  const [editAssignmentGuideImage,setEditAssignmentGuideImage] = useState('');
  const [editAssignmentGuideImagePath,setEditAssignmentGuideImagePath] = useState('');
  const [editGuidePreviewUrl,setEditGuidePreviewUrl] = useState('');
  const [pendingGuideFile,setPendingGuideFile] = useState<File | null>(null);
  const [guideOpen,setGuideOpen] = useState(false);
  const [studentGuideImageUrl,setStudentGuideImageUrl] = useState('');
  const [studentGuideText,setStudentGuideText] = useState('');
  const [studentGuideLoading,setStudentGuideLoading] = useState(false);
  const [studentGuideError,setStudentGuideError] = useState('');
  const [editingRegistrationId,setEditingRegistrationId] = useState('');
  const [editRegistrationTopic,setEditRegistrationTopic] = useState('');
  const [editRegistrationClass,setEditRegistrationClass] = useState('');
  const [editRegistrationMembers,setEditRegistrationMembers] = useState<GroupMember[]>([]);


  useEffect(() => {
    const unsubs = [
      onSnapshot(isAdmin ? collection(db,'groupCourses') : query(collection(db,'groupCourses'),where('active','==',true)), snap => setCourses(snap.docs.map(d => ({id:d.id,...d.data()} as Course)))),
      onSnapshot(isAdmin ? collection(db,'groupAssignments') : query(collection(db,'groupAssignments'),where('isOpen','==',true)), snap => setAssignments(snap.docs.map(d => ({id:d.id,...d.data()} as Assignment)))),
      onSnapshot(isAdmin ? collection(db,'groupRegistrations') : query(collection(db,'groupRegistrations'),where('className','==',profile?.className || '__NO_CLASS__')),
        snap => setRegistrations(snap.docs.map(d => ({id:d.id,...d.data()} as Registration)))),
    ];
    return () => unsubs.forEach(fn => fn());
  }, [isAdmin,profile?.className]);

  const selectedCourse = courses.find(c => c.id === courseId);
  useEffect(() => { setAssignmentTargetClasses(selectedCourse?.classes || []); }, [selectedCourse?.id, selectedCourse?.classes.join('|')]);
  const visibleAssignments = assignments.filter(a => a.courseId === courseId && a.isOpen && (!profile?.className || a.classes.some(cn => key(cn) === key(profile.className || ''))));
  const selectedAssignment = assignments.find(a => a.id === assignmentId);
  const topicItems: AssignmentTopic[] = (selectedAssignment?.topics || []).map(item => typeof item === 'string' ? { title: item, focus: '' } : item);
  const selectedTopic = topicItems.find(item => item.title === topic);
  const className = profile?.className || '';
  const takenTopics = registrations.filter(r => r.assignmentId === assignmentId && r.className === className).map(r => r.topic);
  const filteredRows = useMemo(() => registrations.filter(r =>
    (filterCourse === 'all' || r.courseId === filterCourse) &&
    (filterAssignment === 'all' || r.assignmentId === filterAssignment) &&
    (filterClass === 'all' || r.className === filterClass)
  ),[registrations,filterCourse,filterAssignment,filterClass]);

  const deleteCourse = async (course: Course) => {
    setError(''); setNotice('');
    const replacementCourse = courses.find(c => c.id !== course.id
      && key(c.code) === key(course.code)
      && key(c.name) === key(course.name));
    if (!replacementCourse) {
      setError(`Tiada rekod kursus ${course.code} yang sepadan untuk menerima tugasan. Kursus ini tidak dipadam bagi mengelakkan kehilangan data.`);
      return;
    }
    const linkedAssignments = assignments.filter(a => a.courseId === course.id);
    const linkedRegistrations = registrations.filter(reg => reg.courseId === course.id);
    if (!window.confirm(`Padam rekod kelas ${course.classes.join(', ')} bagi ${course.code}? ${linkedAssignments.length} tugasan dan ${linkedRegistrations.length} pendaftaran berkaitan akan dipindahkan ke rekod kursus yang dikekalkan (kelas: ${replacementCourse.classes.join(', ')}). Rekod pelajar tidak akan dipadam.`)) return;
    setBusy(true);
    try {
      const batch = writeBatch(db);
      linkedAssignments.forEach(a => batch.update(doc(db, 'groupAssignments', a.id), {
        courseId: replacementCourse.id,
        courseCode: replacementCourse.code,
        courseName: replacementCourse.name,
        classes: replacementCourse.classes,
        updatedAt: serverTimestamp()
      }));
      linkedRegistrations.forEach(reg => batch.update(doc(db, 'groupRegistrations', reg.id), {
        courseId: replacementCourse.id,
        courseCode: replacementCourse.code,
        courseName: replacementCourse.name
      }));
      batch.delete(doc(db, 'groupCourses', course.id));
      await batch.commit();
      setNotice(`Rekod kursus kelas ${course.classes.join(', ')} berjaya dipadam. Tugasan dan pendaftaran berkaitan dipindahkan ke kelas ${replacementCourse.classes.join(', ')}.`);
      if (courseId === course.id) setCourseId(replacementCourse.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memadam rekod kursus. Semak kebenaran Firestore.');
    } finally { setBusy(false); }
  };

  const updateCourseClasses = async (course: Course) => {
    setError(''); setNotice('');
    const classes = (courseClassDrafts[course.id] ?? course.classes.join(', ')).split(',').map(clean).filter(Boolean);
    if (!classes.length) { setError('Masukkan sekurang-kurangnya satu kelas.'); return; }
    const duplicate = courses.find(c => c.id !== course.id && key(c.code) === key(course.code) && key(c.name) === key(course.name) && c.classes.map(key).sort().join('|') === classes.map(key).sort().join('|'));
    if (duplicate) { setError(`Kursus ${course.code} dengan kelas yang sama sudah wujud. Semak rekod pendua sebelum menyimpan.`); return; }
    if (!window.confirm(`Kemas kini kelas kursus ${course.code} kepada ${classes.join(', ')}? Tugasan kursus ini akan menggunakan kelas yang sama.`)) return;
    setBusy(true);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'groupCourses', course.id), { classes, updatedAt: serverTimestamp() });
      assignments.filter(a => a.courseId === course.id).forEach(a => batch.update(doc(db, 'groupAssignments', a.id), { classes, updatedAt: serverTimestamp() }));
      await batch.commit();
      setCourseClassDrafts(prev => ({...prev,[course.id]:classes.join(', ')}));
      setNotice(`Kelas kursus ${course.code} dan tugasan berkaitan berjaya dikemas kini.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal mengemas kini kelas kursus.');
    } finally { setBusy(false); }
  };

  const createCourse = async () => {
    setError(''); setNotice('');
    const code=clean(adminCourseCode).toUpperCase(), name=clean(adminCourseName);
    const classes=adminClasses.split(',').map(clean).filter(Boolean);
    if (!code || !name || !classes.length) { setError('Lengkapkan kod, nama kursus dan sekurang-kurangnya satu kelas.'); return; }
    setBusy(true);
    try {
      await addDoc(collection(db,'groupCourses'),{code,name,classes,active:true,createdBy:user?.uid,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
      setAdminCourseCode('');setAdminCourseName('');setAdminClasses('');setNotice('Kursus berjaya ditambah.');
    } catch(e) { setError(e instanceof Error ? e.message : 'Gagal menyimpan kursus.'); } finally { setBusy(false); }
  };

  const createAssignment = async () => {
    setError('');setNotice('');
    const topics: AssignmentTopic[] = adminTopicRows.map(row => ({ title: clean(row.title), focus: clean(row.focus) })).filter(item => item.title);
    if (!selectedCourse || !clean(adminAssignmentTitle) || topics.length === 0) { setError('Pilih kursus, lengkapkan nama tugasan dan masukkan sekurang-kurangnya satu tajuk.'); return; }
    const classes=selectedCourse.classes.filter(c => assignmentTargetClasses.some(selected => key(selected) === key(c)));
    if (classes.length === 0) { setError('Pilih sekurang-kurangnya satu kelas sasaran untuk tugasan ini.'); return; }
    const max=Math.max(2,Math.min(10,Number(maxMembers)||5));
    setBusy(true);
    try {
      await addDoc(collection(db,'groupAssignments'),{courseId:selectedCourse.id,courseCode:selectedCourse.code,courseName:selectedCourse.name,title:clean(adminAssignmentTitle),topics,classes,maxMembers:max,isOpen:true,guideText:adminGuideText.trim(),guideImageUrl:adminGuideImage,guideImage:adminGuideImage,guideImageURL:adminGuideImage,guideImagePath:adminGuideImagePath,createdBy:user?.uid,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
      setAdminAssignmentTitle('');setAdminTopicRows([{title:'',focus:''}]);setAdminGuideText(DEFAULT_GUIDE_TEXT);setAdminGuideImage('');setAdminGuideImagePath('');setAssignmentTargetClasses(selectedCourse.classes);setNotice('Tugasan dan panduan pembentangan berjaya diterbitkan.');
    } catch(e) { setError(e instanceof Error ? e.message : 'Gagal menyimpan tugasan.'); } finally { setBusy(false); }
  };

  const startEditAssignment = async (assignment: Assignment) => {
    setError(''); setNotice('Memuatkan maklumat tugasan terkini...');
    setEditingAssignmentId(assignment.id);
    setExpandedAssignmentId(assignment.id);
    try {
      const freshSnap = await getDoc(doc(db, 'groupAssignments', assignment.id));
      const latest = freshSnap.exists() ? freshSnap.data() : assignment;
      const imageUrl = String(latest.guideImageUrl || latest.guideImageURL || latest.guideImage || latest.guideImageData || '');
      setEditAssignmentTitle(String(latest.title || assignment.title));
      setEditAssignmentTopics((latest.topics || assignment.topics).map((item: any) => typeof item === 'string' ? {title:item,focus:''} : {title:item.title,focus:item.focus || ''}));
      setEditAssignmentClasses([...(latest.classes || assignment.classes)]);
      setEditAssignmentMaxMembers(String(latest.maxMembers || assignment.maxMembers));
      setEditAssignmentGuideText(String(latest.guideText || DEFAULT_GUIDE_TEXT));
      setEditAssignmentGuideImage(imageUrl);
      setEditAssignmentGuideImagePath(String(latest.guideImagePath || ''));
      setEditGuidePreviewUrl(imageUrl);
      setPendingGuideFile(null);
      setNotice(imageUrl ? 'Infografik sedia ada berjaya dimuatkan.' : 'Tiada infografik tersimpan pada rekod tugasan ini.');
    } catch (err) {
      setError('Gagal mendapatkan data tugasan terkini: ' + (err instanceof Error ? err.message : String(err)));
      setEditAssignmentTitle(assignment.title);
      setEditAssignmentTopics(assignment.topics.map(item => typeof item === 'string' ? {title:item,focus:''} : {title:item.title,focus:item.focus || ''}));
      setEditAssignmentClasses([...assignment.classes]);
      setEditAssignmentMaxMembers(String(assignment.maxMembers));
      setEditAssignmentGuideText(assignment.guideText || DEFAULT_GUIDE_TEXT);
      setEditAssignmentGuideImage('');
      setEditAssignmentGuideImagePath('');
      setEditGuidePreviewUrl('');
    }
  };

  const saveAssignment = async (assignment: Assignment) => {
    setError(''); setNotice('');
    const topics = editAssignmentTopics.map(item=>({title:clean(item.title),focus:clean(item.focus)})).filter(item=>item.title);
    if (!clean(editAssignmentTitle) || topics.length===0 || editAssignmentClasses.length===0) {
      setError('Lengkapkan nama tugasan, sekurang-kurangnya satu tajuk dan sekurang-kurangnya satu kelas sasaran.');
      return;
    }
    const max=Math.max(2,Math.min(10,Number(editAssignmentMaxMembers)||5));
    const removedClasses=assignment.classes.filter(c=>!editAssignmentClasses.some(x=>key(x)===key(c)));
    const affected=registrations.filter(reg=>reg.assignmentId===assignment.id && removedClasses.some(c=>key(c)===key(reg.className)));
    if (affected.length && !window.confirm(`Kelas ${removedClasses.join(', ')} mempunyai ${affected.length} pendaftaran kumpulan. Kelas akan dikeluarkan daripada sasaran tugasan, tetapi rekod pendaftaran sedia ada dikekalkan. Teruskan?`)) return;
    setSavingAssignment(true);
    try {
      await updateDoc(doc(db,'groupAssignments',assignment.id),{
        title:clean(editAssignmentTitle), topics, classes:editAssignmentClasses,
        maxMembers:max, guideText:editAssignmentGuideText.trim(), guideImageUrl:editAssignmentGuideImage || '', guideImage:editAssignmentGuideImage || '', guideImageURL:editAssignmentGuideImage || '', guideImagePath:editAssignmentGuideImagePath || '', updatedAt:serverTimestamp()
      });
      setEditingAssignmentId('');
      setNotice('Maklumat tugasan berjaya dikemas kini.');
    } catch(e) { setError(e instanceof Error ? e.message : 'Gagal mengemas kini tugasan.'); }
    finally { setSavingAssignment(false); }
  };

  const saveAssignmentGuide = async (assignment: Assignment) => {
    setError(''); setNotice('');
    setSavingGuide(true);
    try {
      await updateDoc(doc(db, 'groupAssignments', assignment.id), {
        guideText: editAssignmentGuideText.trim(),
        guideImageUrl: editAssignmentGuideImage || '',
        guideImage: editAssignmentGuideImage || '',
        guideImageURL: editAssignmentGuideImage || '',
        guideImagePath: editAssignmentGuideImagePath || '',
        updatedAt: serverTimestamp()
      });
      const saved = await getDoc(doc(db, 'groupAssignments', assignment.id));
      const savedData = saved.data() || {};
      const savedImage = savedData.guideImageUrl || savedData.guideImageURL || savedData.guideImage || savedData.guideImageData || '';
      if (editAssignmentGuideImage && !savedImage) throw new Error('Teks panduan tersimpan tetapi pautan infografik tiada dalam rekod tugasan.');
      setNotice(savedImage ? 'Panduan dan infografik telah disahkan tersimpan.' : 'Teks panduan telah disimpan. Belum ada infografik dipilih.');
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setError('Panduan gagal disimpan: ' + message);
    } finally { setSavingGuide(false); }
  };

  const toggleAssignmentStatus = async (assignment: Assignment) => {
    setError(''); setNotice('');
    const next=!assignment.isOpen;
    if (!window.confirm(next ? `Buka semula tugasan "${assignment.title}" untuk kelas sasaran?` : `Tutup tugasan "${assignment.title}"? Pelajar tidak lagi boleh membuat pendaftaran baharu.`)) return;
    setBusy(true);
    try {
      await updateDoc(doc(db,'groupAssignments',assignment.id),{isOpen:next,updatedAt:serverTimestamp()});
      setNotice(next?'Tugasan berjaya dibuka semula.':'Tugasan berjaya ditutup. Pendaftaran sedia ada dikekalkan.');
    } catch(e) { setError(e instanceof Error ? e.message : 'Gagal mengubah status tugasan.'); }
    finally { setBusy(false); }
  };

  const deleteAssignment = async (assignment: Assignment) => {
    setError(''); setNotice('');
    const relatedRegistrations = registrations.filter(r => r.assignmentId === assignment.id);
    const count = relatedRegistrations.length;
    if (!window.confirm(`Padam tugasan "${assignment.title}" untuk kursus ${assignment.courseCode}? Tindakan ini akan memadam ${count} pendaftaran kumpulan yang berkaitan dan membuka semula tajuk-tajuk tersebut untuk dipilih. Tindakan ini tidak boleh dibuat asal.`)) return;
    setBusy(true);
    try {
      const lockSnap = await getDocs(query(collection(db, 'groupStudentLocks'), where('assignmentId', '==', assignment.id)));
      const refs = [
        ...relatedRegistrations.map(r => doc(db, 'groupRegistrations', r.id)),
        ...lockSnap.docs.map(d => d.ref),
        doc(db, 'groupAssignments', assignment.id),
      ];
      for (let i = 0; i < refs.length; i += 400) {
        const batch = writeBatch(db);
        refs.slice(i, i + 400).forEach(ref => batch.delete(ref));
        await batch.commit();
      }
      if (assignmentId === assignment.id) { setAssignmentId(''); setTopic(''); }
      if (expandedAssignmentId === assignment.id) setExpandedAssignmentId('');
      setNotice(`Tugasan "${assignment.title}" berjaya dipadam. ${count} pendaftaran kumpulan berkaitan turut dipadam.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memadam tugasan. Semak kebenaran Firestore.');
    } finally { setBusy(false); }
  };

  const startEditRegistration = (registration: Registration) => {
    setEditingRegistrationId(registration.id);
    setEditRegistrationTopic(registration.topic);
    setEditRegistrationClass(registration.className);
    setEditRegistrationMembers(registration.memberDetails?.length
      ? registration.memberDetails.map(member=>({name:member.name,registrationNo:member.registrationNo || ''}))
      : registration.members.map((name,index)=>({name,registrationNo:index===0?'':''})));
    setError(''); setNotice('');
  };

  const saveRegistration = async (registration: Registration) => {
    setError(''); setNotice('');
    const members=editRegistrationMembers.map(member=>({name:clean(member.name),registrationNo:clean(member.registrationNo)}));
    if (!editRegistrationTopic.trim() || !editRegistrationClass.trim() || members.length<2 || members.some(member=>!member.name || !member.registrationNo)) {
      setError('Lengkapkan tajuk, kelas, serta nama dan nombor pendaftaran setiap ahli.');
      return;
    }
    if (new Set(members.map(member=>key(member.name))).size!==members.length || new Set(members.map(member=>key(member.registrationNo))).size!==members.length) {
      setError('Nama dan nombor pendaftaran ahli tidak boleh berulang dalam kumpulan yang sama.');
      return;
    }
    setBusy(true);
    try {
      await updateDoc(doc(db,'groupRegistrations',registration.id),{
        topic:clean(editRegistrationTopic),
        className:clean(editRegistrationClass),
        leaderName:members[0].name,
        members:members.map(member=>member.name),
        memberDetails:members,
        updatedAt:serverTimestamp()
      });
      setEditingRegistrationId('');
      setNotice('Maklumat pendaftaran kumpulan berjaya dikemaskini.');
    } catch(e) {
      setError(e instanceof Error ? e.message : 'Gagal mengemaskini pendaftaran kumpulan. Semak kebenaran Firestore.');
    } finally { setBusy(false); }
  };

  const removeRegistration = async (registration: Registration) => {
    if (!window.confirm(`Padam pendaftaran kumpulan ${registration.topic} bagi kelas ${registration.className}? Tindakan ini akan membuka semula tajuk tersebut untuk dipilih.`)) return;
    setError(''); setNotice(''); setBusy(true);
    try {
      const batch=writeBatch(db);
      batch.delete(doc(db,'groupRegistrations',registration.id));
      batch.delete(doc(db,'groupStudentLocks',registration.assignmentId+'__'+registration.leaderUid));
      await batch.commit();
      if(editingRegistrationId===registration.id) setEditingRegistrationId('');
      setNotice('Pendaftaran kumpulan berjaya dipadam. Tajuk kini boleh dipilih semula.');
    } catch(e) {
      setError(e instanceof Error ? e.message : 'Gagal memadam pendaftaran kumpulan. Semak kebenaran Firestore.');
    } finally { setBusy(false); }
  };

  const register = async () => {
    setError('');setNotice('');
    if (!user || !profile || !className || !selectedAssignment || !topic) { setError('Sila lengkapkan pilihan kursus, tugasan dan tajuk. Pastikan kelas telah ditetapkan dalam profil.'); return; }
    const memberDetails=memberRows.map(row=>({name:clean(row.name),registrationNo:clean(row.registrationNo)}));
    if (memberDetails.some(row=>!row.name || !row.registrationNo)) { setError('Lengkapkan nama dan nombor pendaftaran bagi setiap ahli kumpulan.');return; }
    const allMembers=memberDetails.map(row=>row.name);
    const unique=allMembers.map(key);
    if (new Set(unique).size !== unique.length) { setError('Nama ahli kumpulan tidak boleh berulang.');return; }
    const uniqueNos=memberDetails.map(row=>key(row.registrationNo));
    if (new Set(uniqueNos).size !== uniqueNos.length) { setError('Nombor pendaftaran ahli kumpulan tidak boleh berulang.');return; }
    if (allMembers.length > selectedAssignment.maxMembers) { setError('Bilangan ahli melebihi had maksimum kumpulan.');return; }
    if (allMembers.length < 2) { setError('Masukkan sekurang-kurangnya seorang ahli selain ketua kumpulan.');return; }
    const regKey = [assignmentId,className,topic].join('|');
    let regHash = 2166136261;
    for (let i = 0; i < regKey.length; i++) { regHash ^= regKey.charCodeAt(i); regHash = Math.imul(regHash, 16777619); }
    const regId = 'reg_' + (regHash >>> 0).toString(36);
    setBusy(true);
    try {
      await runTransaction(db,async tx=>{
        const lockRef=doc(db,'groupStudentLocks',assignmentId+'__'+user.uid);
        const regRef=doc(db,'groupRegistrations',regId);
        const lock=await tx.get(lockRef);
        if(lock.exists()) throw new Error('Anda telah mendaftar kumpulan bagi tugasan ini. Satu kumpulan sahaja dibenarkan untuk setiap tugasan.');
        const taken=await tx.get(regRef);
        if(taken.exists()) throw new Error('Tajuk ini telah dipilih oleh kumpulan lain. Sila pilih tajuk yang masih tersedia.');
        tx.set(regRef,{courseId:selectedAssignment.courseId,courseCode:selectedAssignment.courseCode,courseName:selectedAssignment.courseName,assignmentId,assignmentTitle:selectedAssignment.title,className,topic,leaderName:memberDetails[0].name,leaderUid:user.uid,members:allMembers,memberDetails,createdAt:serverTimestamp()});
        tx.set(lockRef,{userId:user.uid,assignmentId,registrationId:regId,createdAt:serverTimestamp()});
      });
      setNotice('Pendaftaran kumpulan berjaya direkodkan.');setTopic('');setMemberRows([{name:profile?.displayName || user?.displayName || '',registrationNo:''}]);
    } catch(e) { setError(e instanceof Error ? e.message : 'Pendaftaran gagal.'); } finally { setBusy(false); }
  };

  return <div className="space-y-6">
    <header className="rounded-2xl bg-white border border-slate-200 p-6">
      <div className="flex items-center gap-2 text-[#9A7414] text-xs font-bold"><Users className="w-4 h-4"/> i-TEMU · PENDAFTARAN KUMPULAN</div>
      <h2 className="text-2xl font-bold text-slate-900 mt-2">Pemilihan Tajuk dan Pendaftaran Kumpulan</h2>
      <p className="text-sm text-slate-600 mt-2">Pilih tajuk bagi setiap tugasan. Tajuk yang telah diambil akan ditandakan mengikut kelas. Ahli kumpulan boleh berbeza bagi tugasan yang berlainan.</p>
      {!isAdmin && <p className="text-xs text-slate-500 mt-2">Kelas berdaftar: <b>{className || 'Belum ditetapkan'}</b></p>}
    </header>

    {isAdmin ? <div className="grid lg:grid-cols-2 gap-5">
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div><h3 className="font-bold text-slate-900">1. Pendaftaran Kursus (Sekali Sahaja)</h3><p className="text-xs text-slate-500 mt-1">Daftarkan setiap kursus sekali sahaja. Selepas disimpan, pilih kursus tersebut di bahagian Pengurusan Tugasan.</p></div>
        <input className="w-full border rounded-lg p-2.5 text-sm" placeholder="Kod kursus (contoh MPU31092)" value={adminCourseCode} onChange={e=>setAdminCourseCode(e.target.value)}/>
        <input className="w-full border rounded-lg p-2.5 text-sm" placeholder="Nama kursus" value={adminCourseName} onChange={e=>setAdminCourseName(e.target.value)}/>
        <input className="w-full border rounded-lg p-2.5 text-sm" placeholder="Kelas (pisahkan dengan koma)" value={adminClasses} onChange={e=>setAdminClasses(e.target.value)}/>
        <button disabled={busy} onClick={createCourse} className="px-4 py-2.5 rounded-lg bg-[#4C1D95] text-white text-sm font-semibold disabled:opacity-50"><Plus className="inline w-4 h-4 mr-1"/>Daftar Kursus</button>
        <div className="border-t pt-3 mt-2 space-y-2"><p className="text-xs font-semibold text-slate-700">Kursus yang telah didaftarkan ({courses.length})</p>{courses.length===0 ? <p className="text-xs text-slate-400">Belum ada kursus didaftarkan.</p> : courses.map(c=><div key={c.id} className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-3 text-xs space-y-2"><div><b>{c.code}</b> · {c.name}</div><label className="block text-slate-500">Kelas sasaran (asingkan dengan koma)</label><div className="flex flex-wrap gap-2"><input className="min-w-0 flex-1 border rounded-md px-2 py-1.5 text-xs" value={courseClassDrafts[c.id] ?? c.classes.join(', ')} onChange={e=>setCourseClassDrafts(prev=>({...prev,[c.id]:e.target.value}))}/><button type="button" disabled={busy || (courseClassDrafts[c.id] ?? c.classes.join(', '))===c.classes.join(', ')} onClick={()=>void updateCourseClasses(c)} className="rounded-md border border-purple-200 px-2 py-1.5 text-purple-800 hover:bg-purple-50 disabled:opacity-40">Simpan kelas</button><button type="button" disabled={busy} onClick={()=>void deleteCourse(c)} className="rounded-md border border-red-200 px-2 py-1.5 text-red-700 hover:bg-red-50 disabled:opacity-50">Padam</button></div></div>)}</div>
      </section>
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div><h3 className="font-bold text-slate-900">2. Pengurusan Tugasan Kursus</h3><p className="text-xs text-slate-500 mt-1">Satu kursus boleh mempunyai beberapa tugasan. Pilih kursus sedia ada; tidak perlu daftar kursus sekali lagi.</p></div>
        <select className="w-full border rounded-lg p-2.5 text-sm" value={courseId} onChange={e=>setCourseId(e.target.value)}><option value="">Pilih kursus</option>{courses.map(c=><option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}</select>
        {selectedCourse && <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2"><p className="text-xs font-semibold text-slate-700">Pilih kelas sasaran untuk tugasan ini</p><p className="text-xs text-slate-500">Tandakan satu atau lebih kelas. Tugasan dan senarai tajuk yang sama akan dipaparkan kepada kelas yang dipilih sahaja.</p>{selectedCourse.classes.map(cls=><label key={cls} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={assignmentTargetClasses.some(c=>key(c)===key(cls))} onChange={e=>setAssignmentTargetClasses(prev=>e.target.checked?[...prev.filter(c=>key(c)!==key(cls)),cls]:prev.filter(c=>key(c)!==key(cls)))}/><span>{cls}</span></label>)}</div>}
        <label className="block text-xs font-semibold text-slate-700">Nama tugasan <span className="text-red-600">*</span></label><input className="w-full border rounded-lg p-2.5 text-sm" placeholder="Contoh: Pembentangan Berkumpulan" value={adminAssignmentTitle} onChange={e=>setAdminAssignmentTitle(e.target.value)}/><p className="text-[11px] text-slate-500">Wajib diisi sebelum tugasan boleh diterbitkan.</p>
        <div className="space-y-3">
          <label className="block text-xs font-semibold text-slate-600">Senarai tajuk dan fokus perbincangan</label>
          {adminTopicRows.map((row,index)=><div key={index} className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2"><span className="text-xs font-bold text-slate-700">Tajuk {index+1}</span>{adminTopicRows.length>1 && <button type="button" onClick={()=>setAdminTopicRows(rows=>rows.filter((_,i)=>i!==index))} className="text-xs text-red-700 border border-red-200 rounded-md px-2 py-1 hover:bg-red-50">Buang kotak</button>}</div>
            <input className="w-full border rounded-lg p-2.5 text-sm bg-white" placeholder={`Masukkan tajuk pembentangan ${index+1}`} value={row.title} onChange={e=>setAdminTopicRows(rows=>rows.map((item,i)=>i===index?{...item,title:e.target.value}:item))}/>
            <textarea className="w-full border rounded-lg p-2.5 text-sm min-h-20 bg-white" placeholder="Fokus perbincangan (pilihan — boleh dikosongkan)" value={row.focus} onChange={e=>setAdminTopicRows(rows=>rows.map((item,i)=>i===index?{...item,focus:e.target.value}:item))}/>
          </div>)}
          <button type="button" onClick={()=>setAdminTopicRows(rows=>[...rows,{title:'',focus:''}])} className="px-3 py-2 rounded-lg border border-purple-200 text-[#4C1D95] text-sm font-semibold hover:bg-purple-50"><Plus className="inline w-4 h-4 mr-1"/>Tambah kotak tajuk</button>
          <p className="text-xs text-slate-500">Setiap tajuk dimasukkan dalam kotak berasingan. Fokus perbincangan tidak wajib dan boleh dikosongkan. Pentadbir boleh menambah atau membuang kotak sebelum menerbitkan tugasan.</p>
        </div>
        <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3 space-y-2">
          <p className="text-sm font-bold text-slate-800">Panduan Penghasilan Slaid</p>
          <p className="text-xs text-slate-600">Panduan ini akan dipaparkan kepada pelajar apabila mereka memilih tugasan.</p>
          <textarea className="w-full min-h-36 border rounded-lg p-2.5 text-sm bg-white" value={adminGuideText} onChange={e=>setAdminGuideText(e.target.value)} />
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700"><ImageIcon className="w-4 h-4"/> Tambah infografik panduan (pilihan)</label>
          <input type="file" accept="image/*" className="block w-full text-xs" onChange={async e=>{const input=e.currentTarget;const file=input.files?.[0];if(!file)return;setUploadingGuide(true);setError('');setNotice('Memuat naik infografik...');try{const uploaded=await uploadMediaToStorage(file,'itemu');setAdminGuideImage(uploaded.url);setAdminGuideImagePath(uploaded.storagePath);setNotice('Infografik berjaya dimuat naik. Tekan Terbitkan Tugasan untuk menyimpannya.');}catch(err){setError(err instanceof Error?err.message:'Infografik gagal dimuat naik.');setNotice('');}finally{setUploadingGuide(false);input.value='';}}}/>
          {adminGuideImage && <div className="space-y-2"><img src={adminGuideImage} alt="Pratonton infografik panduan" className="w-full max-h-64 object-contain rounded-lg border bg-white"/><button type="button" onClick={()=>{setAdminGuideImage('');setAdminGuideImagePath('');}} className="text-xs text-red-700 underline">Buang infografik</button></div>}
        </div>
        <label className="text-xs text-slate-600">Maksimum ahli setiap kumpulan</label>
        <input type="number" min="2" max="10" className="w-24 border rounded-lg p-2" value={maxMembers} onChange={e=>setMaxMembers(e.target.value)}/>
        <button disabled={busy} onClick={createAssignment} className="px-4 py-2.5 rounded-lg bg-[#4C1D95] text-white text-sm font-semibold disabled:opacity-50"><Plus className="inline w-4 h-4 mr-1"/>Terbitkan Tugasan</button>
        <div className="border-t pt-3 mt-2 space-y-2"><p className="text-xs font-semibold text-slate-700">Tugasan yang telah diterbitkan {courseId ? 'untuk kursus ini' : ''}</p>{assignments.filter(a=>!courseId || a.courseId===courseId).length===0 ? <p className="text-xs text-slate-400">Belum ada tugasan diterbitkan. Pilih kursus dan tambah tugasan di atas.</p> : assignments.filter(a=>!courseId || a.courseId===courseId).map(a=><div key={a.id} className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-3 text-xs space-y-2"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><b>{a.title}</b><p className="text-slate-500 mt-1">{a.courseCode} · {a.topics.length} tajuk · Kelas: {a.classes.join(', ')}</p></div><div className="flex flex-wrap shrink-0 gap-2"><button type="button" disabled={busy} onClick={()=>void toggleAssignmentStatus(a)} className={`rounded-md border px-2 py-1.5 ${a.isOpen?'border-amber-300 text-amber-800 hover:bg-amber-50':'border-green-300 text-green-800 hover:bg-green-50'} disabled:opacity-50`}>{a.isOpen?'Tutup tugasan':'Buka semula'}</button><button type="button" onClick={()=>setExpandedAssignmentId(expandedAssignmentId===a.id?'':a.id)} className="rounded-md border border-slate-300 px-2 py-1.5 text-slate-700 hover:bg-white">{expandedAssignmentId===a.id?'Tutup isi':'Lihat isi'}</button><button type="button" disabled={busy} onClick={()=>startEditAssignment(a)} className="rounded-md border border-purple-200 px-2 py-1.5 text-purple-800 hover:bg-purple-50 disabled:opacity-50">Kemaskini</button><button type="button" disabled={busy} onClick={()=>void deleteAssignment(a)} className="rounded-md border border-red-200 px-2 py-1.5 text-red-700 hover:bg-red-50 disabled:opacity-50">Padam</button></div></div>{expandedAssignmentId===a.id && <div className="border-t pt-2 space-y-2"><p><b>Kursus:</b> {a.courseCode} – {a.courseName}</p><p><b>Kelas sasaran:</b> {a.classes.join(', ')}</p><p><b>Maksimum ahli kumpulan:</b> {a.maxMembers}</p><p><b>Status:</b> {a.isOpen?'Diterbitkan / dibuka':'Ditutup'}</p>{editingAssignmentId===a.id ? <div className="rounded-lg border border-purple-200 bg-white p-3 space-y-3"><p className="font-bold text-purple-900">Kemaskini tugasan</p><label className="block font-semibold">Nama tugasan</label><input className="w-full border rounded-lg p-2" value={editAssignmentTitle} onChange={e=>setEditAssignmentTitle(e.target.value)}/><div className="space-y-2"><p className="font-semibold">Kelas sasaran</p>{Array.from(new Set(courses.filter(c=>key(c.code)===key(a.courseCode) && key(c.name)===key(a.courseName)).flatMap(c=>c.classes))).map(cls=><label key={cls} className="flex items-center gap-2"><input type="checkbox" checked={editAssignmentClasses.some(c=>key(c)===key(cls))} onChange={e=>setEditAssignmentClasses(prev=>e.target.checked?[...prev.filter(c=>key(c)!==key(cls)),cls]:prev.filter(c=>key(c)!==key(cls)))}/>{cls}</label>)}</div><label className="block font-semibold">Maksimum ahli kumpulan</label><input type="number" min="2" max="10" className="w-24 border rounded-lg p-2" value={editAssignmentMaxMembers} onChange={e=>setEditAssignmentMaxMembers(e.target.value)}/><div className="rounded-lg border border-blue-200 bg-blue-50/60 p-3 space-y-2"><p className="font-bold text-slate-800">Panduan Penghasilan Slaid</p><textarea className="w-full min-h-36 border rounded-lg p-2 text-sm bg-white" value={editAssignmentGuideText} onChange={e=>setEditAssignmentGuideText(e.target.value)}/><label className="flex items-center gap-2 text-xs font-semibold"><ImageIcon className="w-4 h-4"/> Infografik panduan (pilihan)</label><input type="file" accept="image/*" className="block w-full text-xs" onChange={e=>{const input=e.currentTarget;const file=input.files?.[0];if(!file)return;setError('');setNotice('');if(!['image/jpeg','image/png','image/webp','image/gif'].includes(file.type)){setError('Format imej tidak disokong. Gunakan JPG, PNG, WEBP atau GIF.');input.value='';return;}setPendingGuideFile(file);setEditGuidePreviewUrl(URL.createObjectURL(file));setEditAssignmentGuideImage('');setEditAssignmentGuideImagePath('');setNotice('Pratonton tersedia. Tekan Muat naik & simpan infografik untuk menyimpan fail ini.');input.value='';}}/>{editGuidePreviewUrl&&<div className="space-y-2"><img src={editGuidePreviewUrl} alt="Pratonton infografik panduan" className="w-full max-h-64 object-contain rounded-lg border bg-white"/><button type="button" onClick={()=>{setPendingGuideFile(null);setEditAssignmentGuideImage('');setEditAssignmentGuideImagePath('');setEditGuidePreviewUrl('');}} className="text-xs text-red-700 underline">Buang / pilih semula infografik</button></div>}<div className="flex flex-wrap items-center gap-2 pt-2"><button type="button" disabled={savingGuide || uploadingGuide || !pendingGuideFile} onClick={async()=>{if(!pendingGuideFile)return;setUploadingGuide(true);setError('');setNotice('Sedang memuat naik infografik...');try{setGuideUploadProgress(0);const uploaded=await uploadMediaToStorage(pendingGuideFile,'itemu',setGuideUploadProgress);setNotice('Fail berjaya dimuat naik. Sedang menyimpan pautan tugasan...');await updateDoc(doc(db,'groupAssignments',a.id),{guideText:editAssignmentGuideText.trim(),guideImageUrl:uploaded.url,guideImage:uploaded.url,guideImageURL:uploaded.url,guideImagePath:uploaded.storagePath,updatedAt:serverTimestamp()});const verify=await getDoc(doc(db,'groupAssignments',a.id));const data=verify.data()||{};const verifiedUrl=data.guideImageUrl||data.guideImageURL||data.guideImage||'';if(verifiedUrl!==uploaded.url)throw new Error('Pautan imej tidak dapat disahkan dalam rekod tugasan.');setEditAssignmentGuideImage(uploaded.url);setEditAssignmentGuideImagePath(uploaded.storagePath);setEditGuidePreviewUrl(uploaded.url);setPendingGuideFile(null);setNotice('Berjaya! Infografik telah dimuat naik dan disimpan pada tugasan.');}catch(err){setError('Gagal menyimpan infografik: '+(err instanceof Error?err.message:String(err)));setNotice('');}finally{setUploadingGuide(false);setGuideUploadProgress(0);}}} className="rounded-md bg-blue-700 text-white px-4 py-2 text-sm font-semibold disabled:opacity-50">{uploadingGuide ? `Memuat naik ${guideUploadProgress}%...` : 'Muat naik & simpan infografik'}</button><button type="button" disabled={savingGuide || uploadingGuide} onClick={()=>void saveAssignmentGuide(a)} className="rounded-md border px-4 py-2 text-sm font-semibold disabled:opacity-50">{savingGuide ? 'Menyimpan...' : 'Simpan teks panduan'}</button></div><span className="text-xs text-slate-600">Pilih fail, semak pratonton, kemudian tekan Muat naik & simpan infografik.</span></div><div className="space-y-2"><p className="font-semibold">Tajuk dan fokus perbincangan</p>{editAssignmentTopics.map((row,index)=><div key={index} className="rounded-lg border p-2 space-y-2"><div className="flex justify-between items-center"><b>Tajuk {index+1}</b><button type="button" onClick={()=>setEditAssignmentTopics(rows=>rows.filter((_,i)=>i!==index))} className="text-red-700">Buang</button></div><input className="w-full border rounded p-2" placeholder="Tajuk pembentangan" value={row.title} onChange={e=>setEditAssignmentTopics(rows=>rows.map((item,i)=>i===index?{...item,title:e.target.value}:item))}/><textarea className="w-full border rounded p-2" placeholder="Fokus perbincangan (pilihan)" value={row.focus} onChange={e=>setEditAssignmentTopics(rows=>rows.map((item,i)=>i===index?{...item,focus:e.target.value}:item))}/></div>)}<button type="button" onClick={()=>setEditAssignmentTopics(rows=>[...rows,{title:'',focus:''}])} className="border border-purple-200 text-purple-800 rounded px-3 py-2">+ Tambah kotak tajuk</button></div>{error && <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-2 text-xs text-red-800 break-words">{error}</p>}{notice && <p role="status" className="rounded-md border border-emerald-300 bg-emerald-50 p-2 text-xs text-emerald-800">{notice}</p>}<div className="flex gap-2"><button type="button" disabled={savingAssignment} onClick={()=>void saveAssignment(a)} className="rounded-md bg-purple-800 text-white px-3 py-2 disabled:opacity-50">{savingAssignment ? 'Menyimpan...' : 'Simpan kemaskini'}</button><button type="button" onClick={()=>setEditingAssignmentId('')} className="rounded-md border px-3 py-2">Batal</button></div></div> : <><p className="font-semibold">Senarai tajuk dan fokus perbincangan</p>{a.topics.map((item,i)=>{const t=typeof item==='string'?{title:item,focus:''}:item;return <div key={i} className="rounded-md border bg-white p-2"><p><b>{i+1}. {t.title}</b></p>{t.focus&&<p className="text-slate-600 mt-1"><b>Fokus:</b> {t.focus}</p>}</div>})}</>}</div>}</div>)}</div>
      </section>
    </div> : <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <h3 className="font-bold text-slate-900">Daftar kumpulan tugasan</h3>
      <div className="grid md:grid-cols-2 gap-3">
        <select className="border rounded-lg p-2.5 text-sm" value={courseId} onChange={e=>{setCourseId(e.target.value);setAssignmentId('');setTopic('')}}><option value="">Pilih kursus</option>{courses.filter(c=>c.active && c.classes.some(cn=>key(cn)===key(className))).map(c=><option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}</select>
        <select className="border rounded-lg p-2.5 text-sm" value={assignmentId} onChange={e=>{setAssignmentId(e.target.value);setTopic('')}}><option value="">Pilih tugasan</option>{visibleAssignments.map(a=><option key={a.id} value={a.id}>{a.title}</option>)}</select>
      </div>
      {courses.filter(c=>c.active && c.classes.some(cn=>key(cn)===key(className))).length===0 && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">Belum ada kursus yang ditetapkan untuk kelas {className || 'anda'}. Semak pilihan “Kelas saya” di bahagian bawah menu sebelah kiri. Jika kelas sudah betul, minta admin semak kelas sasaran pada kursus.</p>}
      {courseId && visibleAssignments.length===0 && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">Belum ada tugasan yang diterbitkan untuk kursus dan kelas ini.</p>}
      {selectedAssignment && <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 flex flex-wrap items-center justify-between gap-3"><div><p className="font-bold text-slate-800">Panduan Penghasilan Slaid</p><p className="text-xs text-slate-600">Rujuk panduan sebelum menyediakan slaid pembentangan.</p></div><button type="button" onClick={async()=>{setStudentGuideLoading(true);setStudentGuideError('');setStudentGuideImageUrl('');setStudentGuideText('');try{const snap=await getDoc(doc(db,'groupAssignments',selectedAssignment.id));const data=snap.data()||{};setStudentGuideImageUrl(data.guideImageUrl||data.guideImageURL||data.guideImage||data.guideImageData||'');setStudentGuideText(data.guideText||DEFAULT_GUIDE_TEXT);setGuideOpen(true);}catch(err){setStudentGuideError(err instanceof Error?err.message:String(err));}finally{setStudentGuideLoading(false);}}} disabled={studentGuideLoading} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-bold text-white hover:bg-blue-800 disabled:opacity-50">{studentGuideLoading?'Memuatkan...':'Lihat Panduan'}</button></div>}
      {guideOpen && selectedAssignment && <div className="fixed inset-0 z-50 bg-slate-950/70 p-3 sm:p-6 flex items-center justify-center" role="dialog" aria-modal="true" aria-label="Panduan Penghasilan Slaid"><div className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white shadow-2xl"><div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b bg-white p-4"><div><h3 className="font-bold text-slate-900">Panduan Penghasilan Slaid</h3><p className="text-xs text-slate-500">{selectedAssignment.courseCode} · {selectedAssignment.title}</p></div><button type="button" onClick={()=>setGuideOpen(false)} className="rounded-lg border px-3 py-2 text-sm font-semibold">Tutup</button></div><div className="space-y-4 p-4 sm:p-6">{studentGuideImageUrl ? <img src={studentGuideImageUrl} alt="Infografik Panduan Penghasilan Slaid" className="w-full h-auto rounded-lg border" onError={()=>setStudentGuideError('Pautan infografik wujud tetapi imej tidak dapat dimuatkan. Semak akses Firebase Storage.')}/> : <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">Infografik belum disimpan pada tugasan ini. Sila maklumkan kepada pensyarah.</p>}{studentGuideError && <p className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">{studentGuideError}</p>}<div className="whitespace-pre-line text-sm leading-relaxed text-slate-800">{studentGuideText || selectedAssignment.guideText || DEFAULT_GUIDE_TEXT}</div></div></div></div>}
      {selectedAssignment && <div className="grid sm:grid-cols-2 gap-3">{topicItems.map(item=>{
        const taken=takenTopics.some(x=>key(x)===key(item.title));
        return <button key={item.title} disabled={taken} onClick={()=>setTopic(item.title)} className={'text-left rounded-lg border p-4 text-sm '+(topic===item.title?'border-[#4C1D95] bg-purple-50':'border-slate-200')+(taken?' opacity-50 cursor-not-allowed':'')}>
          <span className="block text-xs font-bold text-[#9A7414] mb-1">TAJUK PEMBENTANGAN</span>
          <span className="font-semibold">{item.title}</span>
          {item.focus && <><span className="block border-t border-slate-200 my-3"></span><span className="block text-xs font-bold text-slate-700 mb-1">FOKUS PERBINCANGAN</span><span className="block text-sm text-slate-600 leading-relaxed">{item.focus}</span></>}
          <span className="block text-xs mt-3 font-semibold">{taken?'Telah dipilih':'Masih tersedia'}</span>
        </button>;
      })}</div>}
      {topic && <div className="border-t pt-4 space-y-3">
        <div className="rounded-lg bg-purple-50 border border-purple-100 p-3 space-y-2">
          <div className="text-sm font-semibold text-[#4C1D95]">Tajuk dipilih: {topic}</div>
          {selectedTopic?.focus && <div className="text-sm text-slate-700"><b>Fokus perbincangan:</b><p className="mt-1 leading-relaxed">{selectedTopic.focus}</p></div>}
        </div>
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2"><p className="text-sm font-semibold text-slate-800">Maklumat ahli kumpulan</p><span className="text-xs text-slate-500">{memberRows.length}/{selectedAssignment?.maxMembers || 0} orang</span></div>
          {memberRows.map((row,index)=><div key={index} className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
            <div className="flex items-center justify-between"><span className="text-xs font-bold text-slate-700">{index===0?'Ketua kumpulan':`Ahli kumpulan ${index}`}</span>{index>0&&<button type="button" onClick={()=>setMemberRows(rows=>rows.filter((_,i)=>i!==index))} className="text-xs text-red-700 border border-red-200 rounded-md px-2 py-1">Buang</button>}</div>
            <input className="w-full border rounded-lg p-2.5 text-sm bg-white" placeholder="Nama penuh seperti dalam rekod rasmi" value={row.name} onChange={e=>setMemberRows(rows=>rows.map((item,i)=>i===index?{...item,name:e.target.value}:item))}/>
            <input className="w-full border rounded-lg p-2.5 text-sm bg-white" placeholder="Nombor pendaftaran pelajar" value={row.registrationNo} onChange={e=>setMemberRows(rows=>rows.map((item,i)=>i===index?{...item,registrationNo:e.target.value}:item))}/>
          </div>)}
          <button type="button" disabled={memberRows.length >= (selectedAssignment?.maxMembers || 5)} onClick={()=>setMemberRows(rows=>[...rows,{name:'',registrationNo:''}])} className="rounded-lg border border-purple-200 px-3 py-2 text-sm font-semibold text-[#4C1D95] disabled:opacity-40">+ Tambah ahli kumpulan</button>
        </div>
        <p className="text-xs text-slate-500">Maksimum {selectedAssignment?.maxMembers} orang termasuk ketua. Lengkapkan nama dan nombor pendaftaran setiap ahli. Ketua kumpulan hanya boleh menghantar satu pendaftaran bagi tugasan ini.</p>
        <button disabled={busy} onClick={register} className="px-5 py-2.5 rounded-lg bg-[#4C1D95] text-white text-sm font-bold disabled:opacity-50">{busy?'Sedang mendaftar...':'Hantar Pendaftaran Kumpulan'}</button>
      </div>}
    </section>}

    {error && <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-sm text-red-700">{error}</div>}
    {notice && <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-700">{notice}</div>}

    <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h3 className="font-bold text-slate-900">Senarai Pendaftaran Kumpulan</h3><p className="text-xs text-slate-500 mt-1">{isAdmin?'Paparan pentadbir — semua kelas':'Pendaftaran dalam kelas anda sahaja'}</p></div>
        {isAdmin && <div className="flex flex-wrap gap-2">
          <button onClick={()=>downloadExcel(filteredRows)} className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-700 text-white text-xs font-bold"><FileSpreadsheet className="w-4 h-4"/>Muat Turun Excel</button>
          <button onClick={()=>downloadPdf(filteredRows,'Laporan Pendaftaran Kumpulan M-IQ')} className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-[#0A1128] text-white text-xs font-bold"><FileText className="w-4 h-4"/>Muat Turun PDF</button>
        </div>}
      </div>
      {isAdmin && <div className="grid sm:grid-cols-3 gap-2">
        <select className="border rounded-lg p-2 text-xs" value={filterCourse} onChange={e=>{setFilterCourse(e.target.value);setFilterAssignment('all')}}><option value="all">Semua kursus</option>{courses.map(c=><option key={c.id} value={c.id}>{c.code} · {c.name}</option>)}</select>
        <select className="border rounded-lg p-2 text-xs" value={filterAssignment} onChange={e=>setFilterAssignment(e.target.value)}><option value="all">Semua tugasan</option>{assignments.filter(a=>filterCourse==='all'||a.courseId===filterCourse).map(a=><option key={a.id} value={a.id}>{a.title}</option>)}</select>
        <select className="border rounded-lg p-2 text-xs" value={filterClass} onChange={e=>setFilterClass(e.target.value)}><option value="all">Semua kelas</option>{Array.from(new Set(registrations.map(r=>r.className))).sort().map(c=><option key={c} value={c}>{c}</option>)}</select>
      </div>}
      {filteredRows.length===0 ? <p className="text-sm text-slate-500 py-6 text-center">Belum ada pendaftaran direkodkan.</p> :
        <div className="overflow-x-auto"><table className="w-full text-xs text-left"><thead><tr className="bg-slate-50 text-slate-600"><th className="p-2">Kursus / Tugasan</th><th className="p-2">Kelas</th><th className="p-2">Tajuk</th><th className="p-2">Ketua & Ahli Kumpulan</th><th className="p-2">Tarikh</th>{isAdmin&&<th className="p-2">Tindakan</th>}</tr></thead><tbody>{filteredRows.map(r=><Fragment key={r.id}><tr className="border-t align-top"><td className="p-2">{r.courseCode} · {r.courseName}<br/><b>{r.assignmentTitle}</b></td><td className="p-2">{r.className}</td><td className="p-2">{r.topic}</td><td className="p-2">{(r.memberDetails?.length?r.memberDetails:r.members.map(name=>({name,registrationNo:''}))).map((m,i)=><div key={m.name+i}>{i===0?'Ketua: ':'• '}{m.name}{m.registrationNo?` · ${m.registrationNo}`:''}</div>)}</td><td className="p-2 whitespace-nowrap">{dateText(r.createdAt)}</td>{isAdmin&&<td className="p-2"><div className="flex flex-wrap gap-1"><button type="button" disabled={busy} onClick={()=>editingRegistrationId===r.id?setEditingRegistrationId(''):startEditRegistration(r)} className="rounded-md border border-purple-200 px-2 py-1 text-purple-800 hover:bg-purple-50 disabled:opacity-50">{editingRegistrationId===r.id?'Tutup':'Edit'}</button><button type="button" disabled={busy} onClick={()=>void removeRegistration(r)} className="rounded-md border border-red-200 px-2 py-1 text-red-700 hover:bg-red-50 disabled:opacity-50">Padam</button></div></td>}</tr>{isAdmin&&editingRegistrationId===r.id&&<tr><td colSpan={6} className="p-3 bg-purple-50"><div className="space-y-3"><p className="font-bold text-purple-900">Kemaskini pendaftaran kumpulan</p><label className="block text-xs font-semibold">Tajuk dipilih</label><input className="w-full border rounded-lg p-2" value={editRegistrationTopic} onChange={e=>setEditRegistrationTopic(e.target.value)}/><label className="block text-xs font-semibold">Kelas</label><input className="w-full border rounded-lg p-2" value={editRegistrationClass} onChange={e=>setEditRegistrationClass(e.target.value)}/><div className="space-y-2"><p className="text-xs font-semibold">Ahli kumpulan</p>{editRegistrationMembers.map((member,index)=><div key={index} className="grid sm:grid-cols-2 gap-2 rounded-lg border bg-white p-2"><input className="border rounded-lg p-2" placeholder="Nama penuh" value={member.name} onChange={e=>setEditRegistrationMembers(rows=>rows.map((item,i)=>i===index?{...item,name:e.target.value}:item))}/><div className="flex gap-2"><input className="min-w-0 flex-1 border rounded-lg p-2" placeholder="No. pendaftaran" value={member.registrationNo} onChange={e=>setEditRegistrationMembers(rows=>rows.map((item,i)=>i===index?{...item,registrationNo:e.target.value}:item))}/><button type="button" onClick={()=>setEditRegistrationMembers(rows=>rows.filter((_,i)=>i!==index))} className="text-xs text-red-700 border border-red-200 rounded-md px-2">Buang</button></div></div>)}<button type="button" onClick={()=>setEditRegistrationMembers(rows=>[...rows,{name:'',registrationNo:''}])} className="text-xs border border-purple-200 text-purple-800 rounded-md px-3 py-2">+ Tambah ahli</button></div><div className="flex gap-2"><button type="button" disabled={busy} onClick={()=>void saveRegistration(r)} className="rounded-lg bg-purple-800 text-white px-4 py-2 text-xs font-bold disabled:opacity-50">{busy?'Menyimpan...':'Simpan perubahan'}</button><button type="button" onClick={()=>setEditingRegistrationId('')} className="rounded-lg border px-4 py-2 text-xs">Batal</button></div></div></td></tr>}</Fragment>)}</tbody></table></div>}
    </section>
  </div>;
}
