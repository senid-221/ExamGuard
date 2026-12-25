using System.Text;
using System.Text.Json;
using ExamGuard.RecoveryService;
using Xunit;

namespace ExamGuard.RecoveryService.Tests;

public sealed class RecoverySessionLeaseVerifierTests
{
    private const string DeviceToken = "ExamGuard-fixture-device-token-2026";
    private static readonly DateTimeOffset Now =
        new(2026, 12, 25, 20, 30, 0, TimeSpan.Zero);
    private static readonly RecoverySessionLeaseIdentity Expected = new(
        "11111111-1111-4111-8111-111111111111",
        "22222222-2222-4222-8222-222222222222",
        "33333333-3333-4333-8333-333333333333",
        "44444444-4444-4444-8444-444444444444",
        "55555555-5555-4555-8555-555555555555");

    private static string FixtureLease()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "Fixtures", "typescript-session-lease.json");
        using var fixture = JsonDocument.Parse(File.ReadAllText(path));
        return fixture.RootElement.GetProperty("lease").GetString()!;
    }

    [Fact]
    public void VerifiesApiCompatibleHmacLeaseAndAllIdentityClaims()
    {
        var verified = RecoverySessionLeaseVerifier.Verify(FixtureLease(), DeviceToken, Expected, Now);

        Assert.Equal(1, verified.Version);
        Assert.Equal(Expected.DeviceId, verified.DeviceId);
        Assert.Equal(Expected.SessionId, verified.SessionId);
        Assert.Equal(Expected.AttemptId, verified.AttemptId);
        Assert.Equal(Expected.InstitutionId, verified.InstitutionId);
        Assert.Equal(Expected.ExamId, verified.ExamId);
        Assert.Equal(DateTimeOffset.Parse("2026-12-25T20:00:00Z"), verified.IssuedAtUtc);
        Assert.Equal(DateTimeOffset.Parse("2026-12-25T21:00:00Z"), verified.DeadlineUtc);
    }

    [Fact]
    public void RejectsWrongDeviceToken()
    {
        Assert.Throws<System.Security.Cryptography.CryptographicException>(() =>
            RecoverySessionLeaseVerifier.Verify(FixtureLease(), DeviceToken + "-wrong", Expected, Now));
    }

    [Fact]
    public void RejectsTamperedPayload()
    {
        var lease = FixtureLease();
        var parts = lease.Split('.');
        var payload = Encoding.UTF8.GetString(Decode(parts[0])).Replace("\"examId\":\"5555", "\"examId\":\"6555");
        var tampered = Encode(Encoding.UTF8.GetBytes(payload)) + "." + parts[1];

        Assert.Throws<System.Security.Cryptography.CryptographicException>(() =>
            RecoverySessionLeaseVerifier.Verify(tampered, DeviceToken, Expected, Now));
    }

    [Theory]
    [InlineData("DeviceId")]
    [InlineData("SessionId")]
    [InlineData("AttemptId")]
    [InlineData("InstitutionId")]
    [InlineData("ExamId")]
    public void RejectsEveryIdentityMismatch(string property)
    {
        var mismatched = property switch
        {
            "DeviceId" => Expected with { DeviceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
            "SessionId" => Expected with { SessionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
            "AttemptId" => Expected with { AttemptId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
            "InstitutionId" => Expected with { InstitutionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
            _ => Expected with { ExamId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }
        };

        Assert.Throws<InvalidDataException>(() =>
            RecoverySessionLeaseVerifier.Verify(FixtureLease(), DeviceToken, mismatched, Now));
    }

    [Fact]
    public void RejectsExpiredLease()
    {
        var expired = SignPayload("{\"v\":1,\"sessionId\":\"22222222-2222-4222-8222-222222222222\",\"deviceId\":\"11111111-1111-4111-8111-111111111111\",\"attemptId\":\"33333333-3333-4333-8333-333333333333\",\"institutionId\":\"44444444-4444-4444-8444-444444444444\",\"examId\":\"55555555-5555-4555-8555-555555555555\",\"issuedAt\":1798228800000,\"deadline\":1798230599999}");
        Assert.Throws<InvalidDataException>(() =>
            RecoverySessionLeaseVerifier.Verify(expired, DeviceToken, Expected, Now));
    }

    [Fact]
    public void RejectsFutureIssuedLeaseOutsideClockSkew()
    {
        var future = SignPayload("{\"v\":1,\"sessionId\":\"22222222-2222-4222-8222-222222222222\",\"deviceId\":\"11111111-1111-4111-8111-111111111111\",\"attemptId\":\"33333333-3333-4333-8333-333333333333\",\"institutionId\":\"44444444-4444-4444-8444-444444444444\",\"examId\":\"55555555-5555-4555-8555-555555555555\",\"issuedAt\":1798230631000,\"deadline\":1798232400000}");
        Assert.Throws<InvalidDataException>(() =>
            RecoverySessionLeaseVerifier.Verify(future, DeviceToken, Expected, Now));
    }

    [Fact]
    public void RejectsUnknownAndDuplicateClaims()
    {
        var unknown = SignPayload("{\"v\":1,\"sessionId\":\"22222222-2222-4222-8222-222222222222\",\"deviceId\":\"11111111-1111-4111-8111-111111111111\",\"attemptId\":\"33333333-3333-4333-8333-333333333333\",\"institutionId\":\"44444444-4444-4444-8444-444444444444\",\"examId\":\"55555555-5555-4555-8555-555555555555\",\"issuedAt\":1798228800000,\"deadline\":1798232400000,\"admin\":true}");
        var duplicate = SignPayload("{\"v\":1,\"v\":1,\"sessionId\":\"22222222-2222-4222-8222-222222222222\",\"deviceId\":\"11111111-1111-4111-8111-111111111111\",\"attemptId\":\"33333333-3333-4333-8333-333333333333\",\"institutionId\":\"44444444-4444-4444-8444-444444444444\",\"examId\":\"55555555-5555-4555-8555-555555555555\",\"issuedAt\":1798228800000,\"deadline\":1798232400000}");

        Assert.Throws<InvalidDataException>(() => RecoverySessionLeaseVerifier.Verify(unknown, DeviceToken, Expected, Now));
        Assert.Throws<InvalidDataException>(() => RecoverySessionLeaseVerifier.Verify(duplicate, DeviceToken, Expected, Now));
    }

    [Theory]
    [InlineData("a.b")]
    [InlineData("====.abcd")]
    [InlineData("eyJ2IjoxfQ==.abcd")]
    public void RejectsMalformedOrNonCanonicalBase64Url(string lease)
    {
        Assert.ThrowsAny<Exception>(() =>
            RecoverySessionLeaseVerifier.Verify(lease, DeviceToken, Expected, Now));
    }

    private static string SignPayload(string json)
    {
        var tokenHash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(Encoding.UTF8.GetBytes(DeviceToken))).ToLowerInvariant();
        var key = Encoding.UTF8.GetBytes(tokenHash);
        var payload = Encode(Encoding.UTF8.GetBytes(json));
        var signature = System.Security.Cryptography.HMACSHA256.HashData(key, Encoding.ASCII.GetBytes(payload));
        return payload + "." + Encode(signature);
    }

    private static byte[] Decode(string value)
    {
        var normalized = value.Replace('-', '+').Replace('_', '/');
        normalized += new string('=', (4 - normalized.Length % 4) % 4);
        return Convert.FromBase64String(normalized);
    }

    private static string Encode(byte[] value) =>
        Convert.ToBase64String(value).TrimEnd('=').Replace('+', '-').Replace('/', '_');
}
