# ExamGuard Full Lockdown Activation Acceptance

## Safety boundary

Full Lockdown remains **PlanOnly** and `ExecutionEnabled = false`. The activation
executor must not be registered in the recovery service dependency-injection
container until the acceptance gates below have passed. A passing unit-test run
is not permission to enable lockdown on school devices.

The current Assigned Access and Keyboard Filter restore adapters are recovery
components. They restore a previously captured baseline; they are not activation
providers and must not be repurposed as activation adapters.

## Required activation provider contract

A future activation adapter must expose only fixed, typed operations. It must
not accept arbitrary PowerShell, registry paths, WMI class names, XML, or policy
fragments from a caller.

1. Capture a transaction-bound baseline before the first provider mutation.
2. Persist the baseline durably and verify its digest before proceeding.
3. Apply only the exact Assigned Access profile derived from the locally pinned,
   signature-verified policy.
4. Apply only the exact Keyboard Filter rule set derived from that same policy.
5. Read back both providers and compare normalized effective configuration with
   the immutable activation intent.
6. Verify effective Windows behavior after the required sign-in/reboot boundary.
7. Roll back only changes owned by this transaction. If ownership or the prior
   state is uncertain, stop and require protected recovery review.

Every provider mutation must be preceded by a durable journal event and a fresh
assessment of authorization, lease, baseline, device/session/attempt identity,
Edge process binding, and Windows capabilities.

## Required automated tests

- Reject a missing, duplicate, corrupt, or mismatched immutable activation intent.
- Reject a journal whose transaction, device, session, or attempt differs from
  the immutable intent.
- Reject interrupted transactions; never resume policy application automatically.
- Reject expired authorization/lease and stale baseline evidence.
- Reject a Windows edition/build outside the signed local policy.
- Reject missing Assigned Access or Keyboard Filter providers.
- Reject feature state that is disabled or indeterminate when the activation
  path requires the feature to be enabled.
- Prove that no provider mutation occurs when any preflight check fails.
- Prove journal-first ordering for each mutation and durable rollback outcomes.
- Prove rollback does not modify unrelated administrator policy.
- Prove cancellation, process termination, service restart, and power loss at
  every journal boundary fail closed.

## Windows VM acceptance matrix

Use disposable, clean virtual machines and snapshots. Do not test first on
student devices or production school computers.

| Platform | Expected result |
|---|---|
| Windows 10 Pro | Full Lockdown blocked; managed Edge kiosk fallback only |
| Windows 10 Education | Candidate only after servicing eligibility, provider, reboot, and rollback tests |
| Windows 10 Enterprise / supported LTSC | Candidate only after exact build/channel validation and full tests |
| Windows 11 Pro | Full Lockdown blocked; managed Edge kiosk fallback only |
| Windows 11 Education | Candidate only after provider, reboot, and rollback tests |
| Windows 11 Enterprise / IoT Enterprise | Candidate only after exact edition/build validation and full tests |

For each candidate edition, verify fresh install, enrollment, student sign-in,
exam launch, shell restrictions, keyboard shortcuts, network loss, Edge crash,
recovery-service restart, forced reboot, rollback, uninstall, and post-uninstall
normal Windows sign-in. Record OS edition/build, feature state, provider
read-back, event journal, and test evidence.

## Release gate

Full Lockdown may be considered for a controlled pilot only after:

- all unit and integration tests pass;
- every supported Windows edition has a completed VM report;
- recovery succeeds after interruption at every mutation boundary;
- installer install/upgrade/repair/uninstall tests pass;
- no critical or high-severity security findings remain;
- a documented administrator recovery procedure has been rehearsed.

Until then, retain the existing managed Edge process mode and keep Full Lockdown
execution disabled.
