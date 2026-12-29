# Recovery Readiness Preflight

## Purpose

RecoveryReadinessPreflight is a pure, fail-closed decision layer. It evaluates evidence supplied by a caller and reports two distinct deployment tiers:

- **WindowsSystemLockdown** — the stronger system-policy tier, requiring verified Assigned Access and Keyboard Filter providers plus a complete recovery baseline.
- **EdgeProcessKioskOnly** — the limited tier, requiring Microsoft Edge and verified ExamGuard-managed Edge process binding/release recovery. It does not claim system-wide shortcut blocking or Assigned Access enforcement.
- **Unavailable** — neither tier has sufficient evidence.

The evaluator does not query Windows or apply policy. WindowsKioskCapabilityProbe separately performs read-only runtime queries for Windows client identity, Assigned Access provider registration, Keyboard Filter optional-feature state, Keyboard Filter WMI providers when the feature is already enabled, administrator context, and Microsoft Edge executable. A Keyboard Filter feature state of Disabled is still reported as an available feature capability, not as an active provider. If the feature is already Enabled, all required WMI classes must be present before provider readiness is reported. Baseline and managed-process recovery proof must come from independent verifiers. A positive result is not authorization to start an exam or change device settings.

## Edition-aware decision

- Recognized Home/Core and Professional/Pro editions may qualify for **EdgeProcessKioskOnly** when Edge, administrator context, Windows build, servicing status, and exact process recovery evidence are verified.
- Education, Enterprise, and IoT Enterprise may qualify for **WindowsSystemLockdown** only when both policy providers and the complete captured baseline are positively verified.
- Unknown editions fail closed and require manual compatibility review.
- Edition names alone do not prove a feature is installed or operational. Runtime feature-state checks remain mandatory; active WMI provider checks are required when Keyboard Filter is already enabled.

## Windows build and servicing

- The minimum Windows 10 client build evaluated here is 19044; Windows 11 client builds are also evaluated.
- Windows 10 builds 19044 (including LTSC 2021) and 19045 (22H2) are blocked unless applicable servicing coverage (ESU or the relevant LTSC channel) is explicitly confirmed. The preflight does not infer entitlement.
- Other Windows 10 builds below Windows 11 receive a servicing-lifecycle warning. The deployment operator must confirm current servicing coverage.

## Safety boundary

- This evaluator is pure logic. It does not query the operating system, infer missing facts, capture or persist a baseline, create a transaction, change Windows settings, start an exam, or apply kiosk policy.
- `CanBeginLockdown` refers only to the stronger system-policy tier. `CanBeginEdgeProcessKiosk` is the limited Edge process tier; it must never be presented as full Windows lockdown.
- The preflight is not yet wired into exam start or the kiosk coordinator.
- A positive activation preflight is not proof that Keyboard Filter is enabled, Assigned Access is configured, or any shortcut is blocked. A later, separately authorized activation transaction must handle feature enablement, reboot, and post-reboot effective-state verification.
- A successful CI run does not replace live validation on representative Windows 10/11 devices, including restore testing, reboot/sign-in behavior, and independent effective-state verification.
- Keep system-wide lockdown disabled until concrete policy application, exact applied-state capture, safe restore, and a tested emergency recovery path are available.
