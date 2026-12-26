using System.IO.Compression;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using AstralParty.Toys.Services;
using AstralParty.Toys.Services.Modding;
using Xunit;

namespace AstralParty.Toys.Tests;

public sealed class ForgeIntegrationTests
{
    [Fact]
    public void ForgeAuthService_ProtectsTokenPerHostViaDpapiAndIsolatesHosts()
    {
        var tempDir = Path.Combine(Path.GetTempPath(), "toys-forge-auth-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(tempDir);
        try
        {
            var store = ToysConfigStore.ForRoot(tempDir);
            var auth = new ForgeAuthService(store);

            auth.SaveSession(
                "https://forge.hiynet.com/",
                "fhy_toys_secret_12345",
                "full",
                99,
                "AstralParty Toys (PC)",
                DateTimeOffset.UtcNow.AddDays(90),
                10,
                1000000010,
                "Toys Author",
                "toysauthor",
                "",
                "user");

            // Plaintext token must never appear in config JSON on disk
            var diskJson = File.ReadAllText(store.FilePath);
            Assert.DoesNotContain("fhy_toys_secret_12345", diskJson);

            // Normalized lookup matches and isolates different hosts
            var loaded = auth.LoadSession("https://forge.hiynet.com");
            Assert.NotNull(loaded);
            Assert.Equal("fhy_toys_secret_12345", loaded!.Value.Token);
            Assert.Equal("full", loaded.Value.Session.Scope);
            Assert.Equal(1000000010, loaded.Value.Session.PublicUid);

            Assert.Null(auth.LoadSession("https://other.forge.local"));

            auth.ClearSession("https://forge.hiynet.com");
            Assert.Null(auth.LoadSession("https://forge.hiynet.com"));
        }
        finally
        {
            if (Directory.Exists(tempDir)) Directory.Delete(tempDir, recursive: true);
        }
    }

    [Fact]
    public async Task ForgeApiService_DeviceFlowAndResourceDeltaUpload_WorkEndToEnd()
    {
        var tempDir = Path.Combine(Path.GetTempPath(), "toys-forge-api-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(tempDir);
        try
        {
            var zipPath = Path.Combine(tempDir, "sample_pack.zip");
            string fileSha;
            using (var zip = ZipFile.Open(zipPath, ZipArchiveMode.Create))
            {
                var entry = zip.CreateEntry("resource.json");
                var bytes = Encoding.UTF8.GetBytes("{\"id\":\"sample_pack\",\"type\":\"content_pack\",\"version\":\"1.0.0\"}");
                fileSha = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
                using var s = entry.Open();
                s.Write(bytes);
            }

            var uploadedMissing = false;
            var handler = new StubHandler((req, _) =>
            {
                var path = req.RequestUri!.AbsolutePath;
                if (req.Method == HttpMethod.Post && path == "/api/auth/device/code")
                {
                    return Json(HttpStatusCode.OK, new
                    {
                        deviceCode = "dev_code_toys_1234567890",
                        userCode = "WXYZ-2345",
                        verificationUri = "https://forge.test/device",
                        verificationUriComplete = "https://forge.test/device?user_code=WXYZ-2345",
                        expiresIn = 900,
                        interval = 5,
                        requestedScope = "full"
                    });
                }

                if (req.Method == HttpMethod.Post && path == "/api/auth/device/token")
                {
                    return Json(HttpStatusCode.OK, new
                    {
                        accessToken = "fhy_toys_minted_tok",
                        tokenType = "Bearer",
                        scope = "full",
                        tokenId = 12,
                        tokenName = "AstralParty Toys (PC)",
                        clientName = "toys",
                        user = new { userId = 3, publicUid = 1000000003, displayName = "Alice", handle = "alice", role = "user" }
                    });
                }

                if (req.Method == HttpMethod.Post && path == "/api/resource-submissions/uploads/delta")
                {
                    Assert.Equal("Bearer fhy_toys_minted_tok", req.Headers.Authorization?.ToString());
                    return Json(HttpStatusCode.Created, new
                    {
                        uploadId = "up_toys_1",
                        resourceType = "content_pack",
                        fileName = "sample_pack.zip",
                        status = "uploading",
                        instantHit = false,
                        totalFiles = 1,
                        reusedFiles = 0,
                        reusedBytes = 0,
                        missingBytes = 64,
                        fileChunkSize = 8 * 1024 * 1024,
                        missingFileShas = new[] { fileSha }
                    });
                }

                if (req.Method == HttpMethod.Put && path == $"/api/resource-submissions/uploads/delta/up_toys_1/files/{fileSha}")
                {
                    uploadedMissing = true;
                    return Json(HttpStatusCode.OK, new { sha256 = fileSha, uploaded = true });
                }

                if (req.Method == HttpMethod.Post && path == "/api/resource-submissions/uploads/delta/up_toys_1/complete")
                {
                    return Json(HttpStatusCode.Accepted, new
                    {
                        id = "rs_toys_1",
                        status = "draft",
                        inspectStatus = "queued",
                        resourceId = "sample_pack",
                        resourceType = "content_pack",
                        version = "1.0.0"
                    });
                }

                if (req.Method == HttpMethod.Get && path == "/api/resource-submissions/rs_toys_1")
                {
                    return Json(HttpStatusCode.OK, new
                    {
                        id = "rs_toys_1",
                        status = "draft",
                        inspectStatus = "passed",
                        inspectStage = "校验通过",
                        resourceId = "sample_pack",
                        resourceType = "content_pack",
                        version = "1.0.0"
                    });
                }

                return new HttpResponseMessage(HttpStatusCode.NotFound);
            });

            using var api = new ForgeApiService { ApiHandlerOverride = handler };
            var started = await api.StartDeviceAuthAsync("https://forge.test", "full", "PC");
            Assert.Equal("WXYZ-2345", started.UserCode);

            var minted = await api.PollDeviceTokenAsync("https://forge.test", started.DeviceCode);
            Assert.Equal("fhy_toys_minted_tok", minted.AccessToken);
            Assert.Equal("full", minted.Scope);

            var phases = new List<string>();
            var summary = await api.UploadResourcePackageAndInspectAsync(
                "https://forge.test",
                minted.AccessToken,
                zipPath,
                "content_pack",
                null,
                useDelta: true,
                new Progress<ForgeUploadProgress>(p => phases.Add(p.Phase)));

            Assert.True(uploadedMissing);
            Assert.Equal("rs_toys_1", summary.Id);
            Assert.Equal("passed", summary.InspectStatus);
            Assert.NotEmpty(phases);
        }
        finally
        {
            if (Directory.Exists(tempDir)) Directory.Delete(tempDir, recursive: true);
        }
    }

    private static HttpResponseMessage Json(HttpStatusCode code, object body)
        => new(code)
        {
            Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "application/json")
        };

    private sealed class StubHandler(Func<HttpRequestMessage, CancellationToken, HttpResponseMessage> fn) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
            => Task.FromResult(fn(request, cancellationToken));
    }
}
