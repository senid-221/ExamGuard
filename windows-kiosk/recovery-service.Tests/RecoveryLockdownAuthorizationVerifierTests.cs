using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoveryLockdownAuthorizationVerifierTests : IDisposable
{
    private readonly RSA _rsa = RSA.Create(2048);
    private readonly string _transactionId = Guid.NewGuid().ToString();
    private readonly string _deviceId = Guid.NewGuid().ToString();
    private readonly string _sessionId = Guid.NewGuid().ToString();
    private readonly string _attemptId = Guid.NewGuid().ToString();
    private readonly string _baselineSha = new string('a', 64);
    private readonly string _policySha = new string('b', 64);

    [Fact]
    public void AcceptsValidShortLivedAuthorizationBoundToVerifiedBaseline()
    {
        var now = DateTimeOffset.UtcNow;
        var verifier = NewVerifier();
        var result = verifier.Verify(CreateEnvelope(now), Baseline(), "ExamGuard.KeyboardFilter.v1", _policySha, now);

        Assert.Equal(_transactionId, result.TransactionId);
        Assert.Equal(_deviceId, result.DeviceId);
        Assert.Equal(_sessionId, result.SessionId);
        Assert.Equal(_attemptId, result.AttemptId);
        Assert.Equal(_baselineSha, result.BaselineSha256);
        Assert.Equal("ExamGuard.KeyboardFilter.v1", result.PolicyId);
        Assert.Equal(_policySha, result.PolicySha256);
    }

    [Fact]
    public void RejectsAuthorizationForDifferentBaselineIdentity()
    {
        var now = DateTimeOffset.UtcNow;
        var other = Baseline() with { DeviceId = Guid.NewGuid().ToString() };

        Assert.Throws<InvalidDataException>(() =>
            NewVerifier().Verify(CreateEnvelope(now), other, "ExamGuard.KeyboardFilter.v1", _policySha, now));
    }

    [Fact]
    public void RejectsExpiredAuthorization()
    {
        var now = DateTimeOffset.UtcNow;
        Assert.Throws<InvalidDataException>(() =>
            NewVerifier().Verify(CreateEnvelope(now.AddMinutes(-20)), Baseline(), "ExamGuard.KeyboardFilter.v1", _policySha, now));
    }

    [Fact]
    public void RejectsModifiedSignedPayload()
    {
        var now = DateTimeOffset.UtcNow;
        var envelope = CreateEnvelope(now);
        var parts = envelope.Split('.');
        var altered = Base64Url(Encoding.UTF8.GetBytes(Payload(now).Replace(_policySha, new string('c', 64))));
        Assert.Throws<CryptographicException>(() =>
            NewVerifier().Verify(parts[0] + "." + altered + "." + parts[2], Baseline(), "ExamGuard.KeyboardFilter.v1", _policySha, now));
    }

    [Fact]
    public void RejectsAuthorizationForDifferentLocalPolicyDigest()
    {
        var now = DateTimeOffset.UtcNow;
        Assert.Throws<InvalidDataException>(() =>
            NewVerifier().Verify(CreateEnvelope(now), Baseline(), "ExamGuard.KeyboardFilter.v1", new string('c', 64), now));
    }

    [Fact]
    public void RejectsDuplicateOrUnknownClaims()
    {
        var now = DateTimeOffset.UtcNow;
        var invalid = Payload(now).Replace("\"v\":1,", "\"v\":1,\"v\":1,");
        var envelope = Sign(invalid);
        Assert.Throws<InvalidDataException>(() =>
            NewVerifier().Verify(envelope, Baseline(), "ExamGuard.KeyboardFilter.v1", _policySha, now));
    }

    private RecoveryLockdownAuthorizationVerifier NewVerifier() =>
        new(new FakeKeys(_rsa.ExportSubjectPublicKeyInfoPem()));

    private VerifiedRecoveryBaseline Baseline()
    {
        using var assigned = JsonDocument.Parse("{\"wasConfigured\":false,\"profileXml\":null}");
        using var keyboard = JsonDocument.Parse("{\"featureEnabled\":false,\"rules\":[],\"settings\":{\"DisableKeyboardFilterForAdministrators\":\"true\",\"ForceOffAccessibility\":\"false\",\"BreakoutKeyScanCode\":\"91\"}}");
        return new VerifiedRecoveryBaseline(
            _transactionId, _deviceId, _sessionId, DateTimeOffset.UtcNow,
            assigned.RootElement.Clone(), keyboard.RootElement.Clone(), _baselineSha, _attemptId);
    }

    private string CreateEnvelope(DateTimeOffset now) => Sign(Payload(now));

    private string Payload(DateTimeOffset now) => JsonSerializer.Serialize(new
    {
        v = 1,
        transactionId = _transactionId,
        deviceId = _deviceId,
        sessionId = _sessionId,
        attemptId = _attemptId,
        baselineSha256 = _baselineSha,
        policyId = "ExamGuard.KeyboardFilter.v1",
        policySha256 = _policySha,
        issuedAt = now.ToUnixTimeMilliseconds(),
        deadline = now.AddMinutes(5).ToUnixTimeMilliseconds()
    });

    private string Sign(string payload)
    {
        var encoded = Base64Url(Encoding.UTF8.GetBytes(payload));
        var signature = _rsa.SignData(Encoding.ASCII.GetBytes(encoded), HashAlgorithmName.SHA256, RSASignaturePadding.Pss);
        return "test-key." + encoded + "." + Base64Url(signature);
    }

    private static string Base64Url(byte[] value) =>
        Convert.ToBase64String(value).TrimEnd('=').Replace('+', '-').Replace('/', '_');

    public void Dispose() => _rsa.Dispose();

    private sealed class FakeKeys(string pem) : ITrustedLeasePublicKeyStore
    {
        public string ReadPublicKeyPem(string keyId) =>
            keyId == "test-key" ? pem : throw new InvalidDataException("Untrusted key.");
    }
}
