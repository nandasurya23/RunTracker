'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';

interface RuntimeSettings {
  stravaCapacityFull: boolean;
  stravaNoticeId: string;
  stravaNoticeEn: string;
  announcementEnabled: boolean;
  announcementId: string;
  announcementEn: string;
  updatedAt: string | null;
}

interface HealthSummary {
  dbConfigured: boolean;
  dbConnected: boolean;
  stravaConfigured: boolean;
  totalRoutes: number;
  publicRoutesCount: number;
  privateRoutesCount: number;
  routesLast7d: number;
}

interface PublicRouteItem {
  shortCode: string;
  name: string;
  distanceMeters: number;
  viewCount: number;
  createdAt: string;
}

interface AdminDashboardClientProps {
  slug: string;
  initialAuthenticated: boolean;
}

const CARD_STYLE: React.CSSProperties = {
  background: '#14171c',
  border: '1px solid rgba(255,255,255,0.09)',
  borderRadius: 16,
  padding: 18,
  marginBottom: 16,
};

const INPUT_STYLE: React.CSSProperties = {
  width: '100%',
  padding: '10px 12px',
  borderRadius: 10,
  background: '#0a0b0d',
  border: '1px solid rgba(255,255,255,0.14)',
  color: '#f8fafc',
  fontSize: 13.5,
  boxSizing: 'border-box',
};

const BTN_PRIMARY: React.CSSProperties = {
  padding: '10px 16px',
  borderRadius: 10,
  border: 0,
  background: '#00dc82',
  color: '#05120c',
  fontWeight: 700,
  fontSize: 13.5,
  cursor: 'pointer',
};

const BTN_SECONDARY: React.CSSProperties = {
  padding: '8px 12px',
  borderRadius: 10,
  border: '1px solid rgba(255,255,255,0.14)',
  background: '#1c2128',
  color: '#f8fafc',
  fontWeight: 600,
  fontSize: 12.5,
  cursor: 'pointer',
};

const BTN_DANGER: React.CSSProperties = {
  padding: '8px 12px',
  borderRadius: 10,
  border: '1px solid rgba(248,113,113,0.4)',
  background: 'rgba(248,113,113,0.12)',
  color: '#fca5a5',
  fontWeight: 600,
  fontSize: 12.5,
  cursor: 'pointer',
};

export function AdminDashboardClient({
  slug,
  initialAuthenticated,
}: AdminDashboardClientProps) {
  const [authenticated, setAuthenticated] = useState(initialAuthenticated);
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginBusy, setLoginBusy] = useState(false);

  const [loading, setLoading] = useState(initialAuthenticated);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [envOverride, setEnvOverride] = useState(false);
  const [health, setHealth] = useState<HealthSummary | null>(null);
  const [routes, setRoutes] = useState<PublicRouteItem[]>([]);
  const [routeBusyCode, setRouteBusyCode] = useState<string | null>(null);

  const [form, setForm] = useState<RuntimeSettings>({
    stravaCapacityFull: false,
    stravaNoticeId: '',
    stravaNoticeEn: '',
    announcementEnabled: false,
    announcementId: '',
    announcementEn: '',
    updatedAt: null,
  });

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/ops/dashboard', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.status === 401) {
        setAuthenticated(false);
        setLoading(false);
        return;
      }
      const data = await res.json();
      if (data.ok) {
        setForm(data.settings);
        setHealth(data.health);
        setRoutes(Array.isArray(data.publicRoutes) ? data.publicRoutes : []);
        setEnvOverride(Boolean(data.envStravaCapacityOverride));
      }
    } catch {
      setStatusMsg({ tone: 'err', text: 'Failed to load dashboard data.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authenticated) {
      void loadDashboard();
    }
  }, [authenticated, loadDashboard]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim() || loginBusy) return;
    setLoginBusy(true);
    setLoginError(null);
    try {
      const res = await fetch('/api/ops/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setLoginError(data.message || 'Login failed.');
        setLoginBusy(false);
        return;
      }
      setPassword('');
      setAuthenticated(true);
    } catch {
      setLoginError('Network error.');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/api/ops/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
    setAuthenticated(false);
    setStatusMsg(null);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/ops/settings', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      if (!res.ok || !data.ok) {
        setStatusMsg({ tone: 'err', text: data.message || 'Failed to save settings.' });
        return;
      }
      setForm(data.settings);
      setStatusMsg({ tone: 'ok', text: 'Pengaturan tersimpan & langsung aktif (tanpa redeploy).' });
    } catch {
      setStatusMsg({ tone: 'err', text: 'Network error while saving settings.' });
    } finally {
      setSaving(false);
    }
  };

  const handleRouteAction = async (shortCode: string, action: 'unpublish' | 'delete') => {
    if (routeBusyCode) return;
    if (action === 'delete' && !window.confirm(`Hapus permanen rute /r/${shortCode}?`)) {
      return;
    }
    setRouteBusyCode(shortCode);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/ops/routes/${encodeURIComponent(shortCode)}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      if (!res.ok || !data.ok) {
        setStatusMsg({ tone: 'err', text: data.message || 'Failed to update route.' });
        return;
      }
      setRoutes((prev) => prev.filter((r) => r.shortCode !== shortCode));
      setHealth((prev) =>
        prev
          ? {
              ...prev,
              publicRoutesCount: Math.max(0, prev.publicRoutesCount - 1),
              privateRoutesCount:
                action === 'unpublish' ? prev.privateRoutesCount + 1 : prev.privateRoutesCount,
              totalRoutes: action === 'delete' ? Math.max(0, prev.totalRoutes - 1) : prev.totalRoutes,
            }
          : prev
      );
      setStatusMsg({
        tone: 'ok',
        text:
          action === 'unpublish'
            ? `Rute /r/${shortCode} diubah menjadi Privat.`
            : `Rute /r/${shortCode} dihapus permanen.`,
      });
    } catch {
      setStatusMsg({ tone: 'err', text: 'Network error while updating route.' });
    } finally {
      setRouteBusyCode(null);
    }
  };

  if (!authenticated) {
    return (
      <main
        style={{
          minHeight: '100dvh',
          background: '#0a0b0d',
          color: '#f8fafc',
          display: 'grid',
          placeItems: 'center',
          padding: 20,
        }}
      >
        <form onSubmit={(e) => void handleLogin(e)} style={{ ...CARD_STYLE, width: '100%', maxWidth: 380 }}>
          <h1 style={{ fontSize: 20, fontWeight: 800, margin: '0 0 6px' }}>PACELINE Ops</h1>
          <p style={{ fontSize: 13, color: '#94a3b8', margin: '0 0 16px' }}>
            Masukkan passphrase owner untuk membuka kontrol runtime.
          </p>
          <input
            type="password"
            autoFocus
            autoComplete="current-password"
            placeholder="Owner passphrase"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={{ ...INPUT_STYLE, marginBottom: 12 }}
          />
          {loginError && (
            <p style={{ color: '#fca5a5', fontSize: 12.5, margin: '0 0 12px' }}>{loginError}</p>
          )}
          <button type="submit" disabled={loginBusy || !password.trim()} style={{ ...BTN_PRIMARY, width: '100%' }}>
            {loginBusy ? 'Memverifikasi...' : 'Masuk'}
          </button>
        </form>
      </main>
    );
  }

  return (
    <main style={{ minHeight: '100dvh', background: '#0a0b0d', color: '#f8fafc', padding: '24px 16px 60px' }}>
      <div style={{ maxWidth: 780, margin: '0 auto' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            marginBottom: 20,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>PACELINE Super Admin</h1>
            <p style={{ fontSize: 12.5, color: '#94a3b8', margin: '4px 0 0' }}>
              Kontrol runtime tanpa redeploy · Zero data pribadi pelari
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Link href="/" style={{ ...BTN_SECONDARY, textDecoration: 'none' }}>
              Buka App
            </Link>
            <button type="button" onClick={() => void loadDashboard()} style={BTN_SECONDARY}>
              Refresh
            </button>
            <button type="button" onClick={() => void handleLogout()} style={BTN_DANGER}>
              Logout
            </button>
          </div>
        </div>

        {statusMsg && (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: 12,
              marginBottom: 16,
              fontSize: 13,
              fontWeight: 600,
              background: statusMsg.tone === 'ok' ? 'rgba(0,220,130,0.14)' : 'rgba(248,113,113,0.14)',
              border:
                statusMsg.tone === 'ok'
                  ? '1px solid rgba(0,220,130,0.4)'
                  : '1px solid rgba(248,113,113,0.4)',
              color: statusMsg.tone === 'ok' ? '#6ee7b7' : '#fca5a5',
            }}
          >
            {statusMsg.text}
          </div>
        )}

        {loading && !health ? (
          <div style={CARD_STYLE}>Memuat data...</div>
        ) : (
          <>
            {/* 1. System Health */}
            {health && (
              <section style={CARD_STYLE}>
                <h2 style={{ fontSize: 15, fontWeight: 700, margin: '0 0 12px' }}>Status Kesehatan Sistem</h2>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))',
                    gap: 10,
                  }}
                >
                  {[
                    ['Database', health.dbConnected ? 'OK (Connected)' : health.dbConfigured ? 'Error' : 'Not Set'],
                    ['Strava Env', health.stravaConfigured ? 'Configured' : 'Missing'],
                    ['Total Rute', String(health.totalRoutes)],
                    ['Rute Publik', String(health.publicRoutesCount)],
                    ['Rute Privat', String(health.privateRoutesCount)],
                    ['Baru (7 Hari)', String(health.routesLast7d)],
                  ].map(([label, val]) => (
                    <div
                      key={label}
                      style={{
                        background: '#0a0b0d',
                        border: '1px solid rgba(255,255,255,0.08)',
                        borderRadius: 12,
                        padding: '10px 12px',
                      }}
                    >
                      <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase' }}>{label}</div>
                      <div style={{ fontSize: 16, fontWeight: 700, marginTop: 4 }}>{val}</div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* 2. Runtime Flags Form (Strava + Global Announcement) */}
            <form onSubmit={(e) => void handleSaveSettings(e)}>
              <section style={CARD_STYLE}>
                <h2 style={{ fontSize: 15, fontWeight: 700, margin: '0 0 10px' }}>Kontrol Integrasi Strava</h2>
                {envOverride && (
                  <p style={{ fontSize: 12.5, color: '#fbbf24', margin: '0 0 10px' }}>
                    Catatan: Env <code>STRAVA_CAPACITY_FULL=true</code> aktif di Vercel dan memaksa mode penuh. Ubah ke{' '}
                    <code>false</code> di Vercel agar kontrol penuh dari saklar ini.
                  </p>
                )}
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    cursor: 'pointer',
                    marginBottom: 12,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>Pause Koneksi Strava Baru (Kuota Penuh)</div>
                    <div style={{ fontSize: 12.5, color: '#94a3b8' }}>
                      Pelari yang sudah terhubung tetap bisa auto-sync. Pelari baru melihat pesan ramah & tombol Connect nonaktif.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={form.stravaCapacityFull}
                    onChange={(e) => setForm((p) => ({ ...p, stravaCapacityFull: e.target.checked }))}
                    style={{ width: 20, height: 20, accentColor: '#00dc82' }}
                  />
                </label>

                <div style={{ display: 'grid', gap: 10 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>
                      Pesan Kustom Saat Kuota Penuh — Indonesia (opsional, kosongkan untuk default)
                    </label>
                    <input
                      type="text"
                      maxLength={240}
                      placeholder="Contoh: Kuota Strava sementara penuh (10/10), sedang menunggu review ke 300 atlet..."
                      value={form.stravaNoticeId}
                      onChange={(e) => setForm((p) => ({ ...p, stravaNoticeId: e.target.value }))}
                      style={INPUT_STYLE}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>
                      Custom Notice When Full — English (optional)
                    </label>
                    <input
                      type="text"
                      maxLength={240}
                      placeholder="e.g. Strava slots are temporarily full while our 300-athlete review is in progress..."
                      value={form.stravaNoticeEn}
                      onChange={(e) => setForm((p) => ({ ...p, stravaNoticeEn: e.target.value }))}
                      style={INPUT_STYLE}
                    />
                  </div>
                </div>
              </section>

              <section style={CARD_STYLE}>
                <h2 style={{ fontSize: 15, fontWeight: 700, margin: '0 0 10px' }}>Pengumuman Global (Banner)</h2>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    cursor: 'pointer',
                    marginBottom: 12,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>Tampilkan Banner Pengumuman di Layar Utama</div>
                    <div style={{ fontSize: 12.5, color: '#94a3b8' }}>
                      Pelari bisa menutup banner (tersimpan per versi update).
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={form.announcementEnabled}
                    onChange={(e) => setForm((p) => ({ ...p, announcementEnabled: e.target.checked }))}
                    style={{ width: 20, height: 20, accentColor: '#00dc82' }}
                  />
                </label>

                <div style={{ display: 'grid', gap: 10 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>
                      Teks Pengumuman — Indonesia
                    </label>
                    <input
                      type="text"
                      maxLength={220}
                      placeholder="Contoh: Koneksi auto-sync Strava sudah dibuka kembali!"
                      value={form.announcementId}
                      onChange={(e) => setForm((p) => ({ ...p, announcementId: e.target.value }))}
                      style={INPUT_STYLE}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>
                      Announcement Text — English
                    </label>
                    <input
                      type="text"
                      maxLength={220}
                      placeholder="e.g. Strava auto-sync slots are open again!"
                      value={form.announcementEn}
                      onChange={(e) => setForm((p) => ({ ...p, announcementEn: e.target.value }))}
                      style={INPUT_STYLE}
                    />
                  </div>
                </div>

                <div style={{ marginTop: 14, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <button type="submit" disabled={saving} style={BTN_PRIMARY}>
                    {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
                  </button>
                  {form.updatedAt && (
                    <span style={{ fontSize: 12, color: '#94a3b8' }}>
                      Terakhir diperbarui: {new Date(form.updatedAt).toLocaleString()}
                    </span>
                  )}
                </div>
              </section>
            </form>

            {/* 3. Public Routes Moderation */}
            <section style={CARD_STYLE}>
              <h2 style={{ fontSize: 15, fontWeight: 700, margin: '0 0 10px' }}>
                Moderasi Rute Publik ({routes.length} terbaru)
              </h2>
              {routes.length === 0 ? (
                <p style={{ fontSize: 13, color: '#94a3b8', margin: 0 }}>Belum ada rute publik.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {routes.map((rt) => (
                    <div
                      key={rt.shortCode}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        flexWrap: 'wrap',
                        padding: '10px 12px',
                        borderRadius: 12,
                        background: '#0a0b0d',
                        border: '1px solid rgba(255,255,255,0.08)',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                          {rt.name}{' '}
                          <Link
                            href={`/r/${rt.shortCode}`}
                            target="_blank"
                            style={{ color: '#00dc82', fontSize: 12, marginLeft: 4 }}
                          >
                            /r/{rt.shortCode} ↗
                          </Link>
                        </div>
                        <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>
                          {(rt.distanceMeters / 1000).toFixed(2)} km · {rt.viewCount} views ·{' '}
                          {new Date(rt.createdAt).toLocaleDateString()}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button
                          type="button"
                          disabled={routeBusyCode === rt.shortCode}
                          onClick={() => void handleRouteAction(rt.shortCode, 'unpublish')}
                          style={BTN_SECONDARY}
                        >
                          Jadikan Privat
                        </button>
                        <button
                          type="button"
                          disabled={routeBusyCode === rt.shortCode}
                          onClick={() => void handleRouteAction(rt.shortCode, 'delete')}
                          style={BTN_DANGER}
                        >
                          Hapus
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
