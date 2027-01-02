using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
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
    private readonly string _studentSid = "S-1-5-21-100-200-300-1001";
    private readonly string _examUrl = "https://examguard.citymarketbusiness.online/student/exam/123";
    private readonly string _profileSha = new string('d', 64);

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
    public void AcceptsV2AuthorizationWithStudentUrlAndProfileDigest()
    {
        var now = DateTimeOffset.UtcNow;
        var result = NewVerifier()
            .Verify(CreateV2Envelope(now), Baseline(), "ExamGuard.KeyboardFilter.v1", _policySha, now);

        Assert.Equal(_studentSid, result.StudentSid);
        Assert.Equal(_examUrl, result.ExamUrl);
        Assert.Equal(_profileSha, result.ProfileSha256);
    }

    [Fact]
    public void RejectsV2AuthorizationMissingProfileBinding()
    {
        var now = DateTimeOffset.UtcNow;
        Assert.Throws<InvalidDataException>(() =>
            NewVerifier().Verify(CreateV2Envelope(now, includeProfile: false), Baseline(),
                "ExamGuard.KeyboardFilter.v1", _policySha, now));
    }

    [Fact]
    public void RejectsV2AuthorizationWithInvalidProfileDigest()
    {
        var now = DateTimeOffset.UtcNow;
        Assert.Throws<InvalidDataException>(() =>
            NewVerifier().Verify(CreateV2Envelope(now, profileSha: new string('z', 64)), Baseline(),
                "ExamGuard.KeyboardFilter.v1", _policySha, now));
    }

    [Fact]
    public void RejectsV2AuthorizationWithInvalidStudentSid()
    {
        var now = DateTimeOffset.UtcNow;
        Assert.Throws<InvalidDataException>(() =>
            NewVerifier().Verify(CreateV2Envelope(now, studentSid: "not-a-sid"), Baseline(),
                "ExamGuard.KeyboardFilter.v1", _policySha, now));
    }

    [Fact]
    public void RejectsV2AuthorizationWithNonHttpsExamUrl()
    {
        var now = DateTimeOffset.UtcNow;
        Assert.Throws<InvalidDataException>(() =>
            NewVerifier().Verify(CreateV2Envelope(now, examUrl: "http://examguard.example/exam"), Baseline(),
                "ExamGuard.KeyboardFilter.v1", _policySha, now));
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

    private string CreateV2Envelope(
        DateTimeOffset now,
        string? studentSid = null,
        string? examUrl = null,
        string? profileSha = null,
        bool includeProfile = true) => Sign(CreateV2Payload(now, studentSid, examUrl, profileSha, includeProfile));

    private string CreateV2Payload(
        DateTimeOffset now,
        string? studentSid = null,
        string? examUrl = null,
        string? profileSha = null,
        bool includeProfile = true)
    {
        var root = new JsonObject
        {
            ["v"] = 2,
            ["transactionId"] = _transactionId,
            ["deviceId"] = _deviceId,
            ["sessionId"] = _sessionId,
            ["attemptId"] = _attemptId,
            ["baselineSha256"] = _baselineSha,
            ["policyId"] = "ExamGuard.KeyboardFilter.v1",
            ["policySha256"] = _policySha,
            ["issuedAt"] = now.ToUnixTimeMilliseconds(),
            ["deadline"] = now.AddMinutes(5).ToUnixTimeMilliseconds(),
            ["studentSid"] = studentSid ?? _studentSid,
            ["examUrl"] = examUrl ?? _examUrl,
        };
        if (includeProfile)
            root["profileSha256"] = profileSha ?? _profileSha;
        return root.ToJsonString();
    }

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
