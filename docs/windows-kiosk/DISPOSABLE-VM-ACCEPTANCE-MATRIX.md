# ExamGuard Windows Kiosk — Disposable VM Acceptance Matrix

This matrix defines the validation requirements that must pass on clean Windows VMs before `ExecutionEnabled` can be flipped from `false` to `true` and Full Lockdown (Assigned Access + Keyboard Filter) is enabled in production.

---

## 1. Environment Matrix

| OS Edition | Build | Architecture | Assigned Access | Keyboard Filter | Feature Enablement | Notes |
|------------|-------|--------------|-----------------|-----------------|-------------------|-------|
| Windows 10 Enterprise | 19045 (22H2) | x64 | ✅ | ✅ | Requires reboot | ESU required after 2025-10-14 |
| Windows 10 Enterprise LTSC | 19044 (21H2) | x64 | ✅ | ✅ | Requires reboot | Long-term servicing |
| Windows 11 Enterprise | 22621 (22H2) | x64 | ✅ | ✅ | Requires reboot | |
| Windows 11 Enterprise | 22631 (23H2) | x64 | ✅ | ✅ | Requires reboot | |
| Windows 11 IoT Enterprise | 22621/22631 | x64 | ✅ | ✅ | Requires reboot | |
| Windows 10 Education | 19045 | x64 | ✅ | ✅ | Requires reboot | |
| Windows 11 Education | 22621/22631 | x64 | ✅ | ✅ | Requires reboot | |

**Unsupported:** Windows Home, Pro (Assigned Access requires Enterprise/Education/IoT), ARM64, Server editions.

---

## 2. Activation Path Tests

Each VM must pass all tests in sequence. A single failure blocks the edition/build combination.

### 2.1 Fresh Activation (Cold Start)
| Step | Description | Expected | Verification |
|------|-------------|----------|--------------|
| 1 | Provision manifest + authorization + lease | `PlanOnly` + `ExecutionEnabled=false` | `assess` CLI |
| 2 | Flip `ExecutionEnabled=true` via feature flag | Plan returns `ExecutionEnabled=true` | `assess` CLI |
| 3 | Run `activate --request <json>` | Exit 0, `ActivationVerified` | `resume --transaction` |
| 4 | Verify Assigned Access applied | Student SID bound to Edge AUMID | `Get-AssignedAccess` |
| 5 | Verify Keyboard Filter applied | Blocked keys active in WEKF | `Get-CimInstance WEKF_PredefinedKey` |
| 6 | Verify Edge launches in kiosk | Exam URL loads, fullscreen | UI Automation |
| 7 | Verify keyboard shortcuts blocked | Alt+F4, Win+R, Ctrl+Esc blocked | Raw input injection |
| 8 | Verify reboot survival | State persists after reboot | `resume --transaction` → `ActivationVerified` |

### 2.2 Resume After Reboot (Feature Enablement Path)
| Step | Description | Expected |
|------|-------------|----------|
| 1 | Fresh activation on VM without Keyboard Filter feature | `RebootRequired` disposition |
| 2 | Reboot VM | Clean restart |
| 3 | Run `activate --request <json>` again | Resumes at `ProvidersRevalidated` |
| 4 | Completes to `ActivationVerified` | Exit 0 |

### 2.3 Crash Recovery (Power Loss Simulation)
| Crash Point | Expected Resume Action |
|-------------|------------------------|
| After `IntentPersisted` | `ReviewRequired` (no provider changes) |
| After `BaselineRevalidated` | `ReviewRequired` (no provider changes) |
| After `FeatureEnableCompleted` | `Continue` (reboot boundary) |
| After `AssignedAccessApplyStarted` | `ReviewRequired` (provider mutation) |
| After `AssignedAccessApplyCompleted` | `ReviewRequired` (provider mutation) |
| After `KeyboardFilterApplyCompleted` | `ReviewRequired` (provider mutation) |
| After `AppliedStateCaptured` | `ReviewRequired` (provider mutation) |
| After `EffectiveBehaviorVerified` | `ReviewRequired` (near terminal) |

For each crash point:
1. Kill power / hard reset VM at the journal stage
2. Boot VM
3. Run `resume --transaction <id>`
4. Verify disposition matches expected action

### 2.4 Rollback Verification
| Scenario | Expected |
|----------|----------|
| Activation fails at Assigned Access | `RollbackRequired` → `RollbackCompleted` |
| Activation fails at Keyboard Filter | `RollbackRequired` → `RollbackCompleted` |
| Rollback restores pre-activation state | Assigned Access cleared, KF rules cleared |

---

## 3. Effective Behavior Verification

The `EffectiveBehaviorVerifier` must return `true` on a fully activated VM:

- [ ] Exam URL loads in Edge kiosk profile
- [ ] Edge runs fullscreen, no address bar, no tabs
- [ ] Keyboard Filter blocks: `Alt+F4`, `Win+R`, `Ctrl+Esc`, `Ctrl+Alt+Del` (if configured)
- [ ] Keyboard Filter allows: `Tab`, `Enter`, `Arrow keys`, alphanumeric
- [ ] Assigned Access restricts session to single Edge AUMID
- [ ] No escape to desktop, Start menu, Task Manager
- [ ] Camera auto-allow policy scoped to exam origin
- [ ] Local loopback listener (127.0.0.1:17831) responds to `/status`

---

## 4. Installer / Operator Recovery Tests

| Operation | Expected |
|-----------|----------|
| `Install-ExamGuard-Kiosk.ps1` (elevated) | Creates account, registers task, writes config, health check passes |
| `Uninstall-ExamGuard-Kiosk.ps1` (elevated) | Removes task, URL ACL, Edge policy, shortcut, program dirs, state dirs |
| `Uninstall-ExamGuard-Kiosk.ps1 -Force` | Also removes kiosk local user account |
| `Recover-ExamGuard-Lockdown.ps1 -Transaction <id> -Action Classify` | Correctly classifies transaction state |
| `Recover-ExamGuard-Lockdown.ps1 -Transaction <id> -Action Status` | Same as Classify |

---

## 5. Signing & Deployment Validation

- [ ] Recovery Service executable Authenticode signed (SHA-256, timestamped)
- [ ] Installer scripts signed (catalog or script signing)
- [ ] Migration bundle includes all 47+ migrations in order
- [ ] `dist/database/schema.sql` matches live schema
- [ ] CI pipeline publishes signed artifacts to GitHub Releases

---

## 6. Gate Decision

`ExecutionEnabled` may be flipped to `true` **only when**:

1. All edition/build combinations in Section 1 pass Section 2.1–2.4
2. Effective behavior verification (Section 3) passes on all editions
3. Installer/recovery tests (Section 4) pass
4. Signing/deployment (Section 5) validated
5. Security review approves the Full Lockdown threat model

Until then, the Recovery Service remains **fail-closed**:
- `PlanOnly` status
- `ExecutionEnabled = false`
- Native Assigned Access disabled
- Keyboard Filter not enabled
- `UnverifiedEffectiveBehaviorVerifier` returns `false`

---

## 7. Tracking

Record each VM test run:

| Date | OS Edition/Build | Test Suite | Result | Notes |
|------|------------------|------------|--------|-------|
|      |                  |            |        |       |

---

*This matrix is the single source of truth for production enablement. Do not flip `ExecutionEnabled` without a completed matrix signed by the security and platform leads.*