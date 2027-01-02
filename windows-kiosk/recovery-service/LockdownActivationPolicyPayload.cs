using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace ExamGuard.RecoveryService;

/// <summary>
/// A single concrete Keyboard Filter rule to apply. <c>Key</c> uses the same
/// identity scheme as the captured baseline: <c>Predefined:&lt;Id&gt;</c>,
/// <c>Custom:&lt;Id&gt;</c>, or <c>Scancode:&lt;modifiers&gt;:&lt;XXXX&gt;</c>.
/// <c>Enabled</c> is the desired final state (true = allowed, false = blocked).
/// </summary>
public sealed record KeyboardFilterRule(string Key, bool Enabled);

/// <summary>
/// The concrete, appliable lockdown payload: the exact pinned Assigned Access
/// XML and the exact Keyboard Filter rule set to apply, plus a digest binding
/// the two together. The adapter never accepts free-form XML or rule keys; it
/// only applies what this payload supplies and re-reads the provider to prove
/// the result matches.
/// </summary>
public sealed record LockdownActivationPolicyPayload(
    string AssignedAccessProfileXml,
    IReadOnlyList<KeyboardFilterRule> KeyboardFilterRules,
    string Sha256)
{
    public static LockdownActivationPolicyPayload Create(
        string assignedAccessProfileXml,
        IEnumerable<KeyboardFilterRule> keyboardFilterRules)
    {
        if (string.IsNullOrWhiteSpace(assignedAccessProfileXml))
            throw new InvalidDataException("Assigned Access profile XML is required.");

        var rules = keyboardFilterRules?.ToList()
            ?? throw new InvalidDataException("Keyboard Filter rule set is required.");
        if (rules.Count == 0)
            throw new InvalidDataException("Keyboard Filter rule set is empty.");

        var duplicates = rules
            .GroupBy(rule => rule.Key, StringComparer.Ordinal)
            .Where(group => group.Count() > 1)
            .Select(group => group.Key)
            .ToList();
        if (duplicates.Count > 0)
            throw new InvalidDataException("Duplicate Keyboard Filter rule key: " + string.Join(", ", duplicates));

        if (assignedAccessProfileXml.Length > 1_048_576)
            throw new InvalidDataException("Assigned Access profile XML exceeds the safety limit.");

        var canonical = JsonSerializer.Serialize(new
        {
            AssignedAccessProfileXml = assignedAccessProfileXml,
            Rules = rules.Select(rule => new { rule.Key, rule.Enabled }).ToArray()
        }, new JsonSerializerOptions { WriteIndented = false });

        var sha256 = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(canonical)))
            .ToLowerInvariant();
        return new LockdownActivationPolicyPayload(assignedAccessProfileXml, rules, sha256);
    }

    public static bool Verify(LockdownActivationPolicyPayload payload, string expectedSha256)
    {
        if (payload is null) return false;
        return string.Equals(payload.Sha256, expectedSha256, StringComparison.OrdinalIgnoreCase);
    }
}

/// <summary>
/// Supplies the concrete policy payload for a transaction. The caller that
/// implements this is responsible for binding the payload to the signed policy
/// authorization and the immutable intent digest before the adapter runs. The
/// adapter still re-reads the provider after every mutation and refuses to
/// report success unless live provider state equals this payload.
/// </summary>
public interface ILockdownActivationPolicySource
{
    Task<LockdownActivationPolicyPayload> LoadAsync(
        string expectedPolicySha256, CancellationToken cancellationToken);
}

/// <summary>
/// Verifies that the student session actually behaves as locked down after the
/// provider has applied and (where required) rebooted. Provider read-back alone
/// is not effective-behavior evidence. The default implementation fails closed:
/// without a dedicated verifier that has passed disposable-VM acceptance, no
/// transaction may report success.
/// </summary>
public interface IEffectiveBehaviorVerifier
{
    Task<bool> VerifyAsync(
        VerifiedLockdownActivationEvidence evidence,
        RecoveryLockdownActivationIntent intent,
        CancellationToken cancellationToken);
}

/// <summary>
/// Fail-closed default effective-behavior verifier. Returns false so the
/// executor rolls back rather than claim a lockout it cannot prove. A real
/// verifier must be wired only after disposable-VM acceptance.
/// </summary>
public sealed class UnverifiedEffectiveBehaviorVerifier : IEffectiveBehaviorVerifier
{
    public Task<bool> VerifyAsync(
        VerifiedLockdownActivationEvidence evidence,
        RecoveryLockdownActivationIntent intent,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        return Task.FromResult(false);
    }
}