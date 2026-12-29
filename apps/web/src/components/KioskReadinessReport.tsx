import { useState } from 'react';
import { AlertTriangle, CheckCircle2, FileJson, Upload } from 'lucide-react';

type PreflightReport = {
  product?: string;
  schemaVersion?: number;
  generatedAtUtc?: string;
  computerName?: string;
  operatingSystem?: {
    caption?: string;
    family?: string;
    version?: string;
    buildNumber?: number;
    architecture?: string;
    editionId?: string;
    displayVersion?: string;
    editionAssessment?: string;
    servicingAssessment?: string;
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
  deploymentDecision?: {
    deploymentProfile?: string;
    eligibleForPilot?: boolean;
    fullShortcutFilteringAvailableByEdition?: boolean;
    systemWideShortcutFilteringConfigured?: boolean;
    productionApproved?: boolean;
    requiresManualLifecycleVerification?: boolean;
    reasons?: string[];
  };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseReport(value: unknown): PreflightReport {
  if (
    !isRecord(value) ||
    value.product !== 'ExamGuard Windows Kiosk Preflight' ||
    ![2, 3].includes(Number(value.schemaVersion)) ||
    !isRecord(value.operatingSystem) ||
    !isRecord(value.windowsCapabilities) ||
    !isRecord(value.capabilities) ||
    !isRecord(value.deploymentDecision)
  ) {
    throw new Error('Invalid ExamGuard preflight JSON report (supported schema versions: 2 or 3).');
  }
  const os = value.operatingSystem;
  const windows = value.windowsCapabilities;
  const capabilities = value.capabilities;
  if (
    typeof os.editionId !== 'string' ||
    typeof os.buildNumber !== 'number' ||
    typeof windows.assignedAccessEditionSupported !== 'boolean' ||
    typeof windows.assignedAccessPowerShellCommandAvailable !== 'boolean' ||
    typeof windows.keyboardFilterEditionSupported !== 'boolean' ||
    typeof windows.keyboardFilterOptionalFeatureState !== 'string' ||
    typeof capabilities.runningAsAdministrator !== 'boolean' ||
    typeof capabilities.microsoftEdgeInstalled !== 'boolean'
  ) {
    throw new Error('Missing required Windows capability fields.');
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
      if (file.size > 1024 * 1024) {
        throw new Error('File exceeds 1 MB.');
      }
      const parsed = parseReport(JSON.parse(await file.text()));
      setReport(parsed);
      setFileName(file.name);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read report.');
    }
  }

  const os = report?.operatingSystem;
  const windows = report?.windowsCapabilities;
  const capabilities = report?.capabilities;
  const decision = report?.deploymentDecision;
  const checks = report
    ? [
        {
          label: 'Assigned Access edition',
          ok: windows?.assignedAccessEditionSupported === true,
          detail: os?.editionId || 'Unknown'
        },
        {
          label: 'Assigned Access command',
          ok: windows?.assignedAccessPowerShellCommandAvailable === true,
          detail: windows?.assignedAccessPowerShellCommandAvailable ? 'Available' : 'Unavailable'
        },
        {
          label: 'Keyboard Filter edition',
          ok: windows?.keyboardFilterEditionSupported === true,
          detail: windows?.keyboardFilterEditionSupported ? 'Supported' : 'Unsupported'
        },
        {
          label: 'Keyboard Filter feature',
          ok: windows?.keyboardFilterOptionalFeatureState === 'Enabled',
          detail: windows?.keyboardFilterOptionalFeatureState || 'Unknown'
        },
        {
          label: 'Administrator context',
          ok: capabilities?.runningAsAdministrator === true,
          detail: capabilities?.runningAsAdministrator ? 'Elevated' : 'Standard'
        },
        {
          label: 'Microsoft Edge',
          ok: capabilities?.microsoftEdgeInstalled === true,
          detail:
            capabilities?.microsoftEdgeVersion ||
            (capabilities?.microsoftEdgeInstalled ? 'Installed' : 'Missing')
        }
      ]
    : [];

  return (
    <section className="kiosk-section" aria-labelledby="kiosk-readiness-title">
      <div className="kiosk-section-head">
        <h3 id="kiosk-readiness-title">Readiness</h3>
        <label className="kiosk-btn secondary" style={{ cursor: 'pointer' }}>
          <Upload size={14} /> Import JSON
          <input
            aria-label="Import preflight JSON"
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={(e) => void importReport(e.target.files?.[0])}
          />
        </label>
      </div>

      {error && (
        <div className="kiosk-notice error" role="alert">
          <AlertTriangle size={16} />
          <span>{error}</span>
        </div>
      )}

      {report ? (
        <div>
          <div className="kiosk-device-meta" style={{ marginBottom: 12 }}>
            <span>Computer<b>{report.computerName || 'Unknown'}</b></span>
            <span>OS<b>{os?.family || os?.caption || 'Unknown'} · {os?.buildNumber}</b></span>
            <span>Edition<b>{os?.editionId}</b></span>
            <span>File<b>{fileName}</b></span>
          </div>
          <div className="kiosk-notice info" style={{ marginBottom: 12, alignItems: 'flex-start' }}>
            <AlertTriangle size={16} />
            <span>
              <b>{decision?.deploymentProfile || 'Profile not specified'}</b>
              <small style={{ display: 'block', marginTop: 4 }}>
                {decision?.productionApproved
                  ? 'Production approval recorded in this report.'
                  : 'Not approved for production. This diagnostic report does not apply Windows lockdown policies.'}
              </small>
              {os?.servicingAssessment && (
                <small style={{ display: 'block', marginTop: 4 }}>
                  Windows lifecycle: {os.servicingAssessment}
                </small>
              )}
            </span>
          </div>
          <div style={{ display: 'grid', gap: 8 }}>
            {checks.map((check) => (
              <div key={check.label} className="kiosk-check-row">
                {check.ok ? (
                  <CheckCircle2 size={16} color="#047857" />
                ) : (
                  <AlertTriangle size={16} color="#b45309" />
                )}
                <span>
                  <b>{check.label}</b>
                  <small>{check.detail}</small>
                </span>
                <b style={{ color: check.ok ? '#047857' : '#b45309' }}>
                  {check.ok ? 'OK' : 'Review'}
                </b>
              </div>
            ))}
          </div>
          {!!decision?.reasons?.length && (
            <details style={{ marginTop: 12 }}>
              <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Review requirements</summary>
              <ul style={{ margin: '8px 0 0', paddingLeft: 20 }}>
                {decision.reasons.map((reason, index) => <li key={index}>{reason}</li>)}
              </ul>
            </details>
          )}
        </div>
      ) : (
        !error && (
          <div className="kiosk-empty">
            <FileJson size={24} />
            <b>No report imported</b>
          </div>
        )
      )}
    </section>
  );
}
