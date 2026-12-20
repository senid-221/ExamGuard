import { MonitorCog, ShieldCheck, ShieldAlert, Laptop, Info } from 'lucide-react';

const editions = [
  { edition: 'Windows 11 Pro', support: 'Assigned Access + Microsoft Edge kiosk', level: 'Supported' },
  { edition: 'Windows 11 Education / Enterprise', support: 'Assigned Access + Edge kiosk; Keyboard Filter may be available', level: 'Best fit' },
  { edition: 'Windows 10 Pro', support: 'Assigned Access + Microsoft Edge kiosk', level: 'Supported with lifecycle caution' },
  { edition: 'Windows 10 Education / Enterprise', support: 'Assigned Access + Edge kiosk; Keyboard Filter may be available', level: 'Best fit with lifecycle caution' },
  { edition: 'Windows Home', support: 'No equivalent full managed kiosk guarantee', level: 'Limited' }
];

export function KioskManagementPanel() {
  return (
    <section className="admin-form-card" style={{ marginTop: 24 }}>
      <div className="register-card-heading">
        <MonitorCog size={23} />
        <div>
          <h2>Kiosk Management</h2>
          <p>Platform-wide Windows exam-device lockdown planning and compatibility.</p>
        </div>
      </div>
      <div className="admin-alert" style={{ marginTop: 16 }}>
        <Info size={17} />
        <span><b>Deployment agent not connected yet.</b> This panel currently checks requirements and explains supported configurations. It does not yet lock a Windows device or report live device status.</span>
      </div>
      <div className="admin-stat-grid" style={{ marginTop: 16 }}>
        <div className="admin-stat"><span><Laptop /></span><small>Target devices</small><b>School-owned Windows PCs</b></div>
        <div className="admin-stat"><span><ShieldCheck /></span><small>Recommended mode</small><b>Assigned Access + Edge Kiosk</b></div>
        <div className="admin-stat"><span><ShieldAlert /></span><small>Platform scope</small><b>Platform Admin only</b></div>
      </div>
      <div className="admin-toolbar" style={{ marginTop: 20 }}>
        <div><h2>Windows compatibility</h2><p>Confirm the exact edition on each school PC before choosing a lockdown method.</p></div>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
          <thead><tr><th style={{ padding: 10 }}>Windows edition</th><th style={{ padding: 10 }}>Recommended configuration</th><th style={{ padding: 10 }}>Assessment</th></tr></thead>
          <tbody>{editions.map(item => <tr key={item.edition} style={{ borderTop: '1px solid var(--border, #ddd)' }}>
            <td style={{ padding: 10, fontWeight: 600 }}>{item.edition}</td>
            <td style={{ padding: 10 }}>{item.support}</td>
            <td style={{ padding: 10 }}>{item.level}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <div className="admin-two-column" style={{ marginTop: 18 }}>
        <div>
          <h3>Planned deployment workflow</h3>
          <ol>
            <li>Identify Windows version and edition.</li>
            <li>Prepare a school-owned device with a dedicated exam account.</li>
            <li>Apply Assigned Access and launch ExamGuard in Microsoft Edge kiosk mode.</li>
            <li>Validate exam launch, camera permission, network recovery and administrator exit.</li>
            <li>Only then enroll the device for managed status reporting.</li>
          </ol>
        </div>
        <div>
          <h3>Important safeguards</h3>
          <ul>
            <li>Keep a documented administrator recovery / exit method.</li>
            <li>Do not assume browser fullscreen alone blocks Windows shortcuts or other apps.</li>
            <li>Keyboard Filter availability depends on supported Windows editions.</li>
            <li>Windows 10 requires a separate lifecycle/support decision.</li>
          </ul>
        </div>
      </div>
      <div className="admin-feature-row" style={{ marginTop: 14 }}>
        <ShieldCheck /> Kiosk controls are intentionally not exposed to Institution Admins, IT Teachers or Teachers.
      </div>
    </section>
  );
}
