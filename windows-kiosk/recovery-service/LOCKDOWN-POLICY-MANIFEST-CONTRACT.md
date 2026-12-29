# Windows lockdown policy manifest contract

## Status

**Contract proposal only — no policy is approved and no Windows policy is applied.**

This document defines the minimum shape and integrity rules for a future, locally approved ExamGuard Windows lockdown policy. It is not a production policy, does not list or activate shortcut rules, and does not authorize Assigned Access, Keyboard Filter, feature installation, or reboot.

## Security boundary

A future activation flow must require all of the following independently:

1. A manifest installed through a trusted, administrator-controlled provisioning process.
2. A locally pinned expected SHA-256 digest for that exact manifest. A manifest must not be allowed to approve itself by supplying its own digest.
3. A server-signed, short-lived lockdown authorization whose `policyId` and `policySha256` exactly match the locally pinned values.
4. A freshly verified pre-lockdown recovery baseline and the durable accepted session lease, with exact transaction, device, session, attempt, and baseline-digest binding.
5. A supported Windows edition/build and a successful, read-only recovery/rollback readiness check.
6. An activation transaction with durable intent, crash recovery, exact post-change read-back, and tested rollback.

Any missing, malformed, unknown, unsupported, or mismatched input must stop before the first Windows mutation. The installer, student agent, browser, and request body must never be able to choose or replace the trusted manifest or pinned digest.

## Manifest format (schema version 1)

The manifest is a UTF-8 JSON object with exactly these top-level properties:

| Property | Type | Requirement |
| --- | --- | --- |
| `schemaVersion` | integer | Exactly `1` |
| `policyId` | string | Stable ASCII identifier, 1–128 characters |
| `displayName` | string | Human-readable ASCII label, 1–128 characters |
| `platform` | object | Exact Windows platform support declaration |
| `components` | object | Explicit component intent and supported edition gates |
| `recovery` | object | Required recovery invariants |

Unknown or duplicate properties are rejected. Required properties cannot be null. No default values are inferred for omitted fields.

### Platform

`platform` contains exactly:

- `family`: the literal `WindowsClient`;
- `minimumBuild`: positive integer;
- `maximumBuild`: positive integer greater than or equal to `minimumBuild`.

A future implementation must compare the detected OS family and build against this range before activation. A version string alone is not sufficient evidence of support.

### Components

`components` contains exactly:

- `assignedAccess`: an object with `enabled` (boolean) and `mode` (one of `SingleApp`, `None`);
- `keyboardFilter`: an object with `enabled` (boolean), `supportedEditions` (unique allowlisted strings), and `blockedKeys` (unique documented key identifiers).

Schema version 1 accepts these edition identifiers only: `Education`, `Enterprise`, `IoTEnterprise`, and `IoTEnterpriseLTSC`. A future validator must also confirm the actual Windows SKU and optional-feature availability. It must not infer Keyboard Filter support from the product name alone.

The contract deliberately does **not** define a production `blockedKeys` list. Each identifier must be matched to an exact Microsoft-documented Keyboard Filter predefined key or a separately reviewed and tested custom mapping before a policy can be approved. Unknown identifiers are rejected. In particular, do not invent an `Alt+Esc` identifier or claim it is blocked without verified mapping and Windows VM evidence.

### Recovery invariants

`recovery` contains exactly:

- `administratorExemptionRequired`: must be `true`;
- `preserveBreakoutKeyFromBaseline`: must be `true`;
- `blockCtrlAltDelete`: must be `false`;
- `rollbackRequired`: must be `true`;
- `postRebootReadbackRequired`: must be `true`.

A policy that violates any invariant is rejected. The breakout key is read from the verified device baseline; it is not supplied by a remote manifest. The administrator exemption remains enabled. Ctrl+Alt+Del is never included in the blocked-key list.

## Exact-byte digest

The policy digest is SHA-256 over the exact manifest file bytes:

- UTF-8 without a byte-order mark;
- JSON with no trailing bytes after the closing brace;
- no comments or trailing commas;
- no duplicate properties;
- the file bytes are hashed as installed; the validator must not parse and reserialize the JSON before hashing.

The digest is represented as 64 lowercase hexadecimal characters. The trusted installer/provisioning process pins the expected digest separately from the manifest. The Recovery Service computes the digest from the installed file and compares it in constant time with the protected pinned value before parsing or using the manifest.

Any byte-level change, including whitespace or property-order changes, produces a different digest and requires a newly reviewed and pinned policy version.

## Approval and activation requirements

- A manifest is not approved merely because it parses or has a valid digest.
- A policy ID is immutable: changed behavior requires a new policy ID and a new review.
- The server may issue an authorization only for a policy ID/digest pair already approved by trusted deployment configuration.
- The Recovery Service must check the durable accepted lease record and compare transaction, device, session, attempt, and baseline digest before accepting authorization.
- Authorization expiry, replay, lease expiry, stale baseline, edition mismatch, missing recovery readiness, or any state drift must fail closed.
- No activation code may be called directly from the installer or from an untrusted pipe command.
- All policy mutation and reboot remain disabled until rollback and independent post-reboot effective-state evidence pass on disposable Windows 10/11 VMs for every supported edition.

## Explicit non-goals

This contract does not implement a policy manifest parser, trusted pin store, API issuer, lease integration, policy dispatcher, Windows policy adapter, rollback, or shortcut filtering. It does not change school-owned devices and is not permission to deploy to them.
