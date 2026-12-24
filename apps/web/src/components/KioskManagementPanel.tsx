import { useCallback, useEffect, useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Clock3, Copy, Laptop, LoaderCircle, MonitorCog, Plus, RefreshCw, ShieldAlert, ShieldCheck, Wifi, WifiOff } from 'lucide-react';
import { KioskReadinessReport } from './KioskReadinessReport';

const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
type Device = {
  id: string; institution_id: string | null; device_name: string; operating_system: string;
  status: string; last_seen_at: string | null; enrolled_at: string;
  session_id: string | null; session_status: string | null; lease_expires_at: string | null; attempt_id: string | null;
};
type Institution = { id: string; name: string };
const editions = [
  { edition: 'Windows 11 Pro', support: 'Assigned Access / Edge kiosk; Keyboard Filter unavailable', level: 'Limited lockdown' },
  { edition: 'Windows 11 Pro Education', support: 'Assigned Access; Keyboard Filter unavailable', level: 'Limited lockdown' },
  { edition: 'Windows 11 Education / Enterprise / IoT Enterprise', support: 'Assigned Access + Keyboard Filter', level: 'Pilot candidate' },
  { edition: 'Windows 10 Pro / Pro Education', support: 'Assigned Access; Keyboard Filter unavailable; ESU evidence required for 22H2', level: 'Legacy / conditional' },
  { edition: 'Windows 10 Education / Enterprise / IoT Enterprise', support: 'Assigned Access + Keyboard Filter; verify exact LTSC lifecycle or ESU', level: 'Legacy / conditional' },
  { edition: 'Windows Home', support: 'Not approved for ExamGuard managed kiosk', level: 'Unsupported' }
];

async function api(path: string, token: string, body?: unknown) {
  const response = await fetch(`${API}/api/kiosk${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || data.error || 'Kiosk request could not be completed.');
  return data;
}
function timeAgo(value: string | null) {
  if (!value) return 'Never connected';
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return 'Just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  return `${Math.floor(seconds / 3600)}h ago`;
}

export function KioskManagementPanel({ accessToken }: { accessToken: string }) {
  const [devices, setDevices] = useState<Device[]>([]);
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [institutionId, setInstitutionId] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [enrollmentToken, setEnrollmentToken] = useState('');
  const [expires, setExpires] = useState(0);
  const [releasing, setReleasing] = useState('');

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true); else setRefreshing(true);
    setError('');
    try { const data = await api('/devices', accessToken); setDevices(data.devices || []); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load managed devices.'); }
    finally { setLoading(false); setRefreshing(false); }
  }, [accessToken]);

  useEffect(() => {
    void load();
    void api('/institutions', accessToken).then(data => { const rows = (data.institutions || []) as Institution[]; setInstitutions(rows); if (rows.length) setInstitutionId(rows[0].id); }).catch(e => setError(e instanceof Error ? e.message : 'Could not load institutions.'));
    const timer = window.setInterval(() => void load(true), 15000); return () => window.clearInterval(timer);
  }, [load, accessToken]);

  async function createToken() {
    setCreating(true); setError(''); setNotice(''); setEnrollmentToken('');
    try { if (!institutionId) throw new Error('Select an institution before creating an enrollment token.');
    const data = await api('/enrollment-tokens', accessToken, { institutionId, ttlMinutes: 20 }); setEnrollmentToken(data.token); setExpires(data.expiresInMinutes); setNotice('One-time enrollment token created. Copy it now; it will not be shown again.'); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not create an enrollment token.'); }
    finally { setCreating(false); }
  }

  async function release(device: Device) {
    if (!window.confirm(`Request emergency kiosk release for ${device.device_name}? The PC must be online to receive the command.`)) return;
    setReleasing(device.id); setError(''); setNotice('');
    try { const data = await api(`/devices/${device.id}/release`, accessToken, {}); setNotice(data.message || 'Release request queued.'); await load(true); }
    catch (e) { setError(e instanceof Error ? e.message : 'Release request failed.'); }
    finally { setReleasing(''); }
  }

  const online = devices.filter(d => d.status === 'online' && d.last_seen_at && Date.now() - new Date(d.last_seen_at).getTime() < 45000).length;
  const active = devices.filter(d => ['active','arming','release_requested'].includes(d.session_status || '')).length;

  return <section className="kiosk-shell">
    <style>{`
      .kiosk-shell{margin-top:28px;padding:26px;background:linear-gradient(145deg,#f8fbff 0%,#f2f6ff 55%,#fbfcff 100%);border:1px solid #e2eaf6;border-radius:22px;box-shadow:0 16px 45px #1c3a6410;color:#172b49}
      .kiosk-head{display:flex;justify-content:space-between;gap:16px;align-items:flex-start;margin-bottom:22px}.kiosk-enroll-actions{display:flex;gap:9px;align-items:center}.kiosk-enroll-actions select{min-width:160px;max-width:220px;border:1px solid #dce6f3;border-radius:12px;padding:11px;background:#fff;color:#365477;font-size:14px;outline:none}.kiosk-brand{display:flex;gap:13px;align-items:center}.kiosk-mark{width:48px;height:48px;display:grid;place-items:center;border-radius:15px;background:linear-gradient(135deg,#2563eb,#4f8cf7);color:white;box-shadow:0 8px 20px #2563eb38}.kiosk-head h2{margin:0;font-size:22px;letter-spacing:-.5px}.kiosk-head p{margin:5px 0 0;color:#72819a;font-size:14px;line-height:1.5}.kiosk-eyebrow{font-size:12px;letter-spacing:1.5px;font-weight:800;color:#6380ad;margin-bottom:5px}
      .kiosk-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;border:0;border-radius:12px;padding:11px 15px;background:linear-gradient(110deg,#2463df,#4386f5);color:#fff;font-weight:700;font-size:14px;cursor:pointer;box-shadow:0 7px 18px #2463df2e;transition:transform .2s,box-shadow .2s,filter .2s}.kiosk-btn:hover{transform:translateY(-2px);box-shadow:0 11px 24px #2463df40;filter:saturate(1.1)}.kiosk-btn:active{transform:translateY(0) scale(.98)}.kiosk-btn:disabled{opacity:.55;cursor:not-allowed;transform:none}.kiosk-btn.secondary{background:#fff;color:#365477;border:1px solid #dce6f3;box-shadow:none}.kiosk-btn.danger{background:linear-gradient(110deg,#d94b58,#ef6873);box-shadow:0 7px 18px #d94b5828}
      .kiosk-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:13px;margin-bottom:18px}.kiosk-stat{background:#fff;border:1px solid #e5edf7;border-radius:16px;padding:17px;box-shadow:0 5px 18px #1d3c6410}.kiosk-stat-top{display:flex;justify-content:space-between;align-items:center;color:#7e8da5;font-size:13px}.kiosk-stat-icon{width:32px;height:32px;border-radius:10px;display:grid;place-items:center;background:#edf4ff;color:#3474e5}.kiosk-stat strong{display:block;font-size:28px;margin-top:10px;letter-spacing:-.8px}.kiosk-stat small{color:#92a0b4;font-size:13px}
      .kiosk-notice{display:flex;gap:10px;align-items:flex-start;padding:13px 15px;border-radius:13px;margin:12px 0;font-size:14px;line-height:1.55}.kiosk-notice.info{background:#eaf2ff;color:#345d9c;border:1px solid #d9e7ff}.kiosk-notice.error{background:#fff0f0;color:#a53d47;border:1px solid #f7d9dc}.kiosk-token{background:#101f39;color:#e9f1ff;border-radius:16px;padding:17px;margin:14px 0;box-shadow:0 12px 25px #14294a22}.kiosk-token small{display:block;color:#9db3d4;font-size:13px;margin-bottom:8px}.kiosk-token code{display:block;overflow-wrap:anywhere;font-size:14px;line-height:1.7;color:#fff}.kiosk-token-row{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:12px}.kiosk-token-row span{font-size:13px;color:#a9bddb}
      .kiosk-section{background:#fff;border:1px solid #e5edf7;border-radius:17px;padding:19px;margin-top:15px;box-shadow:0 5px 18px #1d3c6409}.kiosk-section-head{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:14px}.kiosk-section-head h3{margin:0;font-size:16px}.kiosk-section-head p{margin:4px 0 0;color:#8997aa;font-size:13px}.kiosk-device-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.kiosk-device{border:1px solid #e7edf5;border-radius:15px;padding:16px;transition:transform .2s,border-color .2s,box-shadow .2s}.kiosk-device:hover{transform:translateY(-2px);border-color:#cbdcf5;box-shadow:0 10px 24px #1b3a6410}.kiosk-device-top{display:flex;align-items:center;gap:10px}.kiosk-device-icon{width:38px;height:38px;display:grid;place-items:center;background:#edf4ff;color:#3474e5;border-radius:12px}.kiosk-device-title{min-width:0;flex:1}.kiosk-device-title b{display:block;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.kiosk-device-title small{display:block;color:#8795a9;font-size:13px;margin-top:4px}.kiosk-pill{font-size:12px;font-weight:800;border-radius:30px;padding:6px 9px;background:#edf1f6;color:#6d7d92;white-space:nowrap}.kiosk-pill.online{background:#e6f8ef;color:#208456}.kiosk-pill.offline{background:#fff3e5;color:#b47a2c}.kiosk-device-meta{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:14px 0;color:#8996a9;font-size:13px}.kiosk-device-meta b{display:block;color:#43536c;font-size:13px;margin-top:4px}.kiosk-device-actions{display:flex;justify-content:flex-end;border-top:1px solid #eff2f7;padding-top:12px}.kiosk-empty{padding:32px 15px;text-align:center;color:#8b9ab0}.kiosk-empty svg{margin-bottom:10px;color:#8aa9d9}.kiosk-empty b{display:block;color:#3b4f6c;font-size:14px}.kiosk-empty span{display:block;font-size:13px;margin-top:5px}.kiosk-skeleton{height:122px;border-radius:14px;background:linear-gradient(90deg,#f1f4f9 25%,#e8eef7 38%,#f1f4f9 60%);background-size:400% 100%;animation:kioskShimmer 1.4s ease infinite}@keyframes kioskShimmer{0%{background-position:100% 0}100%{background-position:0 0}}.kiosk-spin{animation:kioskSpin 1s linear infinite}@keyframes kioskSpin{to{transform:rotate(360deg)}}.kiosk-editions{width:100%;border-collapse:collapse;min-width:520px}.kiosk-editions th,.kiosk-editions td{text-align:left;padding:12px 10px;border-bottom:1px solid #edf1f6;font-size:13px}.kiosk-editions th{color:#8997aa;font-size:12px;letter-spacing:.7px}.kiosk-editions td{color:#5c6c83}.kiosk-footnote{font-size:13px;color:#8492a7;line-height:1.6;margin-top:14px}
      @media(max-width:800px){.kiosk-shell{padding:16px;border-radius:17px}.kiosk-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.kiosk-device-grid{grid-template-columns:1fr}.kiosk-head{align-items:flex-start;flex-direction:column}.kiosk-head p,.kiosk-section-head p{font-size:14px;line-height:1.55}.kiosk-enroll-actions{width:100%;flex-direction:column}.kiosk-enroll-actions select,.kiosk-head>.kiosk-enroll-actions,.kiosk-enroll-actions .kiosk-btn{width:100%;max-width:none}.kiosk-btn{font-size:14px;min-height:44px}.kiosk-token-row{align-items:flex-start;flex-direction:column}.kiosk-token-row .kiosk-btn{width:100%}.kiosk-device-top{align-items:flex-start;flex-wrap:wrap}.kiosk-device-title b{white-space:normal;overflow-wrap:anywhere}.kiosk-editions{min-width:620px}.kiosk-footnote{font-size:13px}}@media(max-width:380px){.kiosk-stats{grid-template-columns:1fr}.kiosk-section{padding:14px}.kiosk-brand{align-items:flex-start}.kiosk-mark{width:42px;height:42px}}@media(prefers-reduced-motion:reduce){.kiosk-shell *{animation:none!important;transition:none!important}}
    `}</style>
    <div className="kiosk-head"><div className="kiosk-brand"><span className="kiosk-mark"><MonitorCog size={24}/></span><div><div className="kiosk-eyebrow">PLATFORM SECURITY / WINDOWS DEVICES</div><h2>Kiosk Command Center</h2><p>Enroll school-owned PCs, monitor agent check-ins and request a safe emergency release.</p></div></div><div className="kiosk-enroll-actions"><select aria-label="Institution for device enrollment" value={institutionId} onChange={e=>setInstitutionId(e.target.value)} disabled={!institutions.length || creating}><option value="">Select institution</option>{institutions.map(i=><option key={i.id} value={i.id}>{i.name}</option>)}</select><button className="kiosk-btn" onClick={createToken} disabled={creating||!institutionId}><Plus size={15}/>{creating?'Creating secure token…':'Enroll a Windows device'}</button></div></div>
    <div className="kiosk-stats">
      <div className="kiosk-stat"><div className="kiosk-stat-top">Registered devices<span className="kiosk-stat-icon"><Laptop size={16}/></span></div><strong>{devices.length}</strong><small>Enrolled with ExamGuard</small></div>
      <div className="kiosk-stat"><div className="kiosk-stat-top">Online now<span className="kiosk-stat-icon"><Wifi size={16}/></span></div><strong>{online}</strong><small>Heartbeat within 45 seconds</small></div>
      <div className="kiosk-stat"><div className="kiosk-stat-top">Kiosk sessions<span className="kiosk-stat-icon"><ShieldCheck size={16}/></span></div><strong>{active}</strong><small>Active or awaiting release</small></div>
      <div className="kiosk-stat"><div className="kiosk-stat-top">Security events<span className="kiosk-stat-icon"><Activity size={16}/></span></div><strong>Audit</strong><small>Enrollment and release actions</small></div>
    </div>
    {error&&<div className="kiosk-notice error"><AlertTriangle size={17}/><span>{error}</span></div>}
    {notice&&<div className="kiosk-notice info"><CheckCircle2 size={17}/><span>{notice}</span></div>}
    {enrollmentToken&&<div className="kiosk-token"><small>ONE-TIME DEVICE ENROLLMENT TOKEN · EXPIRES IN {expires} MINUTES</small><code>{enrollmentToken}</code><div className="kiosk-token-row"><span>Copy now. This token is displayed only once.</span><button className="kiosk-btn secondary" onClick={()=>{void navigator.clipboard.writeText(enrollmentToken);setNotice('Enrollment token copied to clipboard.')}}><Copy size={14}/> Copy token</button></div></div>}
 feat/admin-download-signed-installer-exe
    <div className="kiosk-section"><div className="kiosk-section-head"><div><div className="kiosk-eyebrow">PLATFORM ADMIN / SOFTWARE DISTRIBUTION</div><h3>ExamGuard Windows Kiosk Software</h3><p>Download the self-contained Windows setup application directly. The EXE is built by the Windows installer workflow and published as a GitHub Release asset.</p></div><Laptop size={22}/></div><div className="kiosk-device-grid"><article className="kiosk-device"><div className="kiosk-device-top"><span className="kiosk-device-icon"><MonitorCog size={19}/></span><div className="kiosk-device-title"><b>ExamGuard Windows Setup</b><small>Windows installer · EXE · Version 1.0.0</small></div><span className="kiosk-pill">Pilot</span></div><p className="kiosk-footnote">Run the setup file on a supported Windows test PC as Administrator. The wizard installs the ExamGuard kiosk package and prompts for enrollment details.</p><a className="kiosk-btn" href="https://github.com/senid-221/ExamGuard/releases/latest/download/ExamGuard_Setup.exe"><Laptop size={15}/> Download ExamGuard_Setup.exe</a></article><article className="kiosk-device"><div className="kiosk-device-top"><span className="kiosk-device-icon"><ShieldCheck size={19}/></span><div className="kiosk-device-title"><b>Windows compatibility check</b><small>Read-only preflight diagnostic</small></div></div><p className="kiosk-footnote">Check Windows edition, Edge, camera and required administrator context before installing the pilot agent.</p><a className="kiosk-btn secondary" href="/downloads/examguard-kiosk/ExamGuard-Kiosk-Preflight.ps1" download><Activity size={15}/> Download preflight (.ps1)</a></article></div><div className="kiosk-enroll-actions" style={{flexWrap:'wrap',justifyContent:'flex-start',marginTop:12}}><a className="kiosk-btn secondary" href="/downloads/examguard-kiosk/README.md" download>Download installation & safety guide</a></div><p className="kiosk-footnote">Important: the EXE is currently not digitally code-signed, so Windows SmartScreen may show an Unknown Publisher warning. It is a pilot installer, not proof of complete Windows lockdown. Test first, keep a separate local Windows Administrator account, and do not deploy to live exam PCs until OS policy enforcement and recovery have been validated.</p></div>
=======
    <div className="kiosk-section kiosk-software-downloads"><div className="kiosk-section-head"><div><div className="kiosk-eyebrow">PLATFORM ADMIN / SOFTWARE DISTRIBUTION</div><h3>ExamGuard Windows Kiosk Software</h3><p>Download the Windows installer and its diagnostic tools directly from the Platform Admin dashboard. These files are included in the Hostinger deployment package.</p></div><Laptop size={22}/></div><div className="kiosk-device-grid"><article className="kiosk-device"><div className="kiosk-device-top"><span className="kiosk-device-icon"><MonitorCog size={19}/></span><div className="kiosk-device-title"><b>ExamGuard Windows Installer</b><small>Self-contained PowerShell installer · Windows 10/11 pilot</small></div><span className="kiosk-pill">Pilot</span></div><p className="kiosk-footnote">Installs the ExamGuard-managed Windows kiosk agent. Run on a test PC as Administrator and follow the prompts. The package is not a signed .exe installer.</p><a className="kiosk-btn" href="/downloads/examguard-kiosk/Install-ExamGuard-Kiosk.ps1" download><Laptop size={15}/> Download Windows installer (.ps1)</a></article><article className="kiosk-device"><div className="kiosk-device-top"><span className="kiosk-device-icon"><ShieldCheck size={19}/></span><div className="kiosk-device-title"><b>Windows compatibility check</b><small>Read-only preflight diagnostic</small></div></div><p className="kiosk-footnote">Checks Windows edition, Assigned Access and Keyboard Filter capability, Edge, camera detection and administrator context before a pilot.</p><a className="kiosk-btn secondary" href="/downloads/examguard-kiosk/ExamGuard-Kiosk-Preflight.ps1" download><Activity size={15}/> Download preflight (.ps1)</a></article></div><div className="kiosk-enroll-actions" style={{flexWrap:'wrap',justifyContent:'flex-start',marginTop:12}}><a className="kiosk-btn secondary" href="/downloads/examguard-kiosk/README.md" download>Download installation & safety guide</a></div><p className="kiosk-footnote">Security status: pilot only. The current installer is unsigned and this agent does not yet enforce complete Windows shell lockdown. Enrollment tokens are never embedded in downloads. Do not deploy to student exam PCs until code signing, OS-level policy and recovery validation are complete. Keep a separate local Windows Administrator account available.</p></div>
 main
    <KioskReadinessReport />
    <div className="kiosk-section"><div className="kiosk-section-head"><div><h3>Managed Windows devices</h3><p>Live status is based on authenticated agent heartbeats, not browser activity.</p></div><button className="kiosk-btn secondary" onClick={()=>void load(true)} disabled={refreshing}><RefreshCw size={14} className={refreshing?'kiosk-spin':''}/>{refreshing?'Refreshing':'Refresh'}</button></div>
      {loading?<div className="kiosk-device-grid"><div className="kiosk-skeleton"/><div className="kiosk-skeleton"/></div>:devices.length===0?<div className="kiosk-empty"><Laptop size={30}/><b>No Windows devices enrolled yet</b><span>Create a one-time token, then enroll a school-owned PC using the ExamGuard Agent.</span></div>:<div className="kiosk-device-grid">{devices.map(device=>{const isOnline=device.status==='online'&&device.last_seen_at&&Date.now()-new Date(device.last_seen_at).getTime()<45000;const hasSession=['active','arming','release_requested'].includes(device.session_status||'');return <article className="kiosk-device" key={device.id}><div className="kiosk-device-top"><span className="kiosk-device-icon"><Laptop size={19}/></span><div className="kiosk-device-title"><b>{device.device_name}</b><small>{institutions.find(i=>i.id===device.institution_id)?.name || 'Institution not assigned'} · {device.operating_system || 'Windows device'}</small></div><span className={'kiosk-pill '+(isOnline?'online':'offline')}>{isOnline?'● Online':'○ Offline'}</span></div><div className="kiosk-device-meta"><span>Device ID<b>{device.id.slice(0,8)}</b></span><span>Last check-in<b>{timeAgo(device.last_seen_at)}</b></span><span>Exam session<b>{device.session_status||'No active session'}</b></span><span>Lease deadline<b>{device.lease_expires_at?new Date(device.lease_expires_at).toLocaleString():'—'}</b></span></div>{hasSession&&<div className="kiosk-device-actions"><button className="kiosk-btn danger" disabled={releasing===device.id} onClick={()=>void release(device)}>{releasing===device.id?<LoaderCircle size={14} className="kiosk-spin"/>:<ShieldAlert size={14}/>} Request emergency release</button></div>}</article>})}</div>}
    </div>
    <div className="kiosk-section"><div className="kiosk-section-head"><div><h3>Windows compatibility</h3><p>Verify each school's edition before deploying managed kiosk policies.</p></div><ShieldCheck size={20} color="#3978df"/></div><div style={{overflowX:'auto'}}><table className="kiosk-editions"><thead><tr><th>EDITION</th><th>CONFIGURATION</th><th>ASSESSMENT</th></tr></thead><tbody>{editions.map(item=><tr key={item.edition}><td><b>{item.edition}</b></td><td>{item.support}</td><td>{item.level}</td></tr>)}</tbody></table></div><p className="kiosk-footnote"><WifiOff size={13} style={{verticalAlign:'middle',marginRight:5}}/>A release request is queued until the device checks in. The signed local agent must also enforce its own bounded lease so a network outage cannot leave a PC locked indefinitely. Browser fullscreen alone is not Windows kiosk enforcement.</p></div>
    <div className="kiosk-footnote"><Clock3 size={13} style={{verticalAlign:'middle',marginRight:5}}/>Platform Admin only. Institution Admins, IT Teachers, Teachers and Students cannot access these controls. The current Agent controls a dedicated Edge profile and bounded release. It does not yet apply Windows Assigned Access, Shell Launcher or Keyboard Filter, and its installer is not code-signed; do not treat this as full Windows OS lockdown.</div>
  </section>;
}
