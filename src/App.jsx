import React, { useState, useEffect, useRef } from 'react';
import * as XLSX from 'xlsx';
import { Monitor, LogOut, CheckCircle, XCircle, X, AlertTriangle, ChevronLeft, ChevronRight, HelpCircle, BookOpen, PlusCircle, Trash2, ClipboardList, LayoutDashboard, Users, UserCog, Book, FileSpreadsheet, Activity, Download, Timer, BarChart, RefreshCcw, Edit, ArrowLeft, Info, Award, ThumbsUp, Flame, PlayCircle, Eye, ShieldAlert, Maximize2 } from 'lucide-react';
import { supabase } from './supabaseClient';
import logoSekolah from './assets/logo.png';

// =========================================================================
// --- HELPER KOMPRESI GAMBAR OTOMATIS (CEGAH LAYAR HITAM / OOM DI HP) ---
// =========================================================================
const compressImageFile = (file, maxWidth = 1024, quality = 0.8) => {
  return new Promise((resolve) => {
    if (!file || !file.type.startsWith('image/')) {
      resolve(file);
      return;
    }
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => {
            if (blob && blob.size < file.size) {
              resolve(new File([blob], file.name.replace(/\.[^.]+$/, '.jpg'), { type: 'image/jpeg' }));
            } else {
              resolve(file);
            }
          },
          'image/jpeg',
          quality
        );
      };
      img.onerror = () => resolve(file);
      img.src = event.target.result;
    };
    reader.onerror = () => resolve(file);
    reader.readAsDataURL(file);
  });
};

// =========================================================================
// --- HELPER AMBIL SEMUA BARIS JAWABAN (BEBAS BATAS 1.000 BARIS SUPABASE) ---
// =========================================================================
const fetchAllJawabanWithDetails = async () => {
  const pageSize = 1000;
  let allRows = [];
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from('jawaban_siswa')
      .select(`id, siswa_id, soal_id, jawaban_dipilih, users (id, nisn_nip, nama_lengkap, kelas), soal (id, paket_id, kunci_jawaban, bobot_nilai, mapel_id, mata_pelajaran(nama_mapel))`)
      .order('id', { ascending: true })
      .range(from, from + pageSize - 1);

    if (error) {
      console.error("Gagal mengambil jawaban:", error.message);
      break;
    }
    if (!data || data.length === 0) break;

    allRows = allRows.concat(data);
    if (data.length < pageSize) break;
    from += pageSize;
  }

  return allRows;
};

// =========================================================================
// --- ERROR BOUNDARY ANTI-LAYAR HITAM PADA HALAMAN UJIAN ---
// =========================================================================
class ExamErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMsg: '' };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, errorMsg: error?.message || 'Terjadi gangguan tampilan soal.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="max-w-lg mx-auto mt-12 p-6 bg-white rounded-2xl shadow-lg border-t-4 border-blue-600 text-center space-y-4">
          <AlertTriangle className="w-16 h-16 text-blue-500 mx-auto" />
          <h2 className="text-xl font-black text-gray-800">Tampilan Butir Soal Terganggu</h2>
          <p className="text-sm text-gray-600">
            Jawaban Anda sebelumnya tetap tersimpan aman. Silakan muat ulang soal atau langsung kumpulkan ujian Anda.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              onClick={() => {
                this.setState({ hasError: false, errorMsg: '' });
                if (this.props.onRecover) this.props.onRecover();
              }}
              className="bg-blue-600 text-white px-5 py-2.5 rounded-xl font-bold text-sm hover:bg-blue-700"
            >
              Kembali ke Soal #1
            </button>
            {this.props.onForceSubmit && (
              <button
                onClick={() => {
                  this.setState({ hasError: false, errorMsg: '' });
                  this.props.onForceSubmit();
                }}
                className="bg-emerald-600 text-white px-5 py-2.5 rounded-xl font-bold text-sm hover:bg-emerald-700"
              >
                Kumpulkan Ujian Sekarang
              </button>
            )}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// =========================================================================
// --- DASHBOARD TERPADU (ADMIN, GURU, & PENGAWAS) ---
// =========================================================================
const DashboardView = ({ currentUser }) => {
  const isAdmin = currentUser?.role === 'admin' || currentUser?.role === 'proktor';
  const isGuru = currentUser?.role === 'guru';

  const [activeTab, setActiveTab] = useState(isAdmin ? 'ruangan' : (isGuru ? 'soal' : 'monitoring'));

  // --- STATE DATA ---
  const [semuaRuangan, setSemuaRuangan] = useState([]);
  const [daftarGuru, setDaftarGuru] = useState([]);
  const [daftarSiswa, setDaftarSiswa] = useState([]);
  const [daftarMapel, setDaftarMapel] = useState([]);
  const [daftarPaket, setDaftarPaket] = useState([]);
  const [daftarSoal, setDaftarSoal] = useState([]);
  const [rekapNilai, setRekapNilai] = useState([]);
  const [analisisSoal, setAnalisisSoal] = useState([]);
  
  // STATE DETAIL JAWABAN SISWA
  const [detailJawabanModal, setDetailJawabanModal] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // STATE MONITORING
  const [logPelanggaran, setLogPelanggaran] = useState([]);
  const [aktivitasSiswa, setAktivitasSiswa] = useState([]);
  
  const [loading, setLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);

  // --- VIEW & SELEKSI MASSAL UNTUK BANK SOAL ---
  const [viewPaket, setViewPaket] = useState('list');
  const [selectedPaket, setSelectedPaket] = useState(null);
  const [selectedSoalIds, setSelectedSoalIds] = useState([]);

  // --- STATE FORM ---
  const [formRuangan, setFormRuangan] = useState({ nama: '' });
  const [formUser, setFormUser] = useState({ nisn: '', nama: '', role: 'guru' });
  const [formSiswa, setFormSiswa] = useState({ nisn: '', nama: '', kelas: '' });
  const [formMapel, setFormMapel] = useState({ nama: '' });
  const [formPaket, setFormPaket] = useState({ mapel_id: '', kelas_jurusan: '' });
  const [formSoal, setFormSoal] = useState({ teks: '', a: '', b: '', c: '', d: '', e: '', kunci: 'A', bobot: 10, status: 'publish' });
  const [selectedImage, setSelectedImage] = useState(null);
  const [editingSoalId, setEditingSoalId] = useState(null);

  // --- FILTER ---
  const [filterKelasNilai, setFilterKelasNilai] = useState('');
  const [filterMapelNilai, setFilterMapelNilai] = useState('');
  const [filterKelasSiswa, setFilterKelasSiswa] = useState('');

  useEffect(() => {
    setSelectedSoalIds([]);
    setDetailJawabanModal(null);
    fetchData(true);
  }, [activeTab]);

  const fetchData = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    
    if (activeTab === 'ruangan' || activeTab === 'user') {
      const { data: dRuangan } = await supabase.from('ruangan').select(`*, sesi_ujian (id, token_ujian, status, pengawas_id, mapel_id, paket_id, durasi_menit)`);
      const { data: dGuru } = await supabase.from('users').select('*').in('role', ['guru', 'pengawas', 'admin']);
      if (dRuangan) setSemuaRuangan(dRuangan);
      if (dGuru) setDaftarGuru(dGuru);
    }

    const { data: dMapel } = await supabase.from('mata_pelajaran').select('*');
    if (dMapel) setDaftarMapel(dMapel);

    if (activeTab === 'siswa' || activeTab === 'soal') {
      const { data } = await supabase.from('users').select('*').eq('role', 'siswa').limit(5000);
      if (data) setDaftarSiswa(data);
    }

    if (activeTab === 'soal' || activeTab === 'ruangan') {
      const { data: dPaket } = await supabase.from('paket_ujian').select('*, mata_pelajaran(nama_mapel)').order('id', { ascending: false });
      const { data: dSoal, error: errSoal } = await supabase
        .from('soal')
        .select('id, paket_id, teks_pertanyaan, gambar_url, opsi_a, opsi_b, opsi_c, opsi_d, opsi_e, kunci_jawaban, bobot_nilai, status')
        .order('id', { ascending: false })
        .limit(10000);
      if (errSoal) alert("Penyebab Soal Kosong: " + errSoal.message);
      if (dPaket) setDaftarPaket(dPaket);
      if (dSoal) setDaftarSoal(dSoal);
    }

    if (activeTab === 'nilai') {
      const data = await fetchAllJawabanWithDetails();

      if (data) {
        const grupSiswa = {};
        data.forEach(item => {
          if (!item.users || !item.soal) return;
          const mapelNama = item.soal.mata_pelajaran?.nama_mapel || 'Tanpa Mapel';
          const key = `${item.users.id}_${item.soal.mapel_id}`;
          if (!grupSiswa[key]) {
            grupSiswa[key] = {
              siswa_id: item.users.id,
              nisn: item.users.nisn_nip,
              nama: item.users.nama_lengkap,
              kelas: item.users.kelas,
              mapel_id: item.soal.mapel_id,
              paket_id: item.soal.paket_id,
              mapel: mapelNama,
              nilai: 0,
              jawabanMap: {}
            };
          }
          if (!grupSiswa[key].paket_id && item.soal.paket_id) {
            grupSiswa[key].paket_id = item.soal.paket_id;
          }
          grupSiswa[key].jawabanMap[item.soal_id] = item.jawaban_dipilih;
          if (item.jawaban_dipilih === item.soal.kunci_jawaban) {
            grupSiswa[key].nilai += Number(item.soal.bobot_nilai || 0);
          }
        });

        const hasilRekap = Object.values(grupSiswa).map(grup => ({
          ...grup,
          nilai: Math.round(grup.nilai * 100) / 100
        }));

        setRekapNilai(hasilRekap);
      }
    }

    if (activeTab === 'analisis') {
      const { data: dSoal } = await supabase.from('soal').select('id, teks_pertanyaan, kunci_jawaban, mata_pelajaran(nama_mapel)').limit(10000);
      const dJawab = await fetchAllJawabanWithDetails();
      if (dSoal && dJawab) {
        const stats = dSoal.map(s => {
          const answers = dJawab.filter(j => j.soal_id === s.id);
          const correct = answers.filter(j => j.jawaban_dipilih === s.kunci_jawaban).length;
          const total = answers.length;
          return { id: s.id, mapel: s.mata_pelajaran?.nama_mapel || 'Unknown', teks: String(s.teks_pertanyaan || '').substring(0, 50) + '...', benar: correct, salah: total - correct, total: total, persentase: total === 0 ? 0 : Math.round((correct / total) * 100) };
        });
        setAnalisisSoal(stats);
      }
    }

    if (activeTab === 'monitoring') {
      let queryLog = supabase
        .from('log_pelanggaran')
        .select(`id, waktu, keterangan, users (nama_lengkap, kelas), sesi_ujian (pengawas_id, ruangan(nama_ruangan), paket_ujian(mata_pelajaran(nama_mapel)))`)
        .order('waktu', { ascending: false })
        .limit(2000);

      let queryAkt = supabase
        .from('aktivitas_ujian')
        .select(`id, status, waktu_mulai, users (nama_lengkap, kelas), sesi_ujian (pengawas_id, ruangan(nama_ruangan), paket_ujian(mata_pelajaran(nama_mapel)))`)
        .order('waktu_mulai', { ascending: false })
        .limit(2000);
      
      if (!isAdmin) {
         queryLog = queryLog.eq('sesi_ujian.pengawas_id', currentUser.id);
         queryAkt = queryAkt.eq('sesi_ujian.pengawas_id', currentUser.id);
      }

      const [resLog, resAkt] = await Promise.all([queryLog, queryAkt]);
      
      if (resLog.data) setLogPelanggaran(resLog.data.filter(d => isAdmin || d.sesi_ujian !== null));
      if (resAkt.data) setAktivitasSiswa(resAkt.data.filter(d => isAdmin || d.sesi_ujian !== null));
    }
    
    if (showLoading) setLoading(false);
  };

  // --- FUNGSI LIHAT & EXPORT DETAIL JAWABAN SISWA ---
  const handleLihatDetailJawaban = async (rekapItem) => {
    setLoadingDetail(true);
    try {
      let soalQuery = supabase.from('soal').select('*').order('id', { ascending: true });
      if (rekapItem.paket_id) {
        soalQuery = soalQuery.eq('paket_id', rekapItem.paket_id);
      } else {
        const answeredIds = Object.keys(rekapItem.jawabanMap).map(Number);
        soalQuery = soalQuery.in('id', answeredIds);
      }

      const { data: soalPaket, error } = await soalQuery;
      if (error) throw error;

      const daftarButir = (soalPaket || [])
        .filter(s => s.status?.toLowerCase() === 'publish' || rekapItem.jawabanMap[s.id] !== undefined)
        .map((soal, index) => {
          const jawabanSiswa = rekapItem.jawabanMap[soal.id] || null;
          const isBenar = jawabanSiswa !== null && jawabanSiswa === soal.kunci_jawaban;
          return {
            nomor: index + 1,
            ...soal,
            jawabanSiswa,
            isBenar,
            skorDidapat: isBenar ? Number(soal.bobot_nilai || 0) : 0
          };
        });

      const totalBenar = daftarButir.filter(b => b.isBenar).length;
      const totalKosong = daftarButir.filter(b => !b.jawabanSiswa).length;
      const totalSalah = daftarButir.length - totalBenar - totalKosong;

      setDetailJawabanModal({
        ...rekapItem,
        daftarButir,
        totalBenar,
        totalSalah,
        totalKosong
      });
    } catch (err) {
      alert("Gagal memuat detail jawaban: " + err.message);
    } finally {
      setLoadingDetail(false);
    }
  };

  const exportDetailJawabanExcel = (detail) => {
    if (!detail || !detail.daftarButir?.length) return;
    const rows = detail.daftarButir.map(b => ({
      'No': b.nomor,
      'Pertanyaan': b.teks_pertanyaan,
      'Jawaban Siswa': b.jawabanSiswa ? `${b.jawabanSiswa}. ${b[`opsi_${b.jawabanSiswa.toLowerCase()}`] || ''}` : 'Tidak Dijawab',
      'Kunci Jawaban': `${b.kunci_jawaban}. ${b[`opsi_${b.kunci_jawaban.toLowerCase()}`] || ''}`,
      'Status': b.isBenar ? 'BENAR' : (b.jawabanSiswa ? 'SALAH' : 'KOSONG'),
      'Skor': Math.round(b.skorDidapat * 100) / 100
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [{ wch: 6 }, { wch: 50 }, { wch: 30 }, { wch: 30 }, { wch: 15 }, { wch: 10 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Detail Jawaban");
    const namaFile = `Detail_${detail.nama.replace(/\s+/g, '_')}_${detail.mapel.replace(/\s+/g, '_')}.xlsx`;
    XLSX.writeFile(wb, namaFile);
  };

  // --- FUNGSI PILIH & HAPUS SOAL MASSAL ---
  const soalPaketIni = selectedPaket ? daftarSoal.filter(s => s.paket_id === selectedPaket.id) : [];

  const togglePilihSoal = (soalId) => {
    setSelectedSoalIds(prev =>
      prev.includes(soalId) ? prev.filter(id => id !== soalId) : [...prev, soalId]
    );
  };

  const togglePilihSemuaSoal = () => {
    if (soalPaketIni.length > 0 && selectedSoalIds.length === soalPaketIni.length) {
      setSelectedSoalIds([]);
    } else {
      setSelectedSoalIds(soalPaketIni.map(s => s.id));
    }
  };

  const handleHapusSoalTerpilih = async () => {
    if (selectedSoalIds.length === 0) return;
    if (!window.confirm(`Yakin ingin menghapus ${selectedSoalIds.length} soal yang dipilih secara permanen?`)) return;

    const { error } = await supabase.from('soal').delete().in('id', selectedSoalIds);
    if (error) {
      alert("Gagal menghapus soal terpilih: " + error.message);
    } else {
      if (editingSoalId && selectedSoalIds.includes(editingSoalId)) {
        handleBatalEdit();
      }
      setSelectedSoalIds([]);
      fetchData(true);
    }
  };

  // --- FUNGSI DOWNLOAD TEMPLATE EXCEL SOAL ---
  const downloadTemplateSoal = () => {
    const templateData = [
      {
        Pertanyaan: 'Contoh: Ibu kota negara Indonesia adalah...',
        A: 'Bandung',
        B: 'Jakarta',
        C: 'Surabaya',
        D: 'Medan',
        E: 'Makassar',
        Kunci: 'B',
        Bobot: 10
      },
      {
        Pertanyaan: 'Contoh soal 4 opsi (kosongkan kolom E jika hanya A-D): Hasil dari 5 x 5 adalah...',
        A: '15',
        B: '20',
        C: '25',
        D: '30',
        E: '',
        Kunci: 'C',
        Bobot: 10
      }
    ];
    const ws = XLSX.utils.json_to_sheet(templateData);
    ws['!cols'] = [
      { wch: 48 },
      { wch: 20 },
      { wch: 20 },
      { wch: 20 },
      { wch: 20 },
      { wch: 20 },
      { wch: 10 },
      { wch: 10 }
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Template Soal");
    const namaMapel = selectedPaket?.mata_pelajaran?.nama_mapel?.replace(/\s+/g, '_') || 'CBT';
    XLSX.writeFile(wb, `Template_Soal_${namaMapel}.xlsx`);
  };

  // --- FUNGSI IMPORT EXCEL (SISWA & SOAL) ---
  const uploadExcel = async (e, tableName, mapFunction) => {
    const file = e.target.files[0];
    if (!file) return;
    setIsUploading(true);
    try {
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data);
      const worksheet = workbook.Sheets[workbook.SheetNames[0]];
      const jsonData = XLSX.utils.sheet_to_json(worksheet);
      const formattedData = jsonData.map(mapFunction).filter(item => item !== null && item !== undefined);

      if (formattedData.length === 0) {
        alert("Data Excel kosong atau format kolom tidak sesuai!");
        return;
      }

      const { error } = await supabase.from(tableName).insert(formattedData);
      if (error) throw error;

      alert(`Berhasil mengimpor ${formattedData.length} data!`);
      fetchData(true);
    } catch (err) {
      alert("Gagal mengimpor Excel: " + err.message);
    } finally {
      setIsUploading(false);
      e.target.value = null;
    }
  };

  const handleTambahRuangan = async (e) => {
    e.preventDefault();
    const { data: ruangBaru, error: errRuang } = await supabase
      .from('ruangan')
      .insert([{ nama_ruangan: formRuangan.nama }])
      .select()
      .single();

    if (errRuang) {
      alert("Gagal menambah ruangan: " + errRuang.message);
      return;
    }

    if (ruangBaru) {
      const tokenAwal = Math.random().toString(36).substring(2, 8).toUpperCase();
      const { error: errSesi } = await supabase.from('sesi_ujian').insert([{
        ruangan_id: ruangBaru.id,
        token_ujian: tokenAwal,
        status: 'belum_mulai',
        durasi_menit: 90
      }]);
      if (errSesi) alert("Ruangan dibuat, namun gagal membuat sesi awal: " + errSesi.message);
    }

    setFormRuangan({ nama: '' });
    fetchData(true);
  };

  const assignAtributSesi = async (ruanganId, sesiId, field, value) => {
    const nilaiBersih = value === '' ? null : value;

    if (!sesiId) {
      const tokenFallback = Math.random().toString(36).substring(2, 8).toUpperCase();
      const { error } = await supabase.from('sesi_ujian').insert([{
        ruangan_id: ruanganId,
        token_ujian: tokenFallback,
        [field]: nilaiBersih,
        status: 'belum_mulai',
        durasi_menit: 90
      }]);
      if (error) {
        alert("Gagal menyimpan pengaturan ruangan: " + error.message);
        return;
      }
    } else {
      const { error } = await supabase
        .from('sesi_ujian')
        .update({ [field]: nilaiBersih })
        .eq('id', sesiId);
      if (error) {
        alert("Gagal memperbarui pengaturan ruangan: " + error.message);
        return;
      }
    }

    fetchData(false);
  };

  const generateToken = async (ruanganId, sesiId) => {
    const token = Math.random().toString(36).substring(2, 8).toUpperCase();
    assignAtributSesi(ruanganId, sesiId, 'token_ujian', token);
  };

  const toggleStatus = async (ruanganId, sesiId, statusAktif, paketAktif) => {
    if (!sesiId) { alert("Generate Token dulu!"); return; }
    if (!paketAktif && statusAktif !== 'berjalan') { alert("Pilih Data Ujian (Paket Soal) terlebih dahulu!"); return; }
    const statusBaru = statusAktif === 'berjalan' ? 'belum_mulai' : 'berjalan';
    await supabase.from('sesi_ujian').update({ status: statusBaru }).eq('id', sesiId);
    fetchData(false);
  };

  const hapusData = async (tabel, id) => {
    if (!window.confirm("Yakin hapus data ini?")) return;

    if (tabel === 'ruangan') {
      const { data: daftarSesi } = await supabase
        .from('sesi_ujian')
        .select('id')
        .eq('ruangan_id', id);

      if (daftarSesi && daftarSesi.length > 0) {
        const sesiIds = daftarSesi.map(s => s.id);
        await supabase.from('log_pelanggaran').delete().in('sesi_ujian_id', sesiIds);
        await supabase.from('aktivitas_ujian').delete().in('sesi_ujian_id', sesiIds);
        await supabase.from('jawaban_siswa').update({ sesi_ujian_id: null }).in('sesi_ujian_id', sesiIds);
        await supabase.from('sesi_ujian').delete().in('id', sesiIds);
      }
    }

    const { error } = await supabase.from(tabel).delete().eq('id', id);
    if (error) alert(error.message);
    else {
      if (tabel === 'soal') {
        setSelectedSoalIds(prev => prev.filter(item => item !== id));
      }
      fetchData(true);
    }
  };

  const tambahUser = async (e) => { e.preventDefault(); await supabase.from('users').insert([{ nisn_nip: formUser.nisn.trim(), nama_lengkap: formUser.nama, password_text: formUser.nisn.trim(), role: formUser.role }]); setFormUser({ nisn: '', nama: '', role: 'guru' }); fetchData(true); };
  const handleTambahSiswa = async (e) => { e.preventDefault(); await supabase.from('users').insert([{ nisn_nip: formSiswa.nisn.trim(), nama_lengkap: formSiswa.nama, kelas: formSiswa.kelas, password_text: formSiswa.nisn.trim(), role: 'siswa' }]); setFormSiswa({ nisn: '', nama: '', kelas: '' }); fetchData(true); };
  const handleTambahMapel = async (e) => { e.preventDefault(); await supabase.from('mata_pelajaran').insert([{ nama_mapel: formMapel.nama }]); setFormMapel({ nama: '' }); fetchData(true); };

  const handleTambahPaket = async (e) => {
    e.preventDefault();
    const { error } = await supabase.from('paket_ujian').insert([{ mapel_id: formPaket.mapel_id, kelas_jurusan: formPaket.kelas_jurusan }]);
    if (error) alert("Error! Pastikan Disable RLS di tabel paket_ujian."); else { setFormPaket({ mapel_id: '', kelas_jurusan: '' }); fetchData(true); }
  };

  const toggleStatusPaket = async (id, currentStatus) => {
    await supabase.from('paket_ujian').update({ status_ujian: currentStatus === 'Aktif' ? 'Nonaktif' : 'Aktif' }).eq('id', id);
    fetchData(false);
  };

  const handleEditSoal = (soal) => {
    setEditingSoalId(soal.id);
    setFormSoal({
      teks: soal.teks_pertanyaan || '',
      a: soal.opsi_a || '',
      b: soal.opsi_b || '',
      c: soal.opsi_c || '',
      d: soal.opsi_d || '',
      e: soal.opsi_e || '',
      kunci: soal.kunci_jawaban || 'A',
      bobot: soal.bobot_nilai || 10,
      status: soal.status || 'draft'
    });
  };

  const handleBatalEdit = () => {
    setEditingSoalId(null);
    setFormSoal({ teks: '', a: '', b: '', c: '', d: '', e: '', kunci: 'A', bobot: 10, status: 'publish' });
    setSelectedImage(null);
  };

  const handleTambahSoal = async (e) => {
    e.preventDefault();
    setIsUploading(true);
    let finalGambarUrl = null;
    try {
      if (selectedImage) {
        const compressedFile = await compressImageFile(selectedImage, 1024, 0.8);
        const fileName = `${Date.now()}.${compressedFile.name.split('.').pop()}`;
        await supabase.storage.from('soal-gambar').upload(fileName, compressedFile);
        finalGambarUrl = supabase.storage.from('soal-gambar').getPublicUrl(fileName).data.publicUrl;
      }

      if (editingSoalId) {
        const updatePayload = {
          teks_pertanyaan: formSoal.teks,
          opsi_a: formSoal.a,
          opsi_b: formSoal.b,
          opsi_c: formSoal.c,
          opsi_d: formSoal.d,
          opsi_e: formSoal.e,
          kunci_jawaban: formSoal.kunci,
          bobot_nilai: parseFloat(formSoal.bobot),
          status: formSoal.status
        };
        if (finalGambarUrl) updatePayload.gambar_url = finalGambarUrl;

        const { error } = await supabase.from('soal').update(updatePayload).eq('id', editingSoalId);
        if (error) throw error;
        setEditingSoalId(null);
      } else {
        const { error } = await supabase.from('soal').insert([{ 
          paket_id: selectedPaket.id, 
          mapel_id: selectedPaket.mapel_id, 
          teks_pertanyaan: formSoal.teks, 
          opsi_a: formSoal.a, 
          opsi_b: formSoal.b, 
          opsi_c: formSoal.c, 
          opsi_d: formSoal.d, 
          opsi_e: formSoal.e, 
          kunci_jawaban: formSoal.kunci, 
          bobot_nilai: parseFloat(formSoal.bobot), 
          gambar_url: finalGambarUrl, 
          status: formSoal.status 
        }]);
        if (error) throw error;
      }

      setFormSoal({ teks: '', a: '', b: '', c: '', d: '', e: '', kunci: 'A', bobot: 10, status: 'publish' });
      setSelectedImage(null);
      fetchData(true);
    } catch (err) { alert(err.message); } finally { setIsUploading(false); }
  };

  const exportToExcel = (dataFiltered) => {
    if (dataFiltered.length === 0) { alert("Tidak ada data untuk diekspor!"); return; }
    const dataUntukExcel = dataFiltered.map((item, index) => ({
      'No': index + 1,
      'NISN': item.nisn,
      'Nama Siswa': item.nama,
      'Kelas': item.kelas,
      'Mata Pelajaran': item.mapel,
      'Nilai Akhir': Math.round(item.nilai * 100) / 100
    }));
    const ws = XLSX.utils.json_to_sheet(dataUntukExcel);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Rekap Nilai");
    XLSX.writeFile(wb, `Nilai_${filterKelasNilai || 'SemuaKelas'}_${filterMapelNilai || 'SemuaMapel'}.xlsx`);
  };

  return (
    <div className="flex h-full w-full bg-slate-50 relative">
      {/* SIDEBAR TERPISAH (BLOCK LAYOUT) */}
      <aside className="w-64 bg-white border-r border-slate-200 hidden md:block h-full overflow-y-auto shrink-0 z-10 shadow-[2px_0_8px_rgba(0,0,0,0.02)]">
        <div className="pb-16">
          <div className="p-6 border-b flex items-center gap-3">
             <img src={logoSekolah} alt="Logo" className="w-10 h-10 object-contain" />
             <div>
                <h2 className="font-bold text-gray-800 leading-tight">{isAdmin ? 'Admin Panel' : (isGuru ? 'Panel Guru' : 'Panel Pengawas')}</h2>
                <p className="text-xs text-sky-600 font-bold uppercase">{currentUser?.role}</p>
             </div>
          </div>
          <div className="p-4 space-y-1">
            {isAdmin && (
              <>
                <p className="text-[10px] font-bold text-gray-400 mt-2 mb-1 px-4">KONTROL SISTEM</p>
                <button onClick={() => setActiveTab('ruangan')} className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm font-semibold transition ${activeTab === 'ruangan' ? 'bg-sky-50 text-sky-700' : 'text-gray-600 hover:bg-gray-100'}`}><LayoutDashboard size={18} /> Command Center</button>
                <button onClick={() => setActiveTab('user')} className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm font-semibold transition ${activeTab === 'user' ? 'bg-sky-50 text-sky-700' : 'text-gray-600 hover:bg-gray-100'}`}><UserCog size={18} /> Manajemen Staff</button>
              </>
            )}
            {(isAdmin || isGuru) && (
              <>
                <p className="text-[10px] font-bold text-gray-400 mt-4 mb-1 px-4">DATA AKADEMIK</p>
                <button onClick={() => setActiveTab('siswa')} className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm font-semibold transition ${activeTab === 'siswa' ? 'bg-sky-50 text-sky-700' : 'text-gray-600 hover:bg-gray-100'}`}><Users size={18} /> Data Siswa</button>
                <button onClick={() => setActiveTab('mapel')} className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm font-semibold transition ${activeTab === 'mapel' ? 'bg-sky-50 text-sky-700' : 'text-gray-600 hover:bg-gray-100'}`}><Book size={18} /> Mata Pelajaran</button>
                <button onClick={() => {setActiveTab('soal'); setViewPaket('list'); setSelectedSoalIds([]);}} className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm font-semibold transition ${activeTab === 'soal' ? 'bg-sky-50 text-sky-700' : 'text-gray-600 hover:bg-gray-100'}`}><BookOpen size={18} /> Bank Soal</button>
                <button onClick={() => setActiveTab('analisis')} className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm font-semibold transition ${activeTab === 'analisis' ? 'bg-sky-50 text-sky-700' : 'text-gray-600 hover:bg-gray-100'}`}><BarChart size={18} /> Analisis Soal</button>
              </>
            )}
            <p className="text-[10px] font-bold text-gray-400 mt-4 mb-1 px-4">EVALUASI UJIAN</p>
            <button onClick={() => setActiveTab('monitoring')} className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm font-semibold transition ${activeTab === 'monitoring' ? 'bg-red-50 text-red-700' : 'text-gray-600 hover:bg-gray-100'}`}><Activity size={18} /> Live Monitoring</button>
            <button onClick={() => setActiveTab('nilai')} className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-lg text-sm font-semibold transition ${activeTab === 'nilai' ? 'bg-sky-50 text-sky-700' : 'text-gray-600 hover:bg-gray-100'}`}><ClipboardList size={18} /> Rekap Nilai</button>
          </div>
        </div>
      </aside>

      {/* KONTEN UTAMA TERPISAH DENGAN PADDING DI ELEMEN ANAK */}
      <main className="flex-1 min-w-0 h-full overflow-y-auto bg-slate-50">
        <div className="p-4 md:p-8 pb-24 max-w-6xl mx-auto space-y-6">
          {loading ? (<div className="p-10 text-center font-bold text-gray-500 animate-pulse">Memuat Data Sistem...</div>) : (
            <>
              {/* COMMAND CENTER */}
              {activeTab === 'ruangan' && isAdmin && (
                <div className="space-y-6">
                  <div className="flex flex-wrap justify-between items-center gap-4 bg-white p-6 rounded-xl shadow-sm border border-gray-200">
                      <div><h2 className="text-2xl font-black text-gray-800">Command Center Ruangan</h2></div>
                      <form onSubmit={handleTambahRuangan} className="flex gap-2 bg-gray-50 p-2 rounded-lg border">
                        <input required placeholder="Cth: Ruang Laboratorium 1" className="border p-2 text-sm rounded outline-none w-56" value={formRuangan.nama} onChange={e => setFormRuangan({nama: e.target.value})} />
                        <button type="submit" className="bg-emerald-600 text-white px-4 py-2 rounded font-bold text-sm hover:bg-emerald-700"><PlusCircle size={16}/></button>
                      </form>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                      {semuaRuangan.map((ruang) => {
                      const sesi = ruang.sesi_ujian?.[0] || { id: null, token_ujian: '-', status: 'belum_mulai', pengawas_id: null, paket_id: null, durasi_menit: 90 };
                      return (
                        <div key={ruang.id} className={`p-5 border-2 rounded-xl shadow-sm transition ${sesi.status === 'berjalan' ? 'border-emerald-500 bg-emerald-50/30' : 'border-gray-200 bg-white'}`}>
                          <div className="flex justify-between items-center mb-2">
                             <h3 className="font-bold text-lg text-gray-800">{ruang.nama_ruangan}</h3>
                             <div className="flex items-center gap-2">
                               {sesi.status === 'berjalan' && <span className="bg-emerald-500 text-white text-[10px] px-2 py-1 rounded font-bold animate-pulse">Berjalan</span>}
                               <button onClick={() => hapusData('ruangan', ruang.id)} className="text-gray-400 hover:text-red-500 transition"><Trash2 size={16}/></button>
                             </div>
                          </div>
                          <div className="bg-gray-900 text-yellow-400 text-2xl font-black py-4 text-center rounded-lg mb-4 font-mono tracking-widest">{sesi.token_ujian}</div>
                          
                          <div className="mb-3">
                              <label className="text-xs font-bold text-gray-500 mb-1 block">DATA UJIAN (PAKET SOAL)</label>
                              <select className="w-full border p-2 text-sm rounded bg-white outline-none" value={sesi.paket_id || ''} onChange={(e) => assignAtributSesi(ruang.id, sesi.id, 'paket_id', e.target.value)}>
                                <option value="">-- Pilih Paket Ujian --</option>{daftarPaket.filter(p => p.status_ujian === 'Aktif').map(p => <option key={p.id} value={p.id}>{p.mata_pelajaran?.nama_mapel} - {p.kelas_jurusan}</option>)}
                              </select>
                          </div>
                          <div className="grid grid-cols-2 gap-2 mb-4">
                            <div>
                              <label className="text-xs font-bold text-gray-500 mb-1 block">PENGAWAS</label>
                              <select className="w-full border p-2 text-sm rounded bg-white outline-none" value={sesi.pengawas_id || ''} onChange={(e) => assignAtributSesi(ruang.id, sesi.id, 'pengawas_id', e.target.value)}>
                                <option value="">- Kosong -</option>{daftarGuru.filter(g => g.role === 'pengawas' || g.role === 'guru').map(g => <option key={g.id} value={g.id}>{g.nama_lengkap}</option>)}
                              </select>
                            </div>
                            <div>
                              <label className="text-xs font-bold text-gray-500 mb-1 block">DURASI (MENIT)</label>
                              <input key={`durasi-${sesi.id}`} type="number" className="w-full border p-2 text-sm rounded bg-white outline-none" defaultValue={sesi.durasi_menit || ''} onBlur={(e) => { if (e.target.value && e.target.value != sesi.durasi_menit) assignAtributSesi(ruang.id, sesi.id, 'durasi_menit', e.target.value); }} placeholder="90" />
                            </div>
                          </div>
                          <div className="flex gap-2">
                            <button onClick={() => generateToken(ruang.id, sesi.id)} className="flex-1 bg-blue-600 text-white py-2 rounded font-bold text-sm hover:bg-blue-700">Token</button>
                            <button onClick={() => toggleStatus(ruang.id, sesi.id, sesi.status, sesi.paket_id)} className={`flex-1 py-2 rounded font-bold text-sm text-white ${sesi.status === 'berjalan' ? 'bg-red-500 hover:bg-red-600' : 'bg-emerald-500 hover:bg-emerald-600'}`}>{sesi.status === 'berjalan' ? 'Tutup' : 'Mulai Ujian'}</button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* MANAJEMEN USER */}
              {activeTab === 'user' && isAdmin && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div className="md:col-span-1 bg-white p-6 rounded-xl shadow-sm border border-gray-200 h-fit">
                    <h3 className="font-bold text-lg mb-4 text-gray-800">Tambah Staff Baru</h3>
                    <form onSubmit={tambahUser} className="space-y-4">
                      <div><label className="text-xs font-bold text-gray-500 mb-1 block">NIP / USERNAME</label><input required className="w-full border p-2 rounded text-sm" value={formUser.nisn} onChange={e => setFormUser({...formUser, nisn: e.target.value})} /></div>
                      <div><label className="text-xs font-bold text-gray-500 mb-1 block">NAMA LENGKAP</label><input required className="w-full border p-2 rounded text-sm" value={formUser.nama} onChange={e => setFormUser({...formUser, nama: e.target.value})} /></div>
                      <div><label className="text-xs font-bold text-gray-500 mb-1 block">PERAN</label><select className="w-full border p-2 rounded text-sm" value={formUser.role} onChange={e => setFormUser({...formUser, role: e.target.value})}><option value="guru">Guru Mapel</option><option value="pengawas">Pengawas Ruangan</option><option value="admin">Admin / Proktor</option></select></div>
                      <button type="submit" className="w-full bg-emerald-600 text-white rounded font-bold py-2 hover:bg-emerald-700">Simpan Akun</button>
                    </form>
                  </div>
                  <div className="md:col-span-2 bg-white p-6 rounded-xl shadow-sm border border-gray-200">
                    <table className="w-full text-left text-sm">
                      <thead><tr className="bg-gray-100"><th className="p-3">NIP</th><th className="p-3">Nama</th><th className="p-3">Role</th><th className="p-3">Hapus</th></tr></thead>
                      <tbody>{daftarGuru.map((g) => (<tr key={g.id} className="border-b hover:bg-gray-50"><td className="p-3 font-mono">{g.nisn_nip}</td><td className="p-3 font-medium">{g.nama_lengkap}</td><td className="p-3"><span className="px-2 py-1 text-xs font-bold rounded-full bg-blue-100 text-blue-700">{g.role.toUpperCase()}</span></td><td className="p-3"><button onClick={()=>hapusData('users', g.id)}><Trash2 size={16} className="text-red-500"/></button></td></tr>))}</tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* SISWA */}
              {activeTab === 'siswa' && (isAdmin || isGuru) && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-200">
                      <h3 className="font-bold text-lg mb-4 text-gray-800">Registrasi Siswa Manual</h3>
                      <form onSubmit={handleTambahSiswa} className="space-y-3">
                        <div><label className="text-xs font-bold text-gray-500 block">NISN</label><input required className="w-full border p-2 rounded text-sm" value={formSiswa.nisn} onChange={e => setFormSiswa({...formSiswa, nisn: e.target.value})} /></div>
                        <div><label className="text-xs font-bold text-gray-500 block">NAMA LENGKAP</label><input required className="w-full border p-2 rounded text-sm" value={formSiswa.nama} onChange={e => setFormSiswa({...formSiswa, nama: e.target.value})} /></div>
                        <div><label className="text-xs font-bold text-gray-500 block">KELAS</label><input required placeholder="Cth: XII IPA 1" className="w-full border p-2 rounded text-sm" value={formSiswa.kelas} onChange={e => setFormSiswa({...formSiswa, kelas: e.target.value})} /></div>
                        <button type="submit" className="w-full bg-emerald-600 text-white rounded font-bold py-2 hover:bg-emerald-700">Simpan Siswa</button>
                      </form>
                    </div>
                    <div className="bg-white p-6 rounded-xl shadow-sm border border-blue-200 bg-blue-50 flex flex-col justify-center items-center text-center">
                      <FileSpreadsheet className="w-16 h-16 text-blue-600 mb-4" />
                      <h3 className="font-bold text-lg text-blue-900 mb-2">Import Massal Siswa</h3>
                      <label className={`w-full ${isUploading ? 'bg-gray-400' : 'bg-blue-600 hover:bg-blue-700'} text-white font-bold py-2.5 px-4 rounded cursor-pointer`}>
                        {isUploading ? "Mengimpor..." : "Upload Excel (NISN, Nama, Kelas)"}
                        <input type="file" accept=".xlsx, .xls, .csv" className="hidden" disabled={isUploading} onChange={(e) => uploadExcel(e, 'users', row => row.NISN || row.nisn ? ({nisn_nip: String(row.NISN || row.nisn).trim(), nama_lengkap: String(row.Nama||row.nama||''), kelas: String(row.Kelas||row.kelas||''), password_text: String(row.NISN || row.nisn).trim(), role: 'siswa'}) : null)} />
                      </label>
                    </div>
                  </div>
                  
                  {/* TABEL SISWA DENGAN FILTER KELAS */}
                  <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-200">
                    <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-4 gap-4">
                      <h3 className="font-bold text-lg text-gray-800">Daftar Siswa Terdaftar</h3>
                      
                      <div className="flex items-center gap-2 w-full md:w-auto">
                        <label className="text-xs font-bold text-gray-500 whitespace-nowrap">Filter Kelas:</label>
                        <select 
                          className="w-full md:w-48 border p-2 rounded text-sm bg-gray-50 outline-none focus:ring-2 focus:ring-emerald-500"
                          value={filterKelasSiswa}
                          onChange={(e) => setFilterKelasSiswa(e.target.value)}
                        >
                          <option value="">Semua Kelas</option>
                          {[...new Set(daftarSiswa.map(s => s.kelas))].filter(Boolean).sort().map(kelas => (
                            <option key={kelas} value={kelas}>{kelas}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead>
                          <tr className="bg-gray-100">
                            <th className="p-3 font-semibold">NISN</th>
                            <th className="p-3 font-semibold">Nama Lengkap</th>
                            <th className="p-3 font-semibold">Kelas</th>
                            <th className="p-3 font-semibold text-center">Hapus</th>
                          </tr>
                        </thead>
                        <tbody>
                          {daftarSiswa
                            .filter(s => filterKelasSiswa === '' || s.kelas === filterKelasSiswa)
                            .map(s => (
                            <tr key={s.id} className="border-b hover:bg-gray-50 transition">
                              <td className="p-3 font-mono text-gray-600">{s.nisn_nip}</td>
                              <td className="p-3 font-bold">{s.nama_lengkap}</td>
                              <td className="p-3">
                                <span className="bg-blue-50 text-blue-700 px-2 py-1 rounded text-xs font-bold">
                                  {s.kelas}
                                </span>
                              </td>
                              <td className="p-3 text-center">
                                <button 
                                  onClick={() => hapusData('users', s.id)}
                                  className="text-red-400 hover:text-red-600 hover:bg-red-50 p-1.5 rounded transition"
                                  title="Hapus Siswa"
                                >
                                  <Trash2 size={16} />
                                </button>
                              </td>
                            </tr>
                          ))}
                          
                          {daftarSiswa.filter(s => filterKelasSiswa === '' || s.kelas === filterKelasSiswa).length === 0 && (
                            <tr>
                              <td colSpan="4" className="p-8 text-center text-gray-500 font-medium">
                                Tidak ada siswa yang ditemukan di kelas ini.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* MAPEL */}
              {activeTab === 'mapel' && (isAdmin || isGuru) && (
                <div className="space-y-6">
                   <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-200 w-full md:w-1/2">
                      <h3 className="font-bold text-lg mb-4 text-gray-800">Tambah Mata Pelajaran</h3>
                      <form onSubmit={handleTambahMapel} className="flex gap-2">
                        <input required placeholder="Cth: Matematika Wajib" className="flex-1 border p-2 rounded text-sm outline-none" value={formMapel.nama} onChange={e => setFormMapel({nama: e.target.value})} />
                        <button type="submit" className="bg-blue-600 text-white px-6 rounded font-bold text-sm">Tambah</button>
                      </form>
                   </div>
                   <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-200 w-full md:w-1/2">
                      <table className="w-full text-left text-sm">
                        <thead><tr className="bg-gray-100"><th className="p-3 font-semibold">Nama Mata Pelajaran</th><th className="p-3 font-semibold text-right">Aksi</th></tr></thead>
                        <tbody>{daftarMapel.map(m => <tr key={m.id} className="border-b"><td className="p-3">{m.nama_mapel}</td><td className="p-3 text-right"><button onClick={()=>hapusData('mata_pelajaran', m.id)}><Trash2 size={16} className="text-red-500"/></button></td></tr>)}</tbody>
                      </table>
                   </div>
                </div>
              )}

              {/* BANK SOAL (MASTER - DETAIL VIEW) */}
              {activeTab === 'soal' && (isAdmin || isGuru) && (
                <div className="space-y-6">
                  
                  {viewPaket === 'list' && (
                    <>
                      <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-200">
                        <h3 className="font-bold text-xl mb-4 text-gray-800">Tambah Data Ujian Baru</h3>
                        <form onSubmit={handleTambahPaket} className="flex flex-wrap items-end gap-4">
                          <div className="flex-1 min-w-[200px]">
                            <label className="text-xs font-bold text-gray-500 block mb-1">MATA PELAJARAN</label>
                            <select required className="w-full border p-2.5 rounded outline-none" value={formPaket.mapel_id} onChange={e=>setFormPaket({...formPaket, mapel_id: e.target.value})}>
                              <option value="">- Pilih Mapel -</option>
                              {daftarMapel.map(m=><option key={m.id} value={m.id}>{m.nama_mapel}</option>)}
                            </select>
                          </div>
                          <div className="flex-1 min-w-[200px]">
                            <label className="text-xs font-bold text-gray-500 block mb-1">KELAS / JURUSAN</label>
                            <select required className="w-full border p-2.5 rounded outline-none" value={formPaket.kelas_jurusan} onChange={e=>setFormPaket({...formPaket, kelas_jurusan: e.target.value})}>
                              <option value="">- Pilih Kelas -</option>
                              {[...new Set(daftarSiswa.map(s => s.kelas))].filter(Boolean).map(k => (
                                <option key={k} value={k}>{k}</option>
                              ))}
                            </select>
                          </div>
                          <button type="submit" className="bg-blue-600 text-white px-6 py-2.5 rounded font-bold hover:bg-blue-700">Buat Paket</button>
                        </form>
                      </div>

                      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
                        <div className="p-5 border-b bg-gray-50"><h3 className="font-bold text-lg text-gray-800">Daftar Data Ujian (Bank Soal)</h3></div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-sm border-collapse">
                            <thead><tr className="bg-white border-b"><th className="p-4">#</th><th className="p-4">Mata Pelajaran</th><th className="p-4">Kelas/Jurusan</th><th className="p-4 text-center">Jumlah Soal</th><th className="p-4 text-center">Status</th><th className="p-4 text-center">Opsi</th></tr></thead>
                            <tbody className="divide-y divide-gray-100">
                              {daftarPaket.map((paket, index) => {
                                const jumlahSoal = daftarSoal.filter(s => s.paket_id === paket.id).length;
                                return (
                                  <tr key={paket.id} className="hover:bg-gray-50">
                                    <td className="p-4 text-gray-500">{index + 1}</td>
                                    <td className="p-4 font-bold text-gray-800">{paket.mata_pelajaran?.nama_mapel}</td>
                                    <td className="p-4 font-medium text-gray-600">{paket.kelas_jurusan}</td>
                                    <td className="p-4 text-center">
                                      <button onClick={() => { setSelectedPaket(paket); setSelectedSoalIds([]); setViewPaket('detail'); }} className="bg-blue-500 hover:bg-blue-600 text-white px-4 py-1.5 rounded-full font-bold shadow-sm transition">Buat Soal ({jumlahSoal})</button>
                                    </td>
                                    <td className="p-4 text-center">
                                      <button onClick={() => toggleStatusPaket(paket.id, paket.status_ujian)} className={`px-3 py-1 text-xs font-bold rounded ${paket.status_ujian === 'Aktif' ? 'bg-emerald-100 text-emerald-700' : 'bg-yellow-100 text-yellow-700'}`}>{paket.status_ujian}</button>
                                    </td>
                                    <td className="p-4 flex gap-2 justify-center">
                                      <button onClick={() => hapusData('paket_ujian', paket.id)} className="bg-red-50 text-red-600 p-2 rounded hover:bg-red-100 transition"><Trash2 size={16}/></button>
                                    </td>
                                  </tr>
                                )
                              })}
                              {daftarPaket.length === 0 && <tr><td colSpan="6" className="p-8 text-center text-gray-500">Belum ada paket ujian yang dibuat.</td></tr>}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </>
                  )}

                  {viewPaket === 'detail' && selectedPaket && (
                    <div className="space-y-6">
                      <div className="bg-gray-800 p-6 rounded-xl shadow-lg text-white flex justify-between items-center">
                        <div>
                          <button onClick={() => { setViewPaket('list'); setSelectedSoalIds([]); }} className="text-gray-300 hover:text-white flex items-center text-sm font-bold mb-2 transition"><ArrowLeft size={16} className="mr-1"/> Kembali ke Daftar Ujian</button>
                          <h2 className="text-2xl font-black">{selectedPaket.mata_pelajaran?.nama_mapel}</h2>
                          <p className="text-gray-300 font-medium tracking-wide">Kelas/Jurusan: {selectedPaket.kelas_jurusan}</p>
                        </div>
                        <div className="bg-gray-700 px-5 py-3 rounded-lg text-center">
                           <p className="text-xs text-gray-400 font-bold mb-1">TOTAL SOAL</p>
                           <p className="text-3xl font-black text-emerald-400">{soalPaketIni.length}</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
                        <div className="xl:col-span-1 space-y-4">
                          <form onSubmit={handleTambahSoal} className="bg-white p-5 rounded-lg shadow border border-gray-200 space-y-4">
                            <h3 className="font-bold text-gray-800 text-lg mb-2 flex items-center">
                              <PlusCircle size={18} className="mr-2 text-blue-600" /> 
                              {editingSoalId ? "Edit Soal" : "Tulis Soal Manual"}
                            </h3>
                            
                            <div>
                              <label className="text-xs font-bold text-gray-500 block mb-1">PERTANYAAN</label>
                              <textarea required rows="3" value={formSoal.teks} onChange={e => setFormSoal({ ...formSoal, teks: e.target.value })} className="w-full p-2 border rounded text-sm outline-none"></textarea>
                            </div>

                            <div>
                              <label className="text-xs font-bold text-gray-500 block mb-1">GAMBAR (Otomatis Dikompres)</label>
                              <input type="file" accept="image/*" onChange={e => setSelectedImage(e.target.files[0])} className="w-full text-xs border p-1 rounded bg-gray-50" />
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                              <input required placeholder="Opsi A" value={formSoal.a} onChange={e => setFormSoal({ ...formSoal, a: e.target.value })} className="border p-2 rounded text-sm" />
                              <input required placeholder="Opsi B" value={formSoal.b} onChange={e => setFormSoal({ ...formSoal, b: e.target.value })} className="border p-2 rounded text-sm" />
                              <input required placeholder="Opsi C" value={formSoal.c} onChange={e => setFormSoal({ ...formSoal, c: e.target.value })} className="border p-2 rounded text-sm" />
                              <input required placeholder="Opsi D" value={formSoal.d} onChange={e => setFormSoal({ ...formSoal, d: e.target.value })} className="border p-2 rounded text-sm" />
                              <input placeholder="Opsi E (Opsional)" value={formSoal.e} onChange={e => setFormSoal({ ...formSoal, e: e.target.value })} className="border p-2 rounded text-sm col-span-2" />
                            </div>

                            <div className="grid grid-cols-3 gap-2">
                              <div>
                                <label className="text-xs font-bold">Kunci</label>
                                <select value={formSoal.kunci} onChange={e => setFormSoal({ ...formSoal, kunci: e.target.value })} className="w-full border p-2 rounded text-sm">
                                  <option value="A">A</option><option value="B">B</option><option value="C">C</option><option value="D">D</option><option value="E">E</option>
                                </select>
                              </div>
                              <div><label className="text-xs font-bold">Bobot</label><input required type="number" step="any" min="0.1" value={formSoal.bobot} onChange={e => setFormSoal({ ...formSoal, bobot: e.target.value })} className="w-full border p-2 rounded text-sm" /></div>
                              <div><label className="text-xs font-bold">Status</label><select value={formSoal.status} onChange={e => setFormSoal({ ...formSoal, status: e.target.value })} className="w-full border p-2 rounded text-sm font-bold"><option value="draft">DRAFT</option><option value="publish">PUBLISH</option></select></div>
                            </div>

                            <div className="flex gap-2">
                              <button type="submit" disabled={isUploading} className="flex-1 bg-blue-600 text-white font-bold py-2 rounded hover:bg-blue-700 transition">
                                {isUploading ? "Mengunggah..." : (editingSoalId ? "Update Soal" : "Simpan Soal")}
                              </button>
                              {editingSoalId && (
                                <button type="button" onClick={handleBatalEdit} className="bg-gray-300 text-gray-700 font-bold px-3 py-2 rounded hover:bg-gray-400 transition text-sm">
                                  Batal
                                </button>
                              )}
                            </div>
                          </form>

                          {/* IMPORT SOAL EXCEL + DOWNLOAD TEMPLATE */}
                          <div className="bg-white p-5 rounded-lg shadow border border-emerald-200 bg-emerald-50 text-center space-y-2.5">
                            <h3 className="font-bold text-emerald-900 text-sm flex items-center justify-center">
                              <FileSpreadsheet size={16} className="mr-2"/> Import Excel (Otomatis Masuk Paket Ini)
                            </h3>
                            <p className="text-[11px] text-emerald-700">
                              Unduh template terlebih dahulu agar format kolom sesuai.
                            </p>
                            <button
                              type="button"
                              onClick={downloadTemplateSoal}
                              className="w-full bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold py-2 rounded text-xs flex items-center justify-center transition shadow-sm"
                            >
                              <Download size={14} className="mr-1.5" /> Download Template Excel
                            </button>
                            <label className={`block w-full ${isUploading ? 'bg-gray-400' : 'bg-emerald-600 hover:bg-emerald-700'} text-white font-bold py-2.5 rounded text-sm cursor-pointer transition shadow-sm`}>
                              {isUploading ? "Loading..." : "Pilih File Excel"}
                              <input type="file" accept=".xlsx, .xls, .csv" className="hidden" disabled={isUploading} 
                                onChange={(e) => uploadExcel(e, 'soal', row => {
                                    const pertanyaan = String(row.teks_pertanyaan || row.Pertanyaan || row.pertanyaan || row.PERTANYAAN || '').trim();
                                    if (!pertanyaan) return null;

                                    const rawKunci = String(row.Kunci || row.kunci || row.KUNCI || row.kunci_jawaban || 'A').toUpperCase().trim();
                                    const kunciBersih = rawKunci.replace(/[^A-E]/g, '').charAt(0) || 'A';

                                    return {
                                      paket_id: selectedPaket.id,
                                      mapel_id: selectedPaket.mapel_id,
                                      teks_pertanyaan: pertanyaan,
                                      opsi_a: String(row.opsi_a || row.A || row.a || ''),
                                      opsi_b: String(row.opsi_b || row.B || row.b || ''),
                                      opsi_c: String(row.opsi_c || row.C || row.c || ''),
                                      opsi_d: String(row.opsi_d || row.D || row.d || ''),
                                      opsi_e: String(row.opsi_e || row.E || row.e || ''),
                                      kunci_jawaban: kunciBersih,
                                      bobot_nilai: Number(row.Bobot || row.bobot || row.BOBOT || 10),
                                      status: 'publish'
                                    };
                                })} 
                              />
                            </label>
                          </div>
                        </div>

                        <div className="xl:col-span-2 space-y-4">
                          {/* BILAH AKSI PILIH & HAPUS MASSAL */}
                          {soalPaketIni.length > 0 && (
                            <div className="bg-white p-3.5 rounded-lg shadow-sm border border-gray-200 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-10">
                              <label className="flex items-center gap-2.5 cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={soalPaketIni.length > 0 && selectedSoalIds.length === soalPaketIni.length}
                                  onChange={togglePilihSemuaSoal}
                                  className="w-4 h-4 accent-blue-600 rounded cursor-pointer"
                                />
                                <span className="text-sm font-bold text-gray-700">
                                  Pilih Semua Soal ({soalPaketIni.length})
                                </span>
                              </label>

                              {selectedSoalIds.length > 0 && (
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-full">
                                    {selectedSoalIds.length} dipilih
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setSelectedSoalIds([])}
                                    className="bg-gray-100 hover:bg-gray-200 text-gray-700 px-3 py-1.5 rounded-lg text-xs font-bold transition"
                                  >
                                    Batal
                                  </button>
                                  <button
                                    type="button"
                                    onClick={handleHapusSoalTerpilih}
                                    className="bg-red-600 hover:bg-red-700 text-white px-4 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm transition"
                                  >
                                    <Trash2 size={14} /> Hapus Terpilih ({selectedSoalIds.length})
                                  </button>
                                </div>
                              )}
                            </div>
                          )}

                          {soalPaketIni.map((soal, i) => {
                            const isChecked = selectedSoalIds.includes(soal.id);
                            return (
                              <div
                                key={soal.id}
                                className={`bg-white p-5 rounded-lg shadow-sm border-l-4 flex items-start gap-3 transition ${
                                  soal.status === 'publish' ? 'border-emerald-500' : 'border-gray-400 opacity-80'
                                } ${isChecked ? 'ring-2 ring-blue-500 bg-blue-50/20' : ''}`}
                              >
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => togglePilihSoal(soal.id)}
                                  className="w-4 h-4 mt-1 accent-blue-600 rounded cursor-pointer shrink-0"
                                  title="Pilih soal ini"
                                />

                                <div className="flex-1 pr-3 min-w-0">
                                  <div className="flex items-center gap-2 mb-2">
                                    <span className={`text-[10px] px-2 py-0.5 rounded font-black text-white tracking-widest ${soal.status === 'publish' ? 'bg-emerald-500' : 'bg-gray-500'}`}>{soal.status?.toUpperCase()}</span>
                                    <span className="text-xs font-bold text-gray-400">Soal #{i + 1}</span>
                                  </div>
                                  <p className="font-bold text-gray-800 text-sm mb-3 whitespace-pre-line">{soal.teks_pertanyaan}</p>
                                  {soal.gambar_url && <img src={soal.gambar_url} alt="Img" className="max-h-40 mb-4 border rounded-lg p-1 bg-gray-50" />}
                                  <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm text-gray-600">
                                    <span className={soal.kunci_jawaban === 'A' ? 'font-bold text-emerald-600 bg-emerald-50 px-2 rounded' : 'px-2'}>A. {soal.opsi_a}</span>
                                    <span className={soal.kunci_jawaban === 'B' ? 'font-bold text-emerald-600 bg-emerald-50 px-2 rounded' : 'px-2'}>B. {soal.opsi_b}</span>
                                    <span className={soal.kunci_jawaban === 'C' ? 'font-bold text-emerald-600 bg-emerald-50 px-2 rounded' : 'px-2'}>C. {soal.opsi_c}</span>
                                    <span className={soal.kunci_jawaban === 'D' ? 'font-bold text-emerald-600 bg-emerald-50 px-2 rounded' : 'px-2'}>D. {soal.opsi_d}</span>
                                    
                                    {soal.opsi_e && (
                                      <span className={soal.kunci_jawaban === 'E' ? 'font-bold text-emerald-600 bg-emerald-50 px-2 rounded col-span-2' : 'px-2 col-span-2'}>E. {soal.opsi_e}</span>
                                    )}
                                  </div>
                                </div>

                                <div className="flex flex-col gap-2 shrink-0">
                                  <button 
                                    onClick={() => handleEditSoal(soal)} 
                                    className="bg-yellow-50 text-yellow-700 border border-yellow-200 px-3 py-1.5 rounded text-xs font-bold flex items-center justify-center hover:bg-yellow-100 transition shadow-sm"
                                  >
                                    <Edit size={14} className="mr-1" /> Edit
                                  </button>
                                  <button onClick={async () => { await supabase.from('soal').update({status: soal.status === 'publish' ? 'draft' : 'publish'}).eq('id', soal.id); fetchData(true); }} className="bg-white border text-gray-700 px-3 py-1.5 rounded text-xs font-bold hover:bg-gray-50 transition shadow-sm">Jadikan {soal.status === 'publish' ? 'Draft' : 'Publish'}</button>
                                  <button onClick={() => hapusData('soal', soal.id)} className="bg-red-50 text-red-600 px-3 py-1.5 rounded text-xs font-bold flex items-center justify-center hover:bg-red-100 transition"><Trash2 size={14} className="mr-1"/> Hapus</button>
                                </div>
                              </div>
                            );
                          })}
                          {soalPaketIni.length === 0 && <div className="bg-yellow-50 p-10 text-center rounded-xl border border-yellow-200"><p className="font-bold text-yellow-800">Paket ini belum memiliki soal.</p></div>}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* ANALISIS SOAL */}
              {activeTab === 'analisis' && (isAdmin || isGuru) && (
                <div className="bg-white shadow-sm rounded-xl border border-gray-200 p-6">
                  <h3 className="font-bold text-xl text-gray-800 mb-6 flex items-center"><BarChart className="mr-2 text-emerald-600"/> Analisis Butir Soal</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm border-collapse">
                      <thead><tr className="bg-gray-50 border-b"><th className="p-3">Mata Pelajaran</th><th className="p-3">Potongan Soal</th><th className="p-3 text-center">Menjawab Benar</th><th className="p-3 text-center">Menjawab Salah</th><th className="p-3">Tingkat Kesulitan</th></tr></thead>
                      <tbody className="divide-y divide-gray-100">
                        {analisisSoal.map(stat => (
                          <tr key={stat.id} className="hover:bg-gray-50">
                            <td className="p-3 font-bold text-blue-700">{stat.mapel}</td>
                            <td className="p-3 text-gray-600 truncate max-w-xs">{stat.teks}</td>
                            <td className="p-3 text-center font-bold text-emerald-600">{stat.benar}</td>
                            <td className="p-3 text-center font-bold text-red-500">{stat.salah}</td>
                            <td className="p-3 w-48">
                              <div className="w-full bg-gray-200 rounded-full h-2.5 flex items-center justify-between mt-1"><div className={`h-2.5 rounded-full ${stat.persentase > 70 ? 'bg-emerald-500' : stat.persentase > 40 ? 'bg-yellow-400' : 'bg-red-500'}`} style={{width: `${stat.persentase}%`}}></div></div>
                              <span className="text-[10px] text-gray-500">{stat.persentase}% Siswa Benar</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* REKAP NILAI */}
              {activeTab === 'nilai' && (
                <div className="bg-white shadow-sm rounded-xl border border-gray-200 overflow-hidden p-6">
                  <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-4 mb-6">
                    <div>
                      <h3 className="font-bold text-xl text-gray-800 mb-4">Rekapitulasi Nilai Ujian</h3>
                      <div className="flex flex-wrap gap-3">
                        <div><label className="text-xs font-bold block mb-1">Filter Kelas</label><select className="border p-2 rounded text-sm w-40" value={filterKelasNilai} onChange={(e) => setFilterKelasNilai(e.target.value)}><option value="">Semua Kelas</option>{[...new Set(rekapNilai.map(item => item.kelas))].filter(Boolean).map(k => <option key={k} value={k}>{k}</option>)}</select></div>
                        <div><label className="text-xs font-bold block mb-1">Filter Mapel</label><select className="border p-2 rounded text-sm w-48" value={filterMapelNilai} onChange={(e) => setFilterMapelNilai(e.target.value)}><option value="">Semua Mapel</option>{[...new Set(rekapNilai.map(item => item.mapel))].filter(Boolean).map(m => <option key={m} value={m}>{m}</option>)}</select></div>
                      </div>
                    </div>
                    <button onClick={() => exportToExcel(rekapNilai.filter(item => (filterKelasNilai === '' || item.kelas === filterKelasNilai) && (filterMapelNilai === '' || item.mapel === filterMapelNilai)))} className="bg-emerald-600 text-white px-5 py-2.5 rounded-lg font-bold text-sm hover:bg-emerald-700 flex items-center shadow-sm"><Download size={18} className="mr-2" /> Download Excel</button>
                  </div>
                  <div className="overflow-x-auto border rounded-lg">
                    <table className="w-full border-collapse text-left text-sm">
                      <thead className="bg-gray-50 text-gray-700 font-semibold border-b">
                        <tr>
                          <th className="p-4">NISN</th>
                          <th className="p-4">Nama Siswa</th>
                          <th className="p-4">Kelas</th>
                          <th className="p-4">Mata Pelajaran</th>
                          <th className="p-4 text-center">Nilai Akhir</th>
                          <th className="p-4 text-center">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-200">
                        {rekapNilai.filter(item => (filterKelasNilai === '' || item.kelas === filterKelasNilai) && (filterMapelNilai === '' || item.mapel === filterMapelNilai)).map((s, idx) => (
                          <tr key={idx} className="hover:bg-gray-50 transition">
                            <td className="p-4 font-mono text-gray-600">{s.nisn}</td>
                            <td className="p-4 font-bold">{s.nama}</td>
                            <td className="p-4 text-gray-600">{s.kelas}</td>
                            <td className="p-4"><span className="bg-blue-50 text-blue-700 px-2 py-1 rounded text-xs font-bold">{s.mapel}</span></td>
                            <td className="p-4 text-center"><span className="bg-emerald-100 text-emerald-800 px-3 py-1 rounded-full font-bold">{Math.round(s.nilai * 100) / 100}</span></td>
                            <td className="p-4 text-center">
                              <div className="flex items-center justify-center gap-2">
                                <button
                                  onClick={() => handleLihatDetailJawaban(s)}
                                  disabled={loadingDetail}
                                  className="bg-blue-50 text-blue-700 border border-blue-200 px-3 py-1.5 rounded font-bold text-xs flex items-center hover:bg-blue-100 transition whitespace-nowrap"
                                >
                                  <Eye size={13} className="mr-1" /> Detail Jawaban
                                </button>
                                <button
                                  onClick={async () => {
                                    if(!window.confirm(`RESET UJIAN ${s.nama} (${s.mapel})? Jawaban pada mapel ini akan dihapus permanen agar siswa bisa mengerjakan ulang.`)) return;
                                    const soalIdsMapel = Object.keys(s.jawabanMap).map(Number);
                                    if (soalIdsMapel.length > 0) {
                                      await supabase.from('jawaban_siswa').delete().eq('siswa_id', s.siswa_id).in('soal_id', soalIdsMapel);
                                    } else {
                                      await supabase.from('jawaban_siswa').delete().eq('siswa_id', s.siswa_id);
                                    }
                                    await supabase.from('log_pelanggaran').delete().eq('siswa_id', s.siswa_id);
                                    await supabase.from('aktivitas_ujian').delete().eq('siswa_id', s.siswa_id);
                                    alert("Ujian direset.");
                                    fetchData(true);
                                  }}
                                  className="bg-red-100 text-red-700 px-3 py-1.5 rounded font-bold text-xs flex items-center hover:bg-red-200 transition whitespace-nowrap"
                                >
                                  <RefreshCcw size={12} className="mr-1"/> Reset
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* LIVE MONITORING */}
              {activeTab === 'monitoring' && (
                <div className="space-y-6">
                  
                  {/* 1. TABEL AKTIVITAS LIVE */}
                  <div className="bg-white p-4 md:p-6 rounded-xl shadow-sm border border-blue-200 border-t-4 border-t-blue-500">
                    <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
                      <div>
                        <h3 className="font-bold text-xl text-blue-800 flex items-center"><Users size={24} className="mr-2"/> Status Live Peserta Ujian</h3>
                        <p className="text-sm mt-1 text-gray-500">Memonitor siswa yang sedang berada di dalam ruang ujian.</p>
                      </div>
                      <button onClick={() => fetchData(true)} className="bg-gray-100 px-4 py-2 rounded-lg font-bold text-sm hover:bg-gray-200">Refresh Data</button>
                    </div>
                    
                    <div className="overflow-x-auto border rounded-lg">
                      <table className="w-full text-left text-xs md:text-sm border-collapse">
                        <thead><tr className="bg-blue-50 text-blue-800 border-b border-blue-100"><th className="p-3">Ruangan / Mapel</th><th className="p-3">Nama Siswa</th><th className="p-3">Kelas</th><th className="p-3">Mulai</th><th className="p-3">Status</th></tr></thead>
                        <tbody className="divide-y divide-gray-100">
                          {aktivitasSiswa.length === 0 ? (
                            <tr><td colSpan="5" className="p-8 text-center text-gray-500 font-bold">Belum ada siswa yang memulai ujian.</td></tr>
                          ) : (
                            aktivitasSiswa.map((akt) => (
                              <tr key={akt.id} className="hover:bg-blue-50/30">
                                <td className="p-3">
                                  <p className="font-bold text-gray-800">{akt.sesi_ujian?.ruangan?.nama_ruangan || '-'}</p>
                                  <p className="text-xs text-blue-600 font-semibold">{akt.sesi_ujian?.paket_ujian?.mata_pelajaran?.nama_mapel || ''}</p>
                                </td>
                                <td className="p-3 font-bold">{akt.users?.nama_lengkap || '-'}</td>
                                <td className="p-3">{akt.users?.kelas || '-'}</td>
                                <td className="p-3 font-mono text-gray-500">{new Date(akt.waktu_mulai).toLocaleTimeString('id-ID')}</td>
                                <td className="p-3">
                                  <span className={`px-2.5 py-1 rounded-full font-bold text-xs inline-flex items-center ${akt.status === 'Selesai Ujian' ? 'bg-gray-100 text-gray-600' : 'bg-emerald-100 text-emerald-700 animate-pulse'}`}>
                                    {akt.status === 'Selesai Ujian' ? <CheckCircle size={12} className="mr-1 shrink-0"/> : <Eye size={12} className="mr-1 shrink-0"/>}
                                    {akt.status}
                                  </span>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* 2. TABEL LOG PELANGGARAN */}
                  <div className="bg-white p-4 md:p-6 rounded-xl shadow-sm border border-red-200 border-t-4 border-t-red-500">
                    <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
                      <div>
                        <h3 className="font-bold text-xl text-red-800 flex items-center"><Activity size={24} className="mr-2"/> Log Keluar Layar / Pindah Aplikasi</h3>
                        <p className="text-sm mt-1 text-gray-500">Notifikasi HP/browser diabaikan. Split-screen dikunci layar putih, sedangkan keluar layar/aplikasi lebih dari 3,5 detik dicatat diam-diam (peringatan ke-1 sampai ke-3) dan dikumpulkan otomatis pada pelanggaran ke-4.</p>
                      </div>
                    </div>
                    <div className="overflow-x-auto border rounded-lg">
                      <table className="w-full text-left text-xs md:text-sm border-collapse">
                        <thead><tr className="bg-red-50 text-red-800 border-b border-red-100"><th className="p-3">Waktu</th><th className="p-3">Ruangan / Mapel</th><th className="p-3">Nama Siswa</th><th className="p-3">Kelas</th><th className="p-3">Detail Pelanggaran</th></tr></thead>
                        <tbody className="divide-y divide-gray-100">
                          {logPelanggaran.length === 0 ? (
                            <tr><td colSpan="5" className="p-8 text-center text-gray-500 font-bold">Belum ada catatan keluar layar yang terdeteksi.</td></tr>
                          ) : (
                            logPelanggaran.map((log) => (
                              <tr key={log.id} className="hover:bg-red-50/30">
                                <td className="p-3 font-mono text-gray-600 whitespace-nowrap">{new Date(log.waktu).toLocaleTimeString('id-ID')}</td>
                                <td className="p-3">
                                  <p className="font-bold">{log.sesi_ujian?.ruangan?.nama_ruangan || '-'}</p>
                                  <p className="text-xs text-red-600 font-semibold">{log.sesi_ujian?.paket_ujian?.mata_pelajaran?.nama_mapel || ''}</p>
                                </td>
                                <td className="p-3 font-bold">{log.users?.nama_lengkap || '-'}</td>
                                <td className="p-3 whitespace-nowrap">{log.users?.kelas || '-'}</td>
                                <td className="p-3"><span className="bg-red-100 text-red-700 px-2.5 py-1 rounded font-bold text-xs inline-block leading-snug">{log.keterangan}</span></td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                </div>
              )}
            </>
          )}
        </div>
      </main>

      {/* MODAL DETAIL JAWABAN SISWA (BENAR / SALAH PER SOAL) */}
      {detailJawabanModal && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-4xl max-h-[90vh] rounded-2xl shadow-2xl flex flex-col overflow-hidden">
            {/* HEADER MODAL */}
            <div className="p-5 bg-slate-900 text-white flex flex-wrap justify-between items-center gap-4 shrink-0">
              <div>
                <p className="text-xs text-sky-400 font-bold uppercase tracking-wider">{detailJawabanModal.mapel}</p>
                <h3 className="text-xl font-black">{detailJawabanModal.nama}</h3>
                <p className="text-xs text-slate-300 font-mono">NISN: {detailJawabanModal.nisn} • Kelas: {detailJawabanModal.kelas}</p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <div className="bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 px-3 py-1.5 rounded-lg text-xs font-bold">
                  Benar: {detailJawabanModal.totalBenar}
                </div>
                <div className="bg-red-500/20 border border-red-400/40 text-red-300 px-3 py-1.5 rounded-lg text-xs font-bold">
                  Salah: {detailJawabanModal.totalSalah}
                </div>
                {detailJawabanModal.totalKosong > 0 && (
                  <div className="bg-slate-700 text-slate-300 px-3 py-1.5 rounded-lg text-xs font-bold">
                    Kosong: {detailJawabanModal.totalKosong}
                  </div>
                )}
                <div className="bg-yellow-400 text-slate-950 px-3.5 py-1.5 rounded-lg text-xs font-black">
                  Nilai: {Math.round(detailJawabanModal.nilai * 100) / 100}
                </div>
                <button
                  onClick={() => exportDetailJawabanExcel(detailJawabanModal)}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 transition"
                >
                  <Download size={14} /> Excel
                </button>
                <button
                  onClick={() => setDetailJawabanModal(null)}
                  className="bg-slate-700 hover:bg-slate-600 text-white p-1.5 rounded-lg transition"
                  title="Tutup"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* ISI DAFTAR JAWABAN PER SOAL */}
            <div className="p-6 overflow-y-auto space-y-4 bg-slate-50 flex-1">
              {detailJawabanModal.daftarButir.map((butir) => (
                <div
                  key={butir.id}
                  className={`bg-white p-4 rounded-xl border-l-4 shadow-sm ${
                    butir.isBenar ? 'border-emerald-500' : 'border-red-500'
                  }`}
                >
                  <div className="flex flex-wrap justify-between items-center gap-2 mb-2">
                    <span className="text-xs font-bold text-gray-500">Soal #{butir.nomor}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-gray-500">
                        Skor: <strong className="text-gray-800">{Math.round(butir.skorDidapat * 100) / 100}</strong>
                      </span>
                      {butir.isBenar ? (
                        <span className="bg-emerald-100 text-emerald-800 px-2.5 py-0.5 rounded-full text-xs font-bold flex items-center gap-1">
                          <CheckCircle size={13} /> BENAR
                        </span>
                      ) : (
                        <span className="bg-red-100 text-red-700 px-2.5 py-0.5 rounded-full text-xs font-bold flex items-center gap-1">
                          <XCircle size={13} /> {butir.jawabanSiswa ? 'SALAH' : 'TIDAK DIJAWAB'}
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="text-sm font-bold text-gray-800 mb-3 whitespace-pre-line">{butir.teks_pertanyaan}</p>
                  {butir.gambar_url && (
                    <img src={butir.gambar_url} alt="Gambar Soal" className="max-h-36 mb-3 border rounded-lg p-1 bg-gray-50" />
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                    {['A', 'B', 'C', 'D', 'E'].map((opsi) => {
                      const teksOpsi = butir[`opsi_${opsi.toLowerCase()}`];
                      if (!teksOpsi) return null;

                      const isKunci = butir.kunci_jawaban === opsi;
                      const isDipilih = butir.jawabanSiswa === opsi;

                      let styleOpsi = 'bg-gray-50 border-gray-200 text-gray-700';
                      if (isKunci) {
                        styleOpsi = 'bg-emerald-50 border-emerald-400 text-emerald-900 font-bold';
                      } else if (isDipilih && !isKunci) {
                        styleOpsi = 'bg-red-50 border-red-400 text-red-900 font-bold';
                      }

                      return (
                        <div key={opsi} className={`p-2.5 rounded-lg border flex justify-between items-center gap-2 ${styleOpsi}`}>
                          <span>{opsi}. {teksOpsi}</span>
                          <div className="flex gap-1 shrink-0">
                            {isDipilih && (
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${isKunci ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'}`}>
                                Jawaban Siswa
                              </span>
                            )}
                            {isKunci && (
                              <span className="bg-emerald-200 text-emerald-900 px-1.5 py-0.5 rounded text-[10px] font-bold">
                                Kunci
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// =========================================================================
// --- TAMPILAN SOAL SISWA (EXAM MODE: HANYA SPLIT-SCREEN & KELUAR LAYAR) ---
// =========================================================================
const StudentView = ({ currentUser, currentSesi }) => {
  const MAKS_PELANGGARAN = 4;
  const GRACE_PERIOD_MS = 5000;
  const HIDDEN_TOLERANCE_MS = 3500;

  const [soalList, setSoalList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [jawabanSiswa, setJawabanSiswa] = useState({});
  const [raguRagu, setRaguRagu] = useState({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isSelesai, setIsSelesai] = useState(false);
  const [nilaiAkhir, setNilaiAkhir] = useState(0);
  const [showStartModal, setShowStartModal] = useState(false);
  const [showCalmNotice, setShowCalmNotice] = useState(false);
  const [noticeDetail, setNoticeDetail] = useState({ ke: 0, dikumpulkanPaksa: false });
  const [isScreenLocked, setIsScreenLocked] = useState(false);
  
  const [examMulai, setExamMulai] = useState(false);
  const [paketInfo, setPaketInfo] = useState(null);

  const [endTime, setEndTime] = useState(null);
  const [timeLeft, setTimeLeft] = useState(0);

  const examKey = `exam_recovery_${currentUser.id}_${currentSesi.id}_${currentSesi.paket_id || 'default'}`;

  const jawabanRef = useRef(jawabanSiswa);
  const soalListRef = useRef(soalList);
  const strikesRef = useRef(0);
  const lastViolationAtRef = useRef(0);
  const examStartedAtRef = useRef(0);
  const fullscreenSupportedRef = useRef(false);
  const hiddenTimerRef = useRef(null);
  const wakeLockRef = useRef(null);
  const isSubmittingRef = useRef(false);

  useEffect(() => { jawabanRef.current = jawabanSiswa; }, [jawabanSiswa]);
  useEffect(() => { soalListRef.current = soalList; }, [soalList]);

  const masukLayarPenuh = async () => {
    try {
      const el = document.documentElement;
      if (el.requestFullscreen) {
        if (!document.fullscreenElement) {
          await el.requestFullscreen();
        }
        fullscreenSupportedRef.current = true;
      }
      setIsScreenLocked(false);
    } catch (e) {
      // Jika perangkat (mis. iPhone Safari) menolak requestFullscreen, jangan jebak siswa di layar putih
      fullscreenSupportedRef.current = false;
      setIsScreenLocked(false);
    }
  };

  // Wake Lock agar layar HP tidak redup/tidur sendiri
  useEffect(() => {
    const aktifkanWakeLock = async () => {
      try {
        if ('wakeLock' in navigator && examMulai && !isSelesai && document.visibilityState === 'visible') {
          wakeLockRef.current = await navigator.wakeLock.request('screen');
        }
      } catch (err) {}
    };

    if (examMulai && !isSelesai) {
      aktifkanWakeLock();
      document.addEventListener('visibilitychange', aktifkanWakeLock);
    }

    return () => {
      document.removeEventListener('visibilitychange', aktifkanWakeLock);
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, [examMulai, isSelesai]);

  // ATURAN 1: Deteksi Split-Screen atau Keluar Fullscreen (Kunci Layar Putih Tanpa Mengurangi Kuota)
  useEffect(() => {
    if (!examMulai || isSelesai) return;

    const cekKondisiLayar = () => {
      // Abaikan 5 detik pertama setelah masuk ujian agar transisi fullscreen tidak salah baca
      if (Date.now() - examStartedAtRef.current < GRACE_PERIOD_MS) return;

      const exitedFullscreen = fullscreenSupportedRef.current && !document.fullscreenElement;
      const isSplitScreen =
        window.screen?.availWidth > 0 &&
        (window.innerWidth < window.screen.availWidth * 0.78 ||
          window.innerHeight < window.screen.availHeight * 0.58);

      setIsScreenLocked(exitedFullscreen || isSplitScreen);
    };

    document.addEventListener('fullscreenchange', cekKondisiLayar);
    window.addEventListener('resize', cekKondisiLayar);

    return () => {
      document.removeEventListener('fullscreenchange', cekKondisiLayar);
      window.removeEventListener('resize', cekKondisiLayar);
    };
  }, [examMulai, isSelesai]);

  // Pencatatan pelanggaran diam-diam (tanpa suara) jika benar-benar keluar layar > 3.5 detik
  const catatPelanggaranSenyap = async (jenisAktivitas) => {
    if (isSelesai || !examMulai || isSubmittingRef.current) return;

    const now = Date.now();
    if (now - lastViolationAtRef.current < 4000) return;
    lastViolationAtRef.current = now;

    const nextStrike = strikesRef.current + 1;
    strikesRef.current = nextStrike;
    localStorage.setItem(`${examKey}_strikes`, String(nextStrike));

    const akanAutoSubmit = nextStrike >= MAKS_PELANGGARAN;
    setNoticeDetail({ ke: nextStrike, dikumpulkanPaksa: akanAutoSubmit });

    await supabase.from('log_pelanggaran').insert({
      siswa_id: currentUser.id,
      sesi_ujian_id: currentSesi.id,
      waktu: new Date().toISOString(),
      keterangan: `${jenisAktivitas} (${nextStrike}/${MAKS_PELANGGARAN})`
    });

    if (akanAutoSubmit) {
      await handleKirimJawaban(true, true);
    } else {
      setShowCalmNotice(true);
    }
  };

  // ATURAN 2: Hanya deteksi jika halaman benar-benar disembunyikan (pindah tab / keluar aplikasi)
  // Notifikasi browser atau pop-up sistem TIDAK memicu event ini.
  useEffect(() => {
    if (!examMulai || isSelesai) return;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (Date.now() - examStartedAtRef.current < GRACE_PERIOD_MS) return;

        if (hiddenTimerRef.current) clearTimeout(hiddenTimerRef.current);
        hiddenTimerRef.current = setTimeout(() => {
          catatPelanggaranSenyap('Keluar Layar / Pindah Aplikasi Ujian');
        }, HIDDEN_TOLERANCE_MS);
      } else {
        if (hiddenTimerRef.current) {
          clearTimeout(hiddenTimerRef.current);
          hiddenTimerRef.current = null;
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (hiddenTimerRef.current) clearTimeout(hiddenTimerRef.current);
    };
  }, [isSelesai, examMulai, currentUser.id, currentSesi.id]);

  useEffect(() => {
    const initExam = async () => {
      if (currentSesi.paket_id) {
         const { data: dPaket } = await supabase.from('paket_ujian').select('kelas_jurusan, mata_pelajaran(nama_mapel)').eq('id', currentSesi.paket_id).single();
         if (dPaket) setPaketInfo(dPaket);
      }

      const savedStrikes = Number(localStorage.getItem(`${examKey}_strikes`) || 0);
      strikesRef.current = savedStrikes;

      let savedData = null;
      try {
        savedData = JSON.parse(localStorage.getItem(examKey));
      } catch (e) {
        localStorage.removeItem(examKey);
      }

      const { data } = await supabase.from('soal').select('*').eq('paket_id', currentSesi.paket_id).limit(1000);
      
      if (data) {
        const publishedSoal = data.filter(s => s.status?.toLowerCase() === 'publish');

        if (publishedSoal.length > 0) {
          const publishedIds = publishedSoal.map(s => s.id);
          const { data: existingAnswers } = await supabase
            .from('jawaban_siswa')
            .select('id, soal_id, jawaban_dipilih')
            .eq('siswa_id', currentUser.id)
            .in('soal_id', publishedIds)
            .order('id', { ascending: true });

          if (existingAnswers && existingAnswers.length > 0) {
            let skorSudahAda = 0;
            existingAnswers.forEach(a => {
              const soalObj = publishedSoal.find(s => s.id === a.soal_id);
              if (soalObj && a.jawaban_dipilih === soalObj.kunci_jawaban) {
                skorSudahAda += Number(soalObj.bobot_nilai || 0);
              }
            });
            setNilaiAkhir(Math.round(skorSudahAda * 100) / 100);
            setIsSelesai(true);
            setLoading(false);
            return;
          }

          let processedSoal = [];
          if (savedData && Array.isArray(savedData.shuffledSoal) && savedData.shuffledSoal.length > 0) {
             processedSoal = savedData.shuffledSoal.map(item => ({
               ...item,
               shuffledOptions: Array.isArray(item?.shuffledOptions) && item.shuffledOptions.length === 5
                 ? item.shuffledOptions
                 : ['A', 'B', 'C', 'D', 'E']
             }));
             setJawabanSiswa(savedData.jawabanSiswa || {});
             setRaguRagu(savedData.raguRagu || {});
          } else {
             processedSoal = publishedSoal.sort(() => Math.random() - 0.5).map(soal => ({
                ...soal, shuffledOptions: ['A', 'B', 'C', 'D', 'E'].sort(() => Math.random() - 0.5) 
             }));
          }
          setSoalList(processedSoal);
        }
      }

      const rawSavedEndTime = localStorage.getItem(`${examKey}_endTime`);
      if (rawSavedEndTime) {
        const parsedEndTime = Number(rawSavedEndTime);
        if (Number.isFinite(parsedEndTime) && parsedEndTime > Date.now()) {
          examStartedAtRef.current = Date.now();
          setEndTime(parsedEndTime);
          setTimeLeft(Math.max(1, Math.floor((parsedEndTime - Date.now()) / 1000)));
          setExamMulai(true);
        } else {
          localStorage.removeItem(`${examKey}_endTime`);
        }
      }
      
      setLoading(false);
    };
    initExam();
  }, [currentSesi]);

  useEffect(() => {
    if (soalList.length > 0 && examMulai && !isSelesai) {
       try {
         localStorage.setItem(examKey, JSON.stringify({ jawabanSiswa, raguRagu, shuffledSoal: soalList }));
       } catch (e) {}
    }
  }, [jawabanSiswa, raguRagu, soalList, isSelesai, examMulai]);

  useEffect(() => {
    if (!Number.isFinite(endTime) || endTime <= 0 || isSelesai || !examMulai) return;

    const updateCountdown = () => {
      const distance = endTime - Date.now();
      if (distance <= 0) {
        clearInterval(interval);
        setTimeLeft(0);
        handleKirimJawaban(true, false);
      } else {
        setTimeLeft(Math.floor(distance / 1000));
      }
    };

    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);
    return () => clearInterval(interval);
  }, [endTime, isSelesai, examMulai]);

  const formatTime = (seconds) => {
    const safeSeconds = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
    const h = Math.floor(safeSeconds / 3600);
    const m = Math.floor((safeSeconds % 3600) / 60);
    const s = safeSeconds % 60;
    return `${h > 0 ? h + ':' : ''}${m < 10 ? '0'+m : m}:${s < 10 ? '0'+s : s}`;
  };

  const handleMulaiUjianClick = () => {
     if (soalList.length === 0) {
        alert("Soal belum tersedia/belum dipublish oleh Guru!"); return;
     }
     setShowStartModal(true);
  };

  const konfirmasiMulaiUjian = async () => {
     setShowStartModal(false);
     examStartedAtRef.current = Date.now();
     await masukLayarPenuh();

     const durasiMenit = Math.max(1, Number(currentSesi.durasi_menit) || 90);
     const newEndTime = Date.now() + (durasiMenit * 60000);
     localStorage.setItem(`${examKey}_endTime`, String(newEndTime));
     setTimeLeft(durasiMenit * 60);
     setEndTime(newEndTime);
     setExamMulai(true);

     const { data: cekAkt } = await supabase
       .from('aktivitas_ujian')
       .select('id')
       .eq('siswa_id', currentUser.id)
       .eq('sesi_ujian_id', currentSesi.id);

     if (!cekAkt || cekAkt.length === 0) {
       await supabase.from('aktivitas_ujian').insert({
         siswa_id: currentUser.id,
         sesi_ujian_id: currentSesi.id,
         waktu_mulai: new Date().toISOString(),
         status: 'Sedang Mengerjakan'
       });
     } else {
       await supabase
         .from('aktivitas_ujian')
         .update({
           status: 'Sedang Mengerjakan',
           waktu_mulai: new Date().toISOString()
         })
         .eq('siswa_id', currentUser.id)
         .eq('sesi_ujian_id', currentSesi.id);
     }
  };

  const handlePilihJawaban = (soalId, originalOptionLetter) => setJawabanSiswa({ ...jawabanSiswa, [soalId]: originalOptionLetter });
  const handleToggleRagu = (soalId) => setRaguRagu({ ...raguRagu, [soalId]: !raguRagu[soalId] });

  const handleKirimJawaban = async (isAutoSubmit = false, karenaPelanggaran = false) => {
    if (isSubmittingRef.current) return;

    const currentSoalList = soalListRef.current;
    const currentJawaban = jawabanRef.current;

    if (!isAutoSubmit) {
       if (currentSoalList.some(soal => raguRagu[soal.id])) { alert("Hilangkan tanda ragu-ragu terlebih dahulu!"); return; }
       
       const dijawab = Object.keys(currentJawaban).length;
       const total = currentSoalList.length;
       
       if (dijawab < total) {
           if (!window.confirm(`PERHATIAN!\n\nAda ${total - dijawab} soal yang BELUM dijawab. Soal yang kosong akan otomatis bernilai 0.\n\nApakah Anda benar-benar yakin ingin mengumpulkan jawaban sekarang?`)) return;
       } else {
           if (!window.confirm("Yakin ingin mengumpulkan jawaban? Pastikan semua sudah diperiksa kembali.")) return;
       }
    }

    isSubmittingRef.current = true;

    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }

    let totalNilai = 0;
    currentSoalList.forEach(soal => { if (currentJawaban[soal.id] === soal.kunci_jawaban) { totalNilai += Number(soal.bobot_nilai || 0); } });
    const nilaiBulat = Math.round(totalNilai * 100) / 100;
    setNilaiAkhir(nilaiBulat);

    const soalIdsPaket = currentSoalList.map(s => s.id);
    if (soalIdsPaket.length > 0) {
      await supabase
        .from('jawaban_siswa')
        .delete()
        .eq('siswa_id', currentUser.id)
        .in('soal_id', soalIdsPaket);
    }

    const dataUntukDisimpan = Object.keys(currentJawaban).map(soalId => ({ siswa_id: currentUser.id, sesi_ujian_id: currentSesi.id, soal_id: parseInt(soalId), jawaban_dipilih: currentJawaban[soalId] }));
    if (dataUntukDisimpan.length > 0) {
      await supabase.from('jawaban_siswa').insert(dataUntukDisimpan);
    }

    await supabase
      .from('aktivitas_ujian')
      .update({ status: karenaPelanggaran ? 'Auto-Submit (Keluar Layar Ujian)' : 'Selesai Ujian' })
      .eq('siswa_id', currentUser.id)
      .eq('sesi_ujian_id', currentSesi.id);
    
    localStorage.removeItem(examKey);
    localStorage.removeItem(`${examKey}_endTime`);
    localStorage.removeItem(`${examKey}_strikes`);
    setShowCalmNotice(false);
    setIsScreenLocked(false);
    setIsSelesai(true);
  };

  if (loading) return <div className="p-10 text-center font-bold text-emerald-600">Mempersiapkan Lingkungan Ujian...</div>;
  
  if (isSelesai) {
    let EmoticonIcon = Flame;
    let message = "Jangan menyerah!";
    let subMessage = "Terus belajar dan tingkatkan lagi pemahamanmu. Kamu pasti bisa lebih baik di kesempatan berikutnya!";
    let colorClass = "text-orange-500";
    let bgClass = "bg-orange-50 border-orange-200";

    if (noticeDetail.dikumpulkanPaksa) {
        EmoticonIcon = ShieldAlert;
        message = "Ujian Dikumpulkan Otomatis";
        subMessage = "Sistem mendeteksi Anda meninggalkan layar ujian hingga batas maksimal. Jawaban terakhir Anda telah otomatis tersimpan dan dikumpulkan.";
        colorClass = "text-slate-700";
        bgClass = "bg-slate-100 border-slate-300";
    } else if (nilaiAkhir >= 85) { 
        EmoticonIcon = Award; 
        message = "Luar Biasa!"; 
        subMessage = "Pertahankan prestasimu yang gemilang ini. Kamu telah menguasai materi dengan sangat baik!";
        colorClass = "text-blue-600"; 
        bgClass = "bg-blue-50 border-blue-200";
    } else if (nilaiAkhir >= 70) { 
        EmoticonIcon = ThumbsUp; 
        message = "Kerja Bagus!"; 
        subMessage = "Kamu sudah berusaha dengan baik. Sedikit lagi menuju sempurna, terus pertahankan belajarmu.";
        colorClass = "text-emerald-600"; 
        bgClass = "bg-emerald-50 border-emerald-200";
    }

    return (
      <div className="max-w-2xl mx-auto mt-10 p-6 pb-24">
        <div className={`bg-white rounded-2xl shadow-xl overflow-hidden border-t-8 ${noticeDetail.dikumpulkanPaksa ? 'border-slate-700' : (nilaiAkhir >= 85 ? 'border-blue-500' : nilaiAkhir >= 70 ? 'border-emerald-500' : 'border-orange-500')}`}>
           <div className="p-8 text-center border-b border-gray-100">
               <EmoticonIcon className={`w-24 h-24 mx-auto mb-4 ${colorClass}`} />
               <h2 className={`text-3xl font-black mb-2 ${colorClass}`}>{message}</h2>
               <p className="text-gray-600 max-w-md mx-auto">{subMessage}</p>
           </div>
           
           <div className="p-8">
              <h3 className="text-sm font-bold text-gray-400 uppercase tracking-wider mb-4">Ringkasan Hasil Ujian</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                 <div className="space-y-3">
                    <div><p className="text-xs font-bold text-gray-500">NAMA SISWA</p><p className="font-bold text-gray-800">{currentUser.nama_lengkap}</p></div>
                    <div><p className="text-xs font-bold text-gray-500">NISN</p><p className="font-mono text-gray-800">{currentUser.nisn_nip}</p></div>
                    <div><p className="text-xs font-bold text-gray-500">KELAS</p><p className="font-bold text-gray-800">{currentUser.kelas}</p></div>
                 </div>
                 <div className="space-y-3">
                    <div><p className="text-xs font-bold text-gray-500">MATA PELAJARAN</p><p className="font-bold text-gray-800">{paketInfo?.mata_pelajaran?.nama_mapel || '-'}</p></div>
                    <div><p className="text-xs font-bold text-gray-500">NILAI AKHIR</p>
                      <div className={`mt-1 inline-block px-6 py-2 rounded-lg border ${bgClass}`}>
                        <span className={`text-4xl font-black ${colorClass}`}>{nilaiAkhir}</span>
                      </div>
                    </div>
                 </div>
              </div>
           </div>
           <div className="bg-gray-50 p-6 text-center">
              <button onClick={() => window.location.reload()} className="bg-gray-800 text-white px-8 py-3 rounded-full font-bold shadow-md hover:bg-gray-900 transition">Selesai & Keluar</button>
           </div>
        </div>
      </div>
    );
  }

  if (!examMulai) {
     return (
        <div className="max-w-4xl mx-auto p-4 md:p-6 mt-6 pb-24">
           {/* MODAL KONFIRMASI DALAM HALAMAN (TANPA POP-UP BROWSER) */}
           {showStartModal && (
             <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
               <div className="bg-white max-w-md w-full rounded-2xl p-6 shadow-2xl space-y-4">
                 <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
                   <Maximize2 size={24} />
                 </div>
                 <h3 className="text-xl font-black text-center text-gray-900">Mulai Ujian Sekarang?</h3>
                 <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs text-slate-700 space-y-1.5 leading-relaxed">
                   <p>• Layar otomatis masuk ke mode <strong>Layar Penuh</strong>.</p>
                   <p>• Jika membuka <strong>split-screen</strong>, tampilan soal akan terkunci layar putih sampai dikembalikan ke layar penuh.</p>
                   <p>• Jika <strong>keluar dari layar ujian / pindah aplikasi</strong>, sistem mencatat ke Pengawas (peringatan 1–3, pelanggaran ke-4 otomatis dikumpulkan).</p>
                 </div>
                 <div className="flex gap-3 pt-1">
                   <button
                     type="button"
                     onClick={() => setShowStartModal(false)}
                     className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold py-2.5 rounded-xl text-sm transition"
                   >
                     Batal
                   </button>
                   <button
                     type="button"
                     onClick={konfirmasiMulaiUjian}
                     className="flex-1 bg-blue-600 hover:bg-blue-700 text-white font-bold py-2.5 rounded-xl text-sm transition"
                   >
                     Mulai Ujian
                   </button>
                 </div>
               </div>
             </div>
           )}

           <div className="bg-white rounded-2xl shadow-md border border-gray-200 overflow-hidden mb-8 flex flex-col md:flex-row">
              <div className="bg-blue-600 text-white p-8 md:w-1/3 flex flex-col justify-center items-center text-center">
                  <div className="bg-white/20 p-4 rounded-full mb-4">
                     <Users size={48} className="text-white" />
                  </div>
                  <h3 className="text-xl font-bold mb-1">{currentUser.nama_lengkap}</h3>
                  <p className="text-blue-200 font-mono mb-2">{currentUser.nisn_nip}</p>
                  <span className="bg-blue-800 px-3 py-1 rounded-full text-xs font-bold">{currentUser.kelas}</span>
              </div>
              <div className="p-8 md:w-2/3 flex flex-col justify-center">
                  <h2 className="text-2xl font-black text-gray-800 mb-4 flex items-center"><Info className="mr-2 text-blue-500"/> Mode Ujian Layar Penuh</h2>
                  <p className="text-gray-600 mb-3 leading-relaxed">
                     Setelah menekan tombol <strong>Kerjakan</strong>, sistem mengaktifkan <strong>Mode Layar Penuh (Exam Lock)</strong> agar pengerjaan ujian tetap fokus.
                  </p>
                  <div className="bg-slate-100 border border-slate-300 rounded-xl p-4 mb-5 text-sm text-slate-800 space-y-1">
                     <p className="font-bold">Tata Tertib Sistem:</p>
                     <p>• Dilarang menggunakan split-screen, keluar layar penuh, atau berpindah ke aplikasi lain.</p>
                     <p>• Keluar dari layar ujian tercatat otomatis ke Pengawas (peringatan 1–3, pelanggaran ke-4 ujian dikumpulkan otomatis).</p>
                  </div>
                  <p className="font-bold text-blue-600 text-lg">Selamat mengerjakan dan semoga sukses!</p>
              </div>
           </div>

           <div className="bg-white rounded-2xl shadow-md border border-gray-200 overflow-hidden">
              <div className="p-5 bg-gray-50 border-b">
                 <h2 className="text-lg font-bold text-gray-800">Daftar Ujian Anda</h2>
              </div>
              <div className="p-5">
                 <div className="overflow-x-auto border rounded-xl">
                    <table className="w-full text-left text-sm">
                       <thead className="bg-gray-50 border-b">
                          <tr><th className="p-4 text-center">No</th><th className="p-4">Mata Pelajaran</th><th className="p-4">Target Kelas</th><th className="p-4">Durasi Ujian</th><th className="p-4 text-center">Aksi</th></tr>
                       </thead>
                       <tbody className="divide-y divide-gray-100">
                          <tr className="hover:bg-yellow-50/30 transition">
                             <td className="p-4 text-center font-bold">1</td>
                             <td className="p-4 font-bold text-gray-800 text-lg">{paketInfo?.mata_pelajaran?.nama_mapel || 'Paket Ujian Belum Diset'}</td>
                             <td className="p-4 font-medium text-gray-600">{paketInfo?.kelas_jurusan || '-'}</td>
                             <td className="p-4 font-mono font-bold text-gray-700">{currentSesi.durasi_menit || 90} Menit</td>
                             <td className="p-4 flex justify-center">
                                <button onClick={handleMulaiUjianClick} className="bg-yellow-400 hover:bg-yellow-500 text-yellow-900 font-bold px-6 py-2.5 rounded shadow-sm flex items-center transition transform hover:scale-105">
                                   <PlayCircle size={16} className="mr-2" /> Kerjakan
                                </button>
                             </td>
                          </tr>
                       </tbody>
                    </table>
                 </div>
              </div>
           </div>
        </div>
     );
  }

  const safeIndex = soalList.length > 0 ? Math.min(Math.max(0, currentIndex), soalList.length - 1) : 0;
  const soalAktif = soalList[safeIndex];
  const opsiUrutan = Array.isArray(soalAktif?.shuffledOptions) && soalAktif.shuffledOptions.length === 5
    ? soalAktif.shuffledOptions
    : ['A', 'B', 'C', 'D', 'E'];

  return (
    <ExamErrorBoundary
      onRecover={() => setCurrentIndex(0)}
      onForceSubmit={() => handleKirimJawaban(true, false)}
    >
      <div
        onContextMenu={(e) => e.preventDefault()}
        onCopy={(e) => e.preventDefault()}
        onCut={(e) => e.preventDefault()}
        className="max-w-6xl mx-auto p-4 md:p-6 pb-24 relative select-none overscroll-none"
      >
        {/* LAYAR PUTIH KUNCI FULLSCREEN / SPLIT-SCREEN & PERINGATAN KELUAR LAYAR */}
        {(isScreenLocked || showCalmNotice) && (
          <div className="fixed inset-0 bg-white z-50 flex flex-col items-center justify-center p-6 text-center">
            <div className="bg-slate-50 border border-slate-200 max-w-md w-full rounded-2xl p-6 shadow-lg space-y-4">
              <div className="w-14 h-14 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
                <Maximize2 size={28} />
              </div>
              <h2 className="text-xl font-black text-slate-900">
                {showCalmNotice ? `Peringatan Keluar Layar (${noticeDetail.ke}/${MAKS_PELANGGARAN})` : 'Tampilan Layar Penuh Diperlukan'}
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                {showCalmNotice
                  ? `Sistem mencatat Anda meninggalkan layar ujian ke Pengawas (${noticeDetail.ke}/${MAKS_PELANGGARAN}). Jika keluar layar ${Math.max(1, MAKS_PELANGGARAN - noticeDetail.ke)} kali lagi, ujian akan otomatis dikumpulkan.`
                  : 'Ujian tidak dapat dikerjakan dalam mode split-screen atau layar kecil. Tutup split-screen lalu tekan tombol di bawah untuk melanjutkan.'}
              </p>
              <button
                onClick={() => {
                  setShowCalmNotice(false);
                  masukLayarPenuh();
                }}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 px-6 rounded-xl transition"
              >
                Kembali ke Layar Penuh Ujian
              </button>
            </div>
          </div>
        )}

        <div className="bg-white p-4 rounded-lg shadow border border-gray-200 mb-6 flex flex-col md:flex-row justify-between items-center gap-4">
            <div><h2 className="text-xl font-bold text-gray-800">{paketInfo?.mata_pelajaran?.nama_mapel}</h2><p className="text-sm text-gray-600">Peserta: <span className="font-bold text-blue-600">{currentUser?.nama_lengkap}</span></p></div>
            <div className="flex flex-wrap items-center gap-2.5">
               <div className="bg-slate-100 text-slate-700 px-3 py-2 rounded-lg font-bold text-xs flex items-center border border-slate-200">
                 <ShieldAlert size={14} className="mr-1.5 text-blue-600" /> Exam Lock Aktif
               </div>
               <div className="bg-red-50 text-red-700 px-4 py-2 rounded-lg font-mono font-bold flex items-center border border-red-200"><Timer size={18} className="mr-2 animate-pulse" /> {formatTime(timeLeft)}</div>
               <div className="bg-gray-800 text-white px-4 py-2 rounded-lg font-mono font-bold text-sm">Terjawab: {Object.keys(jawabanSiswa).length} / {soalList.length}</div>
            </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
          <div className="lg:col-span-3 flex flex-col justify-between bg-white shadow rounded-xl border border-gray-200 min-h-[450px]">
            {soalAktif ? (
              <div className="p-6 flex flex-col">
                <div className="bg-emerald-50 text-emerald-800 font-bold px-4 py-2 rounded mb-5 text-sm w-fit">SOAL NOMOR {safeIndex + 1}</div>
                {soalAktif.gambar_url && (
                  <div className="mb-5 p-2 border border-gray-200 rounded-xl bg-white w-fit max-w-full shadow-sm">
                    <img
                      src={soalAktif.gambar_url}
                      alt="Gambar Soal"
                      loading="lazy"
                      decoding="async"
                      draggable={false}
                      onError={(e) => { e.currentTarget.style.display = 'none'; }}
                      className="max-h-72 w-auto object-contain rounded-lg"
                    />
                  </div>
                )}
                <p className="text-lg font-medium text-gray-900 mb-6 whitespace-pre-line text-left">{String(soalAktif.teks_pertanyaan || '')}</p>
                
                <div className="space-y-3">
                  {['A', 'B', 'C', 'D', 'E'].map((displayLabel, index) => {
                    const originalOptionLetter = opsiUrutan[index] || displayLabel; 
                    const rawOptionText = soalAktif[`opsi_${originalOptionLetter.toLowerCase()}`];
                    const optionText = rawOptionText !== null && rawOptionText !== undefined ? String(rawOptionText) : '';
                    const isSelected = jawabanSiswa[soalAktif.id] === originalOptionLetter;
                    return (
                      <label key={displayLabel} className={`flex items-center p-4 border rounded-xl cursor-pointer transition ${isSelected ? 'bg-emerald-50 border-emerald-500 ring-2' : 'hover:bg-gray-50'}`}>
                        <input type="radio" name={`soal-${soalAktif.id}`} value={originalOptionLetter} checked={isSelected} className="w-4 h-4 text-emerald-600" onChange={() => handlePilihJawaban(soalAktif.id, originalOptionLetter)} />
                        <span className="ml-3 font-bold mr-2 text-gray-700">{displayLabel}.</span><span className="text-gray-900">{optionText}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="p-8 text-center text-gray-500 font-bold">Butir soal tidak ditemukan.</div>
            )}

            <div className="bg-gray-50 p-4 border-t flex flex-wrap justify-between items-center gap-2">
              <button disabled={safeIndex === 0} onClick={() => setCurrentIndex(prev => Math.max(0, prev - 1))} className="bg-white border px-4 py-2.5 rounded-lg font-semibold text-sm flex items-center hover:bg-gray-100 disabled:opacity-40"><ChevronLeft size={16} className="mr-1" /> Sebelumnya</button>
              {soalAktif && (
                <button onClick={() => handleToggleRagu(soalAktif.id)} className={`px-5 py-2.5 rounded-lg font-bold text-sm flex items-center border transition ${raguRagu[soalAktif.id] ? 'bg-yellow-500 text-white' : 'bg-yellow-100 text-yellow-800'}`}>Ragu-Ragu</button>
              )}
              {safeIndex < soalList.length - 1 ? (
                <button onClick={() => setCurrentIndex(prev => Math.min(soalList.length - 1, prev + 1))} className="bg-emerald-600 text-white px-5 py-2.5 rounded-lg font-semibold text-sm flex items-center hover:bg-emerald-700">Berikutnya <ChevronRight size={16} className="ml-1" /></button>
              ) : (
                <button onClick={() => handleKirimJawaban(false, false)} className="bg-blue-600 text-white px-6 py-2.5 rounded-lg font-bold text-sm hover:bg-blue-700 shadow-md">Selesai Ujian</button>
              )}
            </div>
          </div>
          
          <div className="bg-white shadow rounded-xl border border-gray-200 p-5 flex flex-col justify-between min-h-[300px] gap-5">
            <div>
              <h3 className="text-sm font-bold text-gray-700 uppercase tracking-wider mb-4 flex items-center"><HelpCircle size={16} className="mr-2" /> Peta Navigasi</h3>
              <div className="grid grid-cols-5 gap-2">
                {soalList.map((soal, index) => {
                  let btnClass = "bg-gray-100 text-gray-700 hover:bg-gray-200";
                  if (raguRagu[soal.id]) btnClass = "bg-yellow-500 text-white";
                  else if (jawabanSiswa[soal.id]) btnClass = "bg-emerald-600 text-white";
                  const isActive = safeIndex === index ? 'ring-4 ring-emerald-500/30 border-emerald-500 font-black' : '';
                  return <button key={soal.id} onClick={() => setCurrentIndex(index)} className={`h-11 border rounded-lg text-sm font-bold flex items-center justify-center transition-all ${btnClass} ${isActive}`}>{index + 1}</button>;
                })}
              </div>
            </div>

            <button
              onClick={() => handleKirimJawaban(false, false)}
              className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 px-4 rounded-xl text-sm shadow-sm transition"
            >
              Selesai & Kumpulkan Ujian
            </button>
          </div>
        </div>
      </div>
    </ExamErrorBoundary>
  );
};

// =========================================================================
// --- KOMPONEN ROOT / UTAMA ---
// =========================================================================
export default function CBTSystem() {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [currentSesi, setCurrentSesi] = useState(null);
  const [loginData, setLoginData] = useState({ nisn: '', password: '', token: '' });

  const handleLogin = async (e) => {
    e.preventDefault();
    const cleanNisn = loginData.nisn.trim();
    const cleanPass = loginData.password.trim();
    const cleanToken = loginData.token.trim().toUpperCase();

    const { data: user, error } = await supabase
      .from('users')
      .select('*')
      .eq('nisn_nip', cleanNisn)
      .eq('password_text', cleanPass)
      .single();

    if (error || !user) { alert("NISN/NIP/Username atau Password salah!"); return; }
    const userRole = user.role.toLowerCase().trim();

    if (userRole === 'siswa') {
      if (!cleanToken) { alert("Masukkan Token Ujian terlebih dahulu!"); return; }

      const { data: sesiList, error: sesiError } = await supabase
        .from('sesi_ujian')
        .select('*')
        .eq('token_ujian', cleanToken)
        .eq('status', 'berjalan')
        .limit(1);

      const sesi = sesiList?.[0];
      if (sesiError || !sesi) {
        alert("Token ujian tidak valid atau Ujian sedang ditutup! Pastikan tidak ada spasi pada token dan status ruangan sudah Berjalan.");
        return;
      }
      if (!sesi.paket_id) {
        alert("Paket soal untuk ruangan ini belum dipilih oleh Admin/Proktor!");
        return;
      }
      setCurrentSesi(sesi);
    }
    
    setCurrentUser({ ...user, role: userRole });
    setIsLoggedIn(true);
  };

 if (!isLoggedIn) {
    return (
      <div className="min-h-screen bg-[#f0f4f8] flex items-center justify-center p-4">
        <div className="bg-white w-full max-w-md rounded-[32px] shadow-lg overflow-hidden relative">
          
          <div className="h-3 bg-[#008751] w-full absolute top-0 left-0"></div>

          <div className="p-8 pt-10 flex flex-col items-center">
            <img src={logoSekolah} alt="Logo SMK Samudera Buana" className="w-24 h-auto object-contain mb-4" />
            
            <h1 className="text-2xl font-bold text-[#0077b6] text-center mb-1">PORTAL SMK SAMUDERA BUANA</h1>
            <p className="text-gray-500 text-sm text-center mb-8">Login siswa, guru, atau admin</p>

            <form onSubmit={handleLogin} className="w-full space-y-4">
              <input 
                type="text" 
                required 
                placeholder="Masukkan Username / NISN" 
                value={loginData.nisn} 
                onChange={e => setLoginData({...loginData, nisn: e.target.value})} 
                className="w-full px-4 py-3 rounded-xl border border-gray-300 bg-white text-gray-700 focus:outline-none focus:ring-2 focus:ring-[#0077b6] focus:border-transparent placeholder-gray-400" 
              />
              
              <input 
                type="password" 
                required 
                placeholder="Masukkan Password" 
                value={loginData.password} 
                onChange={e => setLoginData({...loginData, password: e.target.value})} 
                className="w-full px-4 py-3 rounded-xl border border-gray-300 bg-white text-gray-700 focus:outline-none focus:ring-2 focus:ring-[#0077b6] focus:border-transparent placeholder-gray-400" 
              />

              <div className="pt-2">
                <input 
                  type="text" 
                  placeholder="Token Ujian (Khusus Siswa)" 
                  value={loginData.token} 
                  onChange={e => setLoginData({...loginData, token: e.target.value.toUpperCase()})} 
                  className="w-full px-4 py-3 rounded-xl border border-gray-300 bg-white text-gray-700 focus:outline-none focus:ring-2 focus:ring-[#0077b6] focus:border-transparent placeholder-gray-400" 
                />
                <p className="text-center text-[10px] text-gray-400 font-medium mt-1">
                  *Kosongkan Token Ujian jika masuk sebagai Guru/Admin
                </p>
              </div>

              <button 
                type="submit" 
                className="w-full bg-[#0077b6] hover:bg-[#025f92] text-white font-bold py-3 px-4 rounded-xl transition-all duration-200 mt-2 tracking-wide"
              >
                LOGIN
              </button>
            </form>

            <div className="w-full border-t border-gray-100 mt-8 pt-4">
              <p className="text-center text-xs text-gray-400 font-medium">Copyright © rzwann_m</p>
            </div>

          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-slate-50 font-sans text-slate-800 overscroll-none">
      
      {/* NAVBAR ATAS */}
      <nav className="h-16 shrink-0 bg-white border-b border-slate-200 px-6 flex justify-between items-center z-20 shadow-sm">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 flex items-center justify-center">
            <img src={logoSekolah} alt="Logo SMK" className="w-full h-full object-contain" />
          </div>
          <div>
            <h1 className="font-bold text-[15px] text-sky-800 leading-tight">CBT SAMUDERA BUANA</h1>
            <p className="text-[11px] text-slate-500 font-medium tracking-wide">PORTAL {currentUser?.role?.toUpperCase()}</p>
          </div>
        </div>
        
        <div className="flex items-center gap-4">
          <div className="text-right hidden sm:block">
            <p className="text-[13px] font-bold text-slate-700">{currentUser?.nama_lengkap || 'Pengguna'}</p>
            <p className="text-[11px] text-slate-400 capitalize">{currentUser?.role}</p>
          </div>
          <button 
            onClick={() => {
              if (document.fullscreenElement && document.exitFullscreen) {
                document.exitFullscreen().catch(() => {});
              }
              setIsLoggedIn(false);
              setCurrentUser(null);
              setCurrentSesi(null);
              setLoginData({ nisn: '', password: '', token: '' });
            }} 
            className="bg-red-50 text-red-600 hover:bg-red-100 border border-red-100 text-xs font-semibold px-4 py-2 rounded-xl transition flex items-center gap-2"
          >
            <LogOut size={16} /> Keluar
          </button>
        </div>
      </nav>

      {/* AREA KONTEN UTAMA */}
      <div className="flex-1 min-h-0 w-full relative">
        {currentUser?.role === 'siswa' ? (
          <div className="h-full w-full overflow-y-auto overscroll-none">
             <StudentView currentUser={currentUser} currentSesi={currentSesi} />
          </div>
        ) : (
          <DashboardView currentUser={currentUser} />
        )}
      </div>
      
      {/* FOOTER COPYRIGHT */}
      <div className="shrink-0 text-center py-2 text-[11px] text-gray-500 border-t border-gray-200 bg-white font-medium z-10 shadow-[0_-2px_10px_rgba(0,0,0,0.02)]">
        Copyright © rzwann_m
      </div>
    </div>
  );
}