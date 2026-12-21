import { useState } from 'react';
import { AlertTriangle, CheckCircle2, FileJson, ShieldAlert, Upload } from 'lucide-react';

type PreflightReport = {
  product?: string;
  schemaVersion?: number;
  generatedAtUtc?: string;
  computerName?: string;
  operatingSystem?: {
    caption?: string; family?: string; version?: string; buildNumber?: number;
    architecture?: string; editionId?: string; displayVersion?: string;
    editionAssessment?: string; servicingAssessment?: string;
  };
  windowsCapabilities?: {
    assignedAccessEditionSupported?: boolean;
    assignedAccessPowerShellCommandAvailable?: boolean;
    keyboardFilterEditionSupported?: boolean;
    keyboardFilterOptionalFeatureState?: string;
  };
  capabilities?: {
    runningAsAdministrator?: boolean;
    microsoftEdgeInstalled?: boolean;
    microsoftEdgeVersion?: string | null;
    cameraDevicesDetected?: number;
  };
  deploymentDecision?: { reasons?: string[] };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseReport(value: unknown): PreflightReport {
  if (!isRecord(value) || value.product !== 'ExamGuard Windows Kiosk Preflight' ||
      value.schemaVersion !== 2 || !isRecord(value.operatingSystem) ||
      !isRecord(value.windowsCapabilities) || !isRecord(value.capabilities) ||
      !isRecord(value.deploymentDecision)) {
    throw new Error('This is not a supported ExamGuard Kiosk Preflight JSON report (schema version 2).');
  }
  const os = value.operatingSystem;
  const windows = value.windowsCapabilities;
  const capabilities = value.capabilities;
  if (typeof os.editionId !== 'string' || typeof os.buildNumber !== 'number' ||
      typeof windows.assignedAccessEditionSupported !== 'boolean' ||
      typeof windows.assignedAccessPowerShellCommandAvailable !== 'boolean' ||
      typeof windows.keyboardFilterEditionSupported !== 'boolean' ||
      typeof windows.keyboardFilterOptionalFeatureState !== 'string' ||
      typeof capabilities.runningAsAdministrator !== 'boolean' ||
      typeof capabilities.microsoftEdgeInstalled !== 'boolean') {
    throw new Error('The report is missing required Windows capability fields. Run the latest preflight script as Administrator.');
  }
  return value as PreflightReport;
}

export function KioskReadinessReport() {
  const [report, setReport] = useState<PreflightReport | null>(null);
  const [error, setError] = useState('');
  const [fileName, setFileName] = useState('');

  async function importReport(file?: File) {
    setError('');
    setReport(null);
    setFileName('');
    if (!file) return;
    try {
      if (file.size > 1024 * 1024) throw new Error('The report is larger than 1 MB. Select the original preflight JSON file.');
      const parsed = parseReport(JSON.parse(await file.text()));
      setReport(parsed);
      setFileName(file.name);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read the preflight report.');
    }
  }

  const os = report?.operatingSystem;
  const windows = report?.windowsCapabilities;
  const capabilities = report?.capabilities;
  const checks = report ? [
    { label: 'Windows Assigned Access edition support', ok: windows?.assignedAccessEditionSupported === true, detail: os?.editionId || 'Unknown' },
    { label: 'Assigned Access query command', ok: windows?.assignedAccessPowerShellCommandAvailable === true, detail: windows?.assignedAccessPowerShellCommandAvailable ? 'Available' : 'Unavailable' },
    { label: 'Keyboard Filter supported edition', ok: windows?.keyboardFilterEditionSupported === true, detail: windows?.keyboardFilterEditionSupported ? 'Supported family' : 'Not supported by this edition' },
    { label: 'Keyboard Filter optional feature', ok: windows?.keyboardFilterOptionalFeatureState === 'Enabled', detail: windows?.keyboardFilterOptionalFeatureState || 'Unknown' },
    { label: 'Local administrator context', ok: capabilities?.runningAsAdministrator === true, detail: capabilities?.runningAsAdministrator ? 'Administrator' : 'Not elevated' },
    { label: 'Microsoft Edge installed', ok: capabilities?.microsoftEdgeInstalled === true, detail: capabilities?.microsoftEdgeVersion || (capabilities?.microsoftEdgeInstalled ? 'Installed' : 'Not detected') }
  ] : [];

  const blockers = checks.filter(check => !check.ok);
  const isWindows10 = os?.family === 'Windows 10';
  const recoveryGap = 'A complete, identity-bound, hash-verified recovery baseline and tested Windows restore path have not been verified by this diagnostic report.';
  const cameraDetail = typeof capabilities?.cameraDevicesDetected === 'number'
    ? `${capabilities.cameraDevicesDetected} camera device(s) detected; camera permission and exam capture still require a live test.`
    : 'Camera availability requires a live test.';
  return <section className="kiosk-section" aria-labelledby="kiosk-readiness-title">
    <div className="kiosk-section-head">
      <div><h3 id="kiosk-readiness-title">Device readiness diagnostic</h3><p>Import a Windows preflight JSON report to review edition and capability evidence on this device.</p></div>
      <FileJson size={20}/>
    </div>
    <div className="kiosk-notice info"><ShieldAlert size={17}/><span>Read-only assessment. The report is processed in this browser and is not uploaded to ExamGuard. A successful compatibility check does not authorize lockdown.</span></div>
    <label className="kiosk-btn secondary" style={{display:'inline-flex',cursor:'pointer'}}>
      <Upload size={14}/> Select preflight JSON
      <input aria-label="Select ExamGuard preflight JSON report" type="file" accept=".json,application/json" style={{display:'none'}} onChange={e=>void importReport(e.target.files?.[0])}/>
    </label>
    {error && <div className="kiosk-notice error" role="alert"><AlertTriangle size={17}/><span>{error}</span></div>}
    {report && <div style={{marginTop:14}}>
      <div className="kiosk-device-meta">
        <span>Computer<b>{report.computerName || 'Unknown'}</b></span>
        <span>Windows<b>{os?.family || os?.caption || 'Unknown'} · Build {os?.buildNumber}</b></span>
        <span>Edition<b>{os?.editionId}</b></span>
        <span>Report time (UTC)<b>{report.generatedAtUtc || 'Not supplied'}</b></span>
      </div>
      <p className="kiosk-footnote">Imported file: {fileName}</p>
      <div style={{display:'grid',gap:8,marginTop:12}}>
        {checks.map(check=><div key={check.label} style={{display:'flex',gap:9,alignItems:'flex-start',padding:'10px 12px',border:'1px solid #e7edf5',borderRadius:11,fontSize:11}}>
          {check.ok?<CheckCircle2 size={16} color="#208456"/>:<AlertTriangle size={16} color="#c17b27"/>}
          <span style={{flex:1}}><b>{check.label}</b><span style={{display:'block',color:'#8492a7',marginTop:3}}>{check.detail}</span></span>
          <b style={{color:check.ok?'#208456':'#b47a2c'}}>{check.ok?'Observed':'Needs review'}</b>
        </div>)}
      </div>
      {isWindows10 && <div className="kiosk-notice error"><AlertTriangle size={17}/><span>Windows 10 servicing coverage must be checked manually against the exact ESU or LTSC entitlement. This report does not prove current security-update coverage.</span></div>}
      <div className="kiosk-notice error"><ShieldAlert size={17}/><span><b>Recovery gate: NOT VERIFIED.</b> {recoveryGap}</span></div>
      <div className="kiosk-footnote">{blockers.length} compatibility item(s) need review. {cameraDetail} Production approval remains disabled.</div>
    </div>}
    {!report && !error && <div className="kiosk-empty"><FileJson size={28}/><b>No diagnostic report imported</b><span>On the Windows PC, run ExamGuard-Kiosk-Preflight.ps1 as Administrator, then select the generated ExamGuard-Kiosk-Preflight.json file here.</span></div>}
  </section>;
}
