# Keyboard Filter baseline coverage

The read-only recovery baseline now captures three global settings from Microsoft's `WEKF_Settings` provider in addition to the feature state and predefined/custom/scancode rules:

- `DisableKeyboardFilterForAdministrators` — preserves the administrator exemption.
- `ForceOffAccessibility` — preserves the existing Ease of Access behavior.
- `BreakoutKeyScanCode` — preserves the five-press keyboard breakout route.

Capture fails closed if any setting is missing, duplicated, or malformed. Restore writes the captured values back and reads them back before it can report a match. The existing compatibility path still accepts previously signed snapshots without the optional `settings` object; newly captured baselines always include it.

This is a recovery-integrity improvement, not policy activation. It does not enable Keyboard Filter, add blocked keys, configure Assigned Access, or claim that any shortcut is blocked. Microsoft documents the global settings and notes that administrator behavior takes effect at sign-in, while changing the breakout scan code requires a restart.

References:
- https://learn.microsoft.com/en-us/windows/configuration/keyboard-filter/wekf-settings
- https://learn.microsoft.com/en-us/windows/configuration/keyboard-filter/modify-global-settings
