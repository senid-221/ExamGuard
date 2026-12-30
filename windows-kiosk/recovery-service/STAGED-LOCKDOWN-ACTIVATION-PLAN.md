# Staged Lockdown Activation Plan

## Purpose

`RecoveryLockdownActivationPlan` creates a read-only list of required stages after the signed authorization, accepted exam lease, locally pinned policy manifest, protected baseline, and Windows capability preflight have all been verified.

## Planned sequence

- Persist an authorized activation intent before any Windows mutation.
- If Keyboard Filter is requested but its optional feature is Disabled, enablement is a distinct stage followed by a reboot and a fresh service context.
- Re-probe the required Keyboard Filter WMI providers after reboot. Do not apply Keyboard Filter rules until all required providers are present.
- Apply only the exact locally pinned Assigned Access and Keyboard Filter policy components requested by the verified manifest.
- Verify exact provider configuration, then independently verify effective behavior across the required reboot boundary.

Stages that do not apply to the verified policy are omitted. Missing or expired evidence produces a Blocked result with no stages.

## Safety boundary

- This is a planner only. `ExecutionEnabled` is always false.
- It does not enable or disable Windows optional features, configure Assigned Access, write a transaction journal, mutate policy, or reboot.
- A plan is not proof that shortcuts are blocked and is not approval for deployment to school computers.
- A future executor must implement durable intent, exact baseline read-back, administrator exemption, the existing emergency breakout path, reboot-aware recovery, post-reboot effective-state verification, and tested rollback before any production activation is considered.
- Validate only in disposable Windows virtual machines until the full transaction and rollback path has passed independent testing.
