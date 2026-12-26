using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using AstralParty.Toys.Services;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

/// <summary>
/// 市场客户端：市场地址规范化、版本比较、地址拼接、目录/详情解析、封面缓存与包下载。
/// 全部走本地假 HTTP 管道，默认离线可跑；不碰用户真实的封面缓存目录。
/// </summary>
public sealed class WorkshopServiceTests
{
    private const string Default = WorkshopService.DefaultBaseUrl;
    private const string Forge = "http://forge.test";

    // ============================== 使用同意 ==============================

    [Fact]
    public void Consent_IsGrantedOnlyForTheCurrentNoticeVersion()
    {
        Assert.Equal(3, WorkshopConsent.CurrentVersion);
        Assert.False(WorkshopConsent.IsGranted(new ReplayLibrarySettings()));
        Assert.False(WorkshopConsent.IsGranted(new ReplayLibrarySettings
        {
            WorkshopConsentVersion = 2
        }));
        Assert.False(WorkshopConsent.IsGranted(new ReplayLibrarySettings
        {
            WorkshopConsentVersion = WorkshopConsent.CurrentVersion - 1
        }));
        Assert.True(WorkshopConsent.IsGranted(new ReplayLibrarySettings
        {
            WorkshopConsentVersion = WorkshopConsent.CurrentVersion
        }));
        Assert.True(WorkshopConsent.IsGranted(new ReplayLibrarySettings
        {
            WorkshopConsentVersion = WorkshopConsent.CurrentVersion + 1
        }));
    }

    [Fact]
    public void Consent_IsPersistedWithTheOtherSettings()
    {
        using var sandbox = new TestSandbox("ap-workshop-consent");
        var game = sandbox.EnsureDirectory("game");
        var profile = sandbox.EnsureDirectory("profile");

        var service = new ReplayLibraryService(TestPaths.AppDirectory, game, profile);
        var settings = service.Settings;
        settings.WorkshopConsentVersion = WorkshopConsent.CurrentVersion;
        settings.WorkshopConsentAt = new DateTimeOffset(2026, 10, 31, 12, 0, 0, TimeSpan.Zero);
        service.SaveSettings(settings);

        // 新实例重新读取配置文件：同意版本与时间都在。
        var reloaded = new ReplayLibraryService(TestPaths.AppDirectory, game, profile);
        Assert.Equal(WorkshopConsent.CurrentVersion, reloaded.Settings.WorkshopConsentVersion);
        Assert.Equal(new DateTimeOffset(2026, 10, 31, 12, 0, 0, TimeSpan.Zero), reloaded.Settings.WorkshopConsentAt);
        Assert.True(WorkshopConsent.IsGranted(reloaded.Settings));

        // 保存其它设置（不含同意字段）也必须保留同意记录。
        var other = reloaded.Settings;
        reloaded.SaveSettings(new ReplayLibrarySettings
        {
            LibraryRoot = other.LibraryRoot,
            AutoMaintain = other.AutoMaintain,
            KeepInGame = other.KeepInGame,
            Language = other.Language,
            WorkshopUrl = other.WorkshopUrl
        });
        Assert.True(WorkshopConsent.IsGranted(reloaded.Settings));
        Assert.Equal(WorkshopConsent.CurrentVersion, reloaded.Settings.WorkshopConsentVersion);
    }

    [Fact]
    public async Task WorkshopRequests_CarryTheToysUserAgent()
    {
        using var harness = new Harness();
        harness.Handler.Payload = Encoding.UTF8.GetBytes("""{"total":0,"items":[]}""");

        await harness.Service.GetListAsync(Forge, "zh-Hans", null, null, "updated", 1, 24);
        await harness.Service.DownloadPackageAsync(
            "https://example.test/mod.zip", harness.Sandbox.Combine("ua.zip"), null, CancellationToken.None);

        Assert.Equal(2, harness.Handler.UserAgents.Count);
        Assert.All(harness.Handler.UserAgents, agent =>
        {
            Assert.StartsWith("AstralParty Toys/", agent);
            Assert.Matches(@"^AstralParty Toys/\d+\.\d+", agent);
        });
        Assert.Equal(WorkshopService.UserAgent, harness.Handler.UserAgents[0]);
    }

    // ============================== 地址规范化 ==============================

    [Theory]
    [InlineData("http://localhost:15555", "http://localhost:15555")]
    [InlineData("http://localhost:15555/", "http://localhost:15555")]
    [InlineData("http://mods.example.com/", "http://mods.example.com")]
    [InlineData("HTTP://Mods.Example.com", "HTTP://Mods.Example.com")]
    [InlineData(" https://mods.example.com/workshop/ ", "https://mods.example.com/workshop")]
    [InlineData("HTTPS://Mods.Example.com", "HTTPS://Mods.Example.com")]
    [InlineData("forge.hiynet.com", "https://forge.hiynet.com")]
    [InlineData(" mods.example.com/workshop/ ", "https://mods.example.com/workshop")]
    [InlineData("localhost:15555", "https://localhost:15555")]
    [InlineData("", Default)]
    [InlineData(null, Default)]
    [InlineData("ftp://example.com", Default)]
    [InlineData("file:///C:/mods", Default)]
    [InlineData("javascript:alert(1)", Default)]
    [InlineData("mailto:user@example.com", Default)]
    [InlineData("not a url", Default)]
    [InlineData("https://", Default)]
    [InlineData("/api/mods", Default)]
    [InlineData("   ", Default)]
    public void NormalizeBaseUrl_PrependsHttpsForBareHostAndFallsBackForUnusableInput(string? value, string expected)
        => Assert.Equal(expected, WorkshopService.NormalizeBaseUrl(value));

    // ============================== 版本比较 ==============================

    [Theory]
    [InlineData("1.0.0", "1.0.0", 0)]
    [InlineData("1.0.1", "1.0.0", 1)]
    [InlineData("1.2", "1.10", -1)]          // 按数字比，不是按字符串比
    [InlineData("2.0.0", "10.0.0", -1)]
    [InlineData("1.2", "1.2.0", 0)]
    [InlineData("1.2.3.4", "1.2.3", 0)]      // 只比前三段
    [InlineData("1..2", "1.0.2", 0)]         // 空段按 0
    [InlineData("abc", "1.0.0", -1)]
    [InlineData("", "0.0.0", 0)]
    [InlineData(null, "0.0.0", 0)]
    [InlineData(" 1.0 ", "1.0.0", 0)]
    public void CompareVersions_ComparesNumericSegments(string? left, string? right, int expected)
        => Assert.Equal(expected, WorkshopService.CompareVersions(left, right));

    // ============================== 地址拼接 ==============================

    [Theory]
    [InlineData(Forge, "/api/mods/x/download", Forge + "/api/mods/x/download")]
    [InlineData(Forge, "api/mods/x/download", Forge + "/api/mods/x/download")]
    [InlineData(Forge + "/", "api/mods/x/download", Forge + "/api/mods/x/download")]
    [InlineData(Forge, "https://github.com/a/b/releases/download/v1/mod.zip",
        "https://github.com/a/b/releases/download/v1/mod.zip")]
    [InlineData(Forge, "HTTP://Example.com/x.zip", "HTTP://Example.com/x.zip")]
    [InlineData(Forge, "", "")]
    [InlineData(Forge, "   ", "")]
    public void ResolveUrl_LeavesAbsoluteLinksAndJoinsRelativeOnes(string baseUrl, string url, string expected)
        => Assert.Equal(expected, WorkshopService.ResolveUrl(baseUrl, url));

    [Fact]
    public void ResolveUrl_RepairsInvalidBaseUrl()
        => Assert.Equal(Default + "/api/mods/x/download",
            WorkshopService.ResolveUrl("not a url", "/api/mods/x/download"));

    // ============================== 进度 ==============================

    [Fact]
    public void DownloadProgress_PercentIsUnknownWithoutTotalAndClampedOtherwise()
    {
        Assert.Null(new WorkshopDownloadProgress(1024, null).Percent);
        Assert.Null(new WorkshopDownloadProgress(1024, 0).Percent);
        Assert.Equal(0, new WorkshopDownloadProgress(0, 2048).Percent);
        Assert.Equal(50, new WorkshopDownloadProgress(1024, 2048).Percent);
        Assert.Equal(100, new WorkshopDownloadProgress(4096, 2048).Percent);
    }

    // ============================== 目录与详情 ==============================

    [Fact]
    public async Task GetListAsync_SendsFilterAndPagingAndParsesItems()
    {
        using var harness = new Harness();
        harness.Handler.Payload = Encoding.UTF8.GetBytes("""
        {
          "apiVersion": 1,
          "generatedAt": "2026-10-31T00:00:00Z",
          "total": 1,
          "page": 2,
          "pageSize": 10,
          "tags": ["界面", "UI"],
          "items": [{
            "id": "HandViewerMod",
            "name": "手牌查看器",
            "summary": "看对手手牌",
            "author": "某人",
            "tags": ["界面"],
            "coverUrl": "/api/mods/HandViewerMod/cover?v=abc12345",
            "latestVersion": "1.2.3",
            "sdkVersion": "2.5.1",
            "sizeBytes": 2048,
            "sha256": "deadbeef",
            "downloadUrl": "/api/mods/HandViewerMod/download",
            "updatedAt": "2026-10-01T00:00:00Z",
            "downloads": 12,
            "featured": true
          }]
        }
        """);

        var list = await harness.Service.GetListAsync(
            Forge + "/", "zh-Hans", "手牌 查看", "界面", "downloads", 2, 10);

        var uri = Assert.Single(harness.Handler.Requests);
        Assert.StartsWith(Forge + "/api/mods?", uri);
        Assert.Contains("lang=zh-Hans", uri);
        Assert.Contains("sort=downloads", uri);
        Assert.Contains("page=2", uri);
        Assert.Contains("pageSize=10", uri);
        Assert.Contains("query=" + Uri.EscapeDataString("手牌 查看"), uri);
        Assert.Contains("tag=" + Uri.EscapeDataString("界面"), uri);

        Assert.Equal(1, list.Total);
        Assert.Equal(2, list.Page);
        Assert.Equal(["界面", "UI"], list.Tags);
        var item = Assert.Single(list.Items);
        Assert.Equal("HandViewerMod", item.Id);
        Assert.Equal("1.2.3", item.LatestVersion);
        Assert.Equal("/api/mods/HandViewerMod/download", item.DownloadUrl);
        Assert.True(item.Featured);
    }

    [Fact]
    public async Task GetListAsync_OmitsEmptyFilters()
    {
        using var harness = new Harness();
        harness.Handler.Payload = Encoding.UTF8.GetBytes("""{"total":0,"items":[]}""");

        await harness.Service.GetListAsync(Forge, "en", null, "  ", "updated", 1, 24);

        var uri = Assert.Single(harness.Handler.Requests);
        Assert.DoesNotContain("query=", uri);
        Assert.DoesNotContain("tag=", uri);
        Assert.Contains("page=1", uri);
        Assert.Contains("lang=en", uri);
    }

    [Fact]
    public async Task GetWindowsModVersionsAsync_FollowsServerPaginationAndSkipsAndroidOnlyMods()
    {
        using var harness = new Harness();
        harness.Handler.StatusFor = uri => uri.AbsolutePath == "/api/mod-catalog"
            ? HttpStatusCode.NotFound
            : HttpStatusCode.OK;
        harness.Handler.PayloadFor = uri => Encoding.UTF8.GetBytes(uri.Query.Contains("page=1&", StringComparison.Ordinal)
            ? """{"total":3,"pageSize":2,"items":[{"id":"NativeSpeedMod","latestVersion":"1.1.0","platforms":["windows"]},{"id":"PhoneOnly","latestVersion":"3.0.0","platforms":["android"]}]}"""
            : """{"total":3,"pageSize":2,"items":[{"id":"SharedMod","latestVersion":"2.1.0"}]}""");

        var versions = await harness.Service.GetWindowsModVersionsAsync(Forge, "zh-Hans");

        Assert.Equal("1.1.0", versions["nativespeedmod"]);
        Assert.Equal("2.1.0", versions["SharedMod"]);
        Assert.False(versions.ContainsKey("PhoneOnly"));
        var pagedRequests = harness.Handler.Requests.Where(r => r.Contains("/api/mods?", StringComparison.Ordinal)).ToList();
        Assert.Equal(2, pagedRequests.Count);
        Assert.Contains("page=2&pageSize=60", pagedRequests[1]);
    }

    [Fact]
    public async Task GetWindowsModVersionsAsync_UsesCatalogSnapshotInOneRequestWhenAvailable()
    {
        using var harness = new Harness();
        harness.Handler.Payload = Encoding.UTF8.GetBytes("""
        {
          "apiVersion": 2,
          "generatedAt": "2026-12-01T00:00:00Z",
          "total": 3,
          "tags": [],
          "items": [
            { "id": "NativeSpeedMod", "latestVersion": "1.1.0", "platforms": ["windows"], "locales": {} },
            { "id": "PhoneOnly", "latestVersion": "3.0.0", "platforms": ["android"], "locales": {} },
            { "id": "SharedMod", "latestVersion": "2.1.0", "platforms": [], "locales": {} }
          ]
        }
        """);

        var versions = await harness.Service.GetWindowsModVersionsAsync(Forge, "zh-Hans");

        Assert.Equal("1.1.0", versions["nativespeedmod"]);
        Assert.Equal("2.1.0", versions["SharedMod"]);
        Assert.False(versions.ContainsKey("PhoneOnly"));
        Assert.Equal(Forge + "/api/mod-catalog", Assert.Single(harness.Handler.Requests));
    }

    [Fact]
    public async Task GetCatalogListAsync_CachesSnapshotRevalidatesWithETagAndQueriesLocally()
    {
        using var harness = new Harness();
        var clock = new FakeClock(new DateTimeOffset(2026, 12, 1, 10, 0, 0, TimeSpan.Zero));
        harness.Service.Clock = clock;

        harness.Handler.ResponseFor = request =>
        {
            if (request.RequestUri!.AbsolutePath != "/api/mod-catalog")
                return new HttpResponseMessage(HttpStatusCode.NotFound);

            if (request.Headers.IfNoneMatch.Any(tag => tag.Tag == "\"v1-etag\""))
            {
                var notModified = new HttpResponseMessage(HttpStatusCode.NotModified);
                notModified.Headers.CacheControl = new System.Net.Http.Headers.CacheControlHeaderValue { MaxAge = TimeSpan.FromSeconds(60) };
                return notModified;
            }

            var ok = new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new ByteArrayContent(Encoding.UTF8.GetBytes("""
                {
                  "apiVersion": 2,
                  "generatedAt": "2026-12-01T10:00:00Z",
                  "total": 3,
                  "tags": ["UI", "界面"],
                  "items": [
                    {
                      "id": "Alpha",
                      "name": "手牌查看",
                      "summary": "查看对手手牌",
                      "author": "alice",
                      "tags": ["UI", "界面"],
                      "latestVersion": "1.0.0",
                      "updatedAt": "2026-11-20T00:00:00Z",
                      "downloads": 5,
                      "featured": false,
                      "locales": {
                        "zh-Hans": { "name": "手牌查看", "summary": "查看对手手牌", "description": "详情包含关键字 peek" },
                        "en": { "name": "Hand Viewer", "summary": "View hands", "description": "secret keyword" }
                      }
                    },
                    {
                      "id": "Beta",
                      "name": "精选模组",
                      "summary": "简介",
                      "author": "bob",
                      "tags": ["界面"],
                      "latestVersion": "2.0.0",
                      "updatedAt": "2026-11-10T00:00:00Z",
                      "downloads": 1,
                      "featured": true,
                      "locales": {
                        "zh-Hans": { "name": "精选模组", "summary": "简介", "description": "" },
                        "en": { "name": "Featured Mod", "summary": "Short", "description": "" }
                      }
                    },
                    {
                      "id": "Gamma",
                      "name": "热门模组",
                      "summary": "下载最多",
                      "author": "carol",
                      "tags": ["UI"],
                      "latestVersion": "1.5.0",
                      "updatedAt": "2026-11-25T00:00:00Z",
                      "downloads": 100,
                      "featured": false,
                      "locales": {
                        "zh-Hans": { "name": "热门模组", "summary": "下载最多", "description": "" },
                        "en": { "name": "Hot Mod", "summary": "Most downloaded", "description": "" }
                      }
                    }
                  ]
                }
                """))
            };
            ok.Headers.ETag = new System.Net.Http.Headers.EntityTagHeaderValue("\"v1-etag\"");
            ok.Headers.CacheControl = new System.Net.Http.Headers.CacheControlHeaderValue { MaxAge = TimeSpan.FromSeconds(60) };
            return ok;
        };

        // 首次加载触发一次快照请求
        var first = await harness.Service.GetCatalogListAsync(Forge, "zh-Hans", null, null, "updated", 1, 24);
        Assert.Equal(["Beta", "Gamma", "Alpha"], first.Items.Select(x => x.Id));
        Assert.Equal(["UI", "界面"], first.Tags);

        // 缓存有效期内（60s 内）翻页、搜索（含 description）、按标签、切换排序、切换语言全部 0 网络请求
        clock.Advance(TimeSpan.FromSeconds(30));
        var byDesc = await harness.Service.GetCatalogListAsync(Forge, "zh-Hans", "peek", null, "updated", 1, 24);
        Assert.Equal("Alpha", Assert.Single(byDesc.Items).Id);

        var byLangAndTag = await harness.Service.GetCatalogListAsync(Forge, "en", "keyword", "ui", "name", 1, 24);
        Assert.Equal("Hand Viewer", Assert.Single(byLangAndTag.Items).Name);

        var byDownloadsPaged = await harness.Service.GetCatalogListAsync(Forge, "zh-Hans", null, null, "downloads", 2, 2);
        Assert.Equal(3, byDownloadsPaged.Total);
        Assert.Equal("Beta", Assert.Single(byDownloadsPaged.Items).Id);
        Assert.Single(harness.Handler.Requests);

        // 强制刷新带 If-None-Match 收到 304 后继续复用快照
        var refreshed = await harness.Service.GetCatalogListAsync(
            Forge, "zh-Hans", null, null, "updated", 1, 24, forceRefresh: true);
        Assert.Equal(3, refreshed.Total);
        Assert.Equal(2, harness.Handler.Requests.Count);
        Assert.Equal("\"v1-etag\"", harness.Handler.IfNoneMatches[1]);

        // 超过 TTL 后自动重新校验
        clock.Advance(TimeSpan.FromSeconds(61));
        await harness.Service.GetCatalogListAsync(Forge, "zh-Hans", null, null, "updated", 1, 24);
        Assert.Equal(3, harness.Handler.Requests.Count);
    }

    [Fact]
    public async Task GetCatalogListAsync_FallsBackToPagedEndpointWhenSnapshotIsUnavailable()
    {
        using var harness = new Harness();
        harness.Handler.StatusFor = uri => uri.AbsolutePath == "/api/mod-catalog"
            ? HttpStatusCode.NotFound
            : HttpStatusCode.OK;
        harness.Handler.Payload = Encoding.UTF8.GetBytes("""
        {
          "apiVersion": 1,
          "total": 1,
          "page": 1,
          "pageSize": 24,
          "tags": ["UI"],
          "items": [{ "id": "FallbackMod", "name": "回退模组", "latestVersion": "1.0.0" }]
        }
        """);

        var list = await harness.Service.GetCatalogListAsync(Forge, "zh-Hans", "fallback", "UI", "updated", 1, 24);

        Assert.Equal("FallbackMod", Assert.Single(list.Items).Id);
        Assert.Equal(2, harness.Handler.Requests.Count);
        Assert.Equal(Forge + "/api/mod-catalog", harness.Handler.Requests[0]);
        Assert.StartsWith(Forge + "/api/mods?", harness.Handler.Requests[1]);
    }

    [Theory]
    [InlineData("all", false, "", "1.0.0", true)]
    [InlineData("installed", false, "1.0.0", "1.0.0", true)]
    [InlineData("installed", false, "", "1.0.0", false)]
    [InlineData("installed", true, "1.0.0", "1.0.0", false)]
    [InlineData("updatable", false, "1.2.0", "1.10.0", true)]
    [InlineData("updatable", false, "2.0.0", "1.9.0", false)]
    [InlineData("updatable", false, "1.0.0", "1.0.0", false)]
    [InlineData("updatable", true, "1.0.0", "2.0.0", false)]
    [InlineData("not_installed", false, "", "1.0.0", true)]
    [InlineData("not_installed", false, "1.0.0", "1.0.0", false)]
    [InlineData("not_installed", true, "", "1.0.0", false)]
    [InlineData("builtin", true, "", "1.0.0", true)]
    [InlineData("builtin", false, "1.0.0", "1.0.0", false)]
    public void MatchesStatusFilter_EvaluatesAllModesConsistently(
        string status, bool builtIn, string installedVersion, string latestVersion, bool expected)
        => Assert.Equal(expected, WorkshopService.MatchesStatusFilter(status, builtIn, installedVersion, latestVersion));

    [Fact]
    public async Task GetCatalogListAsync_StatusFilterCollectsInstalledItemsAcrossAllPages()
    {
        using var harness = new Harness();
        var itemsJson = string.Join(",", Enumerable.Range(1, 30).Select(i =>
            $$"""{"id":"Mod{{i:D2}}","name":"Mod {{i:D2}}","summary":"","author":"dev","tags":[],"latestVersion":"2.0.0","updatedAt":"2026-12-{{Math.Min(28, 31 - i):D2}}T00:00:00Z","downloads":{{100 - i}},"featured":false,"locales":{} }"""));
        harness.Handler.Payload = Encoding.UTF8.GetBytes(
            $$"""{"apiVersion":2,"generatedAt":"2026-12-26T00:00:00Z","total":30,"tags":[],"items":[{{itemsJson}}]}""");

        // Mod02 在第 1 页，Mod28 在第 2 页（按 24/页）
        var installed = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["Mod02"] = "2.0.0",
            ["Mod28"] = "1.0.0"
        };

        var onlyInstalled = await harness.Service.GetCatalogListAsync(
            Forge, "zh-Hans", null, null, "downloads", page: 1, pageSize: 24,
            itemFilter: (id, lat) => WorkshopService.MatchesStatusFilter(
                "installed", builtIn: false, installed.GetValueOrDefault(id), lat));

        Assert.Equal(2, onlyInstalled.Total);
        Assert.Equal(1, onlyInstalled.Page);
        Assert.Equal(["Mod02", "Mod28"], onlyInstalled.Items.Select(x => x.Id));

        var onlyUpdatable = await harness.Service.GetCatalogListAsync(
            Forge, "zh-Hans", null, null, "downloads", page: 1, pageSize: 24,
            itemFilter: (id, lat) => WorkshopService.MatchesStatusFilter(
                "updatable", builtIn: false, installed.GetValueOrDefault(id), lat));

        Assert.Equal(1, onlyUpdatable.Total);
        Assert.Equal("Mod28", Assert.Single(onlyUpdatable.Items).Id);
        // 复用快照，仅发 1 次网络请求
        Assert.Single(harness.Handler.Requests);
    }

    [Fact]
    public async Task GetCatalogListAsync_FallbackStatusFilterScansAllPagedModPages()
    {
        using var harness = new Harness();
        harness.Handler.StatusFor = uri => uri.AbsolutePath == "/api/mod-catalog"
            ? HttpStatusCode.NotFound
            : HttpStatusCode.OK;
        harness.Handler.PayloadFor = uri => Encoding.UTF8.GetBytes(
            uri.Query.Contains("page=1&", StringComparison.Ordinal)
                ? """{"apiVersion":1,"total":3,"page":1,"pageSize":2,"tags":["UI"],"items":[{"id":"ModA","name":"A","latestVersion":"1.0.0"},{"id":"ModB","name":"B","latestVersion":"1.0.0"}]}"""
                : """{"apiVersion":1,"total":3,"page":2,"pageSize":2,"tags":["UI"],"items":[{"id":"ModC","name":"C","latestVersion":"2.0.0"}]}""");

        var installed = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["ModA"] = "1.0.0",
            ["ModC"] = "1.0.0"
        };

        var result = await harness.Service.GetCatalogListAsync(
            Forge, "zh-Hans", null, null, "updated", page: 1, pageSize: 24,
            itemFilter: (id, lat) => WorkshopService.MatchesStatusFilter(
                "installed", builtIn: false, installed.GetValueOrDefault(id), lat));

        Assert.Equal(2, result.Total);
        Assert.Equal(1, result.Page);
        Assert.Equal(["ModA", "ModC"], result.Items.Select(x => x.Id));
    }

    [Fact]
    public async Task GetDetailAsync_ParsesVersionsAndKeepsRelativeUrls()
    {
        using var harness = new Harness();
        harness.Handler.Payload = Encoding.UTF8.GetBytes("""
        {
          "id": "HandViewerMod",
          "name": "手牌查看器",
          "summary": "看对手手牌",
          "description": "详细说明",
          "author": "某人",
          "tags": ["界面"],
          "repositoryUrl": "https://github.com/a/hand-viewer",
          "license": "AGPL-3.0",
          "licenseText": "GNU AFFERO GENERAL PUBLIC LICENSE",
          "readme": "# 手牌查看器",
          "coverUrl": "/api/mods/HandViewerMod/cover?v=abc12345",
          "featured": false,
          "latestVersion": "2.0.0",
          "downloads": 3,
          "versions": [{
            "version": "2.0.0",
            "downloadUrl": "/api/mods/HandViewerMod/download?v=2.0.0",
            "sourceUrl": "https://github.com/a/b/releases/download/v2.0.0/HandViewerMod.zip",
            "hosted": false,
            "sha256": "abc123",
            "sizeBytes": 4096,
            "sdkVersion": "2.5.1",
            "permissions": 3,
            "dependencies": [{ "id": "LanguageUnlockMod", "minVersion": "1.0.0" }],
            "changelog": "修好了",
            "publishedAt": "2026-10-02T00:00:00Z"
          }]
        }
        """);

        var detail = await harness.Service.GetDetailAsync(Forge, "HandViewerMod", "ja");

        Assert.Equal(Forge + "/api/mods/HandViewerMod?lang=ja", Assert.Single(harness.Handler.Requests));
        Assert.Equal("2.0.0", detail.LatestVersion);
        var version = Assert.Single(detail.Versions);
        Assert.Equal(3, version.Permissions);
        Assert.Equal("/api/mods/HandViewerMod/download?v=2.0.0", version.DownloadUrl);
        Assert.Equal("LanguageUnlockMod", Assert.Single(version.Dependencies).Id);
        // 详情页要用的元信息也要完整取回来。
        Assert.Equal("https://github.com/a/hand-viewer", detail.RepositoryUrl);
        Assert.Equal("AGPL-3.0", detail.License);
        Assert.Equal("GNU AFFERO GENERAL PUBLIC LICENSE", detail.LicenseText);
        Assert.Equal("# 手牌查看器", detail.Readme);
        Assert.Equal("https://github.com/a/b/releases/download/v2.0.0/HandViewerMod.zip", version.SourceUrl);
        Assert.False(version.Hosted);
    }

    [Fact]
    public async Task GetDetailAsync_ReportsMissingModAsReadableError()
    {
        using var harness = new Harness();
        harness.Handler.Status = HttpStatusCode.NotFound;

        var error = await Assert.ThrowsAsync<WorkshopException>(
            () => harness.Service.GetDetailAsync(Forge, "Nope", "zh-Hans"));

        Assert.Contains("没有这个模组", error.Message);
    }

    // ============================== 封面缓存 ==============================

    [Fact]
    public async Task CacheCoverAsync_StoresCoverUnderVersionedNameAndReusesIt()
    {
        using var harness = new Harness();
        harness.Handler.Payload = Harness.WebpBytes;

        var first = await harness.Service.CacheCoverAsync(
            Forge, "HandViewerMod", "/api/mods/HandViewerMod/cover?v=abc12345");

        Assert.Equal(WorkshopService.CoverOrigin + "HandViewerMod-abc12345.webp", first);
        var file = Path.Combine(harness.CoverDirectory, "HandViewerMod-abc12345.webp");
        Assert.Equal(Harness.WebpBytes, File.ReadAllBytes(file));
        Assert.Equal(Forge + "/api/mods/HandViewerMod/cover?v=abc12345",
            Assert.Single(harness.Handler.Requests));

        // 第二次：本地已有就直接用，不再发请求（列表每刷新一次都不应该重下封面）
        var second = await harness.Service.CacheCoverAsync(
            Forge, "HandViewerMod", "/api/mods/HandViewerMod/cover?v=abc12345");
        Assert.Equal(first, second);
        Assert.Single(harness.Handler.Requests);
    }

    [Fact]
    public async Task CacheCoverAsync_WithoutCoverReturnsNullAndSkipsRequest()
    {
        using var harness = new Harness();

        Assert.Null(await harness.Service.CacheCoverAsync(Forge, "HandViewerMod", null));
        Assert.Null(await harness.Service.CacheCoverAsync(Forge, "HandViewerMod", "  "));
        Assert.Empty(harness.Handler.Requests);
    }

    [Fact]
    public async Task CacheCoverAsync_KeepsAbsoluteCoverUrlAsIs()
    {
        using var harness = new Harness();
        harness.Handler.Payload = Harness.WebpBytes;

        var url = await harness.Service.CacheCoverAsync(
            Forge, "Mod", "https://cdn.example.com/cover.webp?v=xyz");

        Assert.StartsWith(WorkshopService.CoverOrigin, url);
        Assert.Equal("https://cdn.example.com/cover.webp?v=xyz", Assert.Single(harness.Handler.Requests));
    }

    [Fact]
    public async Task CacheCoverAsync_HidesFailuresBehindPlaceholder()
    {
        using var harness = new Harness();

        harness.Handler.Status = HttpStatusCode.NotFound;
        Assert.Null(await harness.Service.CacheCoverAsync(Forge, "Mod", "/api/mods/Mod/cover?v=a"));

        harness.Handler.Status = HttpStatusCode.OK;
        harness.Handler.Payload = [];
        Assert.Null(await harness.Service.CacheCoverAsync(Forge, "Mod", "/api/mods/Mod/cover?v=b"));

        // 反向代理的错误页（HTML）也是 200：不是 WebP 就不缓存。
        harness.Handler.Payload = "<html>Bad gateway</html>"u8.ToArray();
        Assert.Null(await harness.Service.CacheCoverAsync(Forge, "Mod", "/api/mods/Mod/cover?v=d"));

        Assert.Empty(Directory.GetFiles(harness.CoverDirectory));
    }

    [Fact]
    public async Task CacheCoverAsync_RejectsOversizedContent()
    {
        using var harness = new Harness();
        harness.Handler.Payload = Harness.WebpBytes;
        harness.Handler.ContentLength = WorkshopService.MaxCoverBytes + 1L;

        Assert.Null(await harness.Service.CacheCoverAsync(Forge, "Mod", "/api/mods/Mod/cover?v=c"));
        Assert.Empty(Directory.GetFiles(harness.CoverDirectory));
    }

    [Fact]
    public async Task CacheCoverAsync_SanitizesModIdIntoFileName()
    {
        using var harness = new Harness();
        harness.Handler.Payload = Harness.WebpBytes;

        var url = await harness.Service.CacheCoverAsync(Forge, "../evil/id", "/api/mods/x/cover?v=ok");

        Assert.NotNull(url);
        var fileName = url![WorkshopService.CoverOrigin.Length..];
        Assert.DoesNotContain('/', fileName);
        Assert.DoesNotContain('\\', fileName);
        Assert.EndsWith("-ok.webp", fileName);
        Assert.Single(Directory.GetFiles(harness.CoverDirectory));
    }

    // ============================== 包下载 ==============================

    [Fact]
    public async Task DownloadPackageAsync_WritesPackageAndReportsHashAndProgress()
    {
        using var harness = new Harness();
        var payload = new byte[300 * 1024];
        Random.Shared.NextBytes(payload);
        harness.Handler.Payload = payload;
        var target = harness.Sandbox.Combine("package.zip");

        var reports = new List<WorkshopDownloadProgress>();
        var (sha, size) = await harness.Service.DownloadPackageAsync(
            "https://github.com/a/b/releases/download/v1/mod.zip", target,
            new InlineProgress<WorkshopDownloadProgress>(reports.Add), CancellationToken.None);

        Assert.Equal(payload.Length, size);
        Assert.Equal(Convert.ToHexString(SHA256.HashData(payload)).ToLowerInvariant(), sha);
        Assert.Equal(payload, await File.ReadAllBytesAsync(target));
        Assert.NotEmpty(reports);
        Assert.Equal(payload.Length, reports[^1].ReceivedBytes);
        Assert.Equal(100, reports[^1].Percent);
    }

    [Theory]
    [InlineData("https://gh-proxy.com/https://github.com/a/b/releases/download/v1/mod.zip", "direct", null, "https://github.com/a/b/releases/download/v1/mod.zip")]
    [InlineData("https://gh-proxy.com/https://github.com/a/b/releases/download/v1/mod.zip", "ghfast", null, "https://ghfast.top/https://github.com/a/b/releases/download/v1/mod.zip")]
    [InlineData("https://ghfast.top/https://github.com/a/b/releases/download/v1/mod.zip", "custom", "https://my.mirror.test/proxy", "https://my.mirror.test/proxy/https://github.com/a/b/releases/download/v1/mod.zip")]
    [InlineData("https://cdn.example.com/proxy/https://raw.githubusercontent.com/a/b/main/x.zip", "gh-proxy", null, "https://gh-proxy.com/https://raw.githubusercontent.com/a/b/main/x.zip")]
    [InlineData("https://gh-proxy.com/https:/github.com/a/b/releases/download/v1/mod.zip", "ghfast", null, "https://ghfast.top/https://github.com/a/b/releases/download/v1/mod.zip")]
    [InlineData("https://gh-proxy.com/github.com/a/b/releases/download/v1/mod.zip", "direct", null, "https://github.com/a/b/releases/download/v1/mod.zip")]
    [InlineData("https://a.test/https://b.test/https://github.com/a/b/mod.zip", "custom", "my.mirror.test", "https://my.mirror.test/https://github.com/a/b/mod.zip")]
    [InlineData("https://forge.hiynet.com/api/mods/a/download?next=https://github.com/a/b/mod.zip", "ghfast", null, "https://forge.hiynet.com/api/mods/a/download?next=https://github.com/a/b/mod.zip")]
    public void GitHubMirrorHelper_UnwrapsExistingMirrorBeforeApplyingConfiguredMirror(
        string inputUrl, string mirrorType, string? customUrl, string expected)
    {
        Assert.Equal(expected, GitHubMirrorHelper.ApplyMirror(inputUrl, mirrorType, customUrl));
    }

    [Fact]
    public async Task DownloadPackageAsync_RewritesRedirectedMirrorUrlToConfiguredMirror()
    {
        using var harness = new Harness();
        var payload = "zip-payload-from-user-mirror"u8.ToArray();
        harness.Handler.ResponseFor = req =>
        {
            var uri = req.RequestUri!.AbsoluteUri;
            if (uri == Forge + "/api/mods/TestMod/download?v=1.0.0")
            {
                var redirect = new HttpResponseMessage(HttpStatusCode.Found);
                redirect.Headers.Location = new Uri("https://gh-proxy.com/https://github.com/author/TestMod/releases/download/v1.0.0/TestMod.zip");
                return redirect;
            }

            if (uri == "https://my-mirror.example/https://github.com/author/TestMod/releases/download/v1.0.0/TestMod.zip")
            {
                return new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new ByteArrayContent(payload)
                };
            }

            return new HttpResponseMessage(HttpStatusCode.NotFound);
        };

        var target = harness.Sandbox.Combine("package.zip");
        var (sha, size) = await harness.Service.DownloadPackageAsync(
            Forge + "/api/mods/TestMod/download?v=1.0.0",
            target,
            null,
            CancellationToken.None,
            WorkshopService.MaxPackageBytes,
            maxThreads: 4,
            expectedSha256: null,
            resumeCacheDirectory: null,
            mirrorType: GitHubMirrorHelper.TypeCustom,
            customMirrorUrl: "https://my-mirror.example/");

        Assert.Equal(payload.Length, size);
        Assert.Equal(Convert.ToHexString(SHA256.HashData(payload)).ToLowerInvariant(), sha);
        Assert.Equal(
            [
                Forge + "/api/mods/TestMod/download?v=1.0.0",
                "https://my-mirror.example/https://github.com/author/TestMod/releases/download/v1.0.0/TestMod.zip"
            ],
            harness.Handler.Requests);
    }

    [Fact]
    public async Task DownloadPackageAsync_DirectMirrorStripsExistingAccelerationPrefix()
    {
        using var harness = new Harness();
        var payload = "zip-payload-direct"u8.ToArray();
        harness.Handler.Payload = payload;
        var target = harness.Sandbox.Combine("direct.zip");

        var (_, size) = await harness.Service.DownloadPackageAsync(
            "https://ghfast.top/https://github.com/author/TestMod/releases/download/v1.0.0/TestMod.zip",
            target,
            null,
            CancellationToken.None,
            WorkshopService.MaxPackageBytes,
            maxThreads: 4,
            expectedSha256: null,
            resumeCacheDirectory: null,
            mirrorType: GitHubMirrorHelper.TypeDirect,
            customMirrorUrl: null);

        Assert.Equal(payload.Length, size);
        Assert.Equal(
            "https://github.com/author/TestMod/releases/download/v1.0.0/TestMod.zip",
            Assert.Single(harness.Handler.Requests));
    }

    [Fact]
    public async Task DownloadPackageAsync_ReportsMissingVersionAsReadableError()
    {
        using var harness = new Harness();
        harness.Handler.Status = HttpStatusCode.NotFound;
        var target = harness.Sandbox.Combine("package.zip");

        var error = await Assert.ThrowsAsync<WorkshopException>(() => harness.Service.DownloadPackageAsync(
            "https://example.test/mod.zip", target, null, CancellationToken.None));

        Assert.Contains("404", error.Message);
    }

    [Fact]
    public async Task DownloadPackageAsync_RejectsTooLargeContentLengthBeforeReading()
    {
        using var harness = new Harness();
        harness.Handler.Payload = [1, 2, 3];
        harness.Handler.ContentLength = WorkshopService.MaxPackageBytes + 1L;
        var target = harness.Sandbox.Combine("package.zip");

        var error = await Assert.ThrowsAsync<WorkshopException>(() => harness.Service.DownloadPackageAsync(
            "https://example.test/mod.zip", target, null, CancellationToken.None));

        Assert.Contains("上限", error.Message);
        Assert.False(File.Exists(target));
    }

    [Fact]
    public async Task DownloadPackageAsync_StopsWhenCancelled()
    {
        using var harness = new Harness();
        harness.Handler.Payload = [1, 2, 3];
        var target = harness.Sandbox.Combine("package.zip");
        using var cts = new CancellationTokenSource();
        cts.Cancel();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => harness.Service.DownloadPackageAsync(
            "https://example.test/mod.zip", target, null, cts.Token));
        Assert.False(File.Exists(target));
    }

    [Fact]
    public async Task DownloadPackageAsync_FallsBackToSingleStreamWhenSubsequentRangeResets()
    {
        using var harness = new Harness();
        var payload = new byte[1024 * 1024];
        Random.Shared.NextBytes(payload);
        var rangeCalls = 0;

        harness.Handler.ResponseFor = req =>
        {
            if (req.Headers.Range is not null)
            {
                var call = Interlocked.Increment(ref rangeCalls);
                if (call == 1)
                {
                    var slice = payload.AsSpan(0, 512 * 1024).ToArray();
                    var partial = new HttpResponseMessage(HttpStatusCode.PartialContent)
                    {
                        Content = new ByteArrayContent(slice)
                    };
                    partial.Content.Headers.ContentRange = new System.Net.Http.Headers.ContentRangeHeaderValue(0, slice.Length - 1, payload.Length);
                    return partial;
                }

                return new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new ByteArrayContent(payload)
                };
            }

            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new ByteArrayContent(payload)
            };
        };

        var target = harness.Sandbox.Combine("fallback.zip");
        var (sha, size) = await harness.Service.DownloadPackageAsync(
            "https://example.test/reset.zip", target, null, CancellationToken.None,
            WorkshopService.MaxPackageBytes, maxThreads: 4);

        Assert.Equal(payload.Length, size);
        Assert.Equal(Convert.ToHexString(SHA256.HashData(payload)).ToLowerInvariant(), sha);
        Assert.Equal(payload, await File.ReadAllBytesAsync(target));
    }

    [Fact]
    public async Task DownloadPackageAsync_SkipsWeakETagInIfRange()
    {
        using var harness = new Harness();
        var payload = new byte[1024 * 1024];
        Random.Shared.NextBytes(payload);
        var sawIfRange = false;

        harness.Handler.ResponseFor = req =>
        {
            if (req.Headers.Contains("If-Range"))
                sawIfRange = true;

            var range = req.Headers.Range?.Ranges.FirstOrDefault();
            var from = (int)(range?.From ?? 0);
            var to = (int)Math.Min(range?.To ?? payload.Length - 1, payload.Length - 1);
            var slice = payload.AsSpan(from, to - from + 1).ToArray();

            var resp = new HttpResponseMessage(HttpStatusCode.PartialContent)
            {
                Content = new ByteArrayContent(slice)
            };
            resp.Headers.ETag = new System.Net.Http.Headers.EntityTagHeaderValue("\"weak-1\"", isWeak: true);
            resp.Content.Headers.ContentRange = new System.Net.Http.Headers.ContentRangeHeaderValue(from, to, payload.Length);
            return resp;
        };

        var target = harness.Sandbox.Combine("weak-etag.zip");
        var (sha, size) = await harness.Service.DownloadPackageAsync(
            "https://example.test/weak.zip", target, null, CancellationToken.None,
            WorkshopService.MaxPackageBytes, maxThreads: 4);

        Assert.False(sawIfRange);
        Assert.Equal(payload.Length, size);
        Assert.Equal(Convert.ToHexString(SHA256.HashData(payload)).ToLowerInvariant(), sha);
        Assert.Equal(payload, await File.ReadAllBytesAsync(target));
    }

    // ============================== 贴纸回应 ==============================

    [Fact]
    public async Task GetModStickersAsync_SendsModIdsAndVoterAndParsesCounts()
    {
        using var harness = new Harness();
        harness.Handler.Payload = Encoding.UTF8.GetBytes("""
        {
          "generatedAt": "2026-11-06T00:00:00Z",
          "items": [
            {
              "modId": "HandViewerMod",
              "reactionTotal": 3,
              "stickers": [
                { "stickerId": "UT_Item_Emoji_101_01", "imageUrl": "/stickers/101/UT_Item_Emoji_101_01.webp", "count": 2, "reactedByMe": true },
                { "stickerId": "VEmoji_102_01", "imageUrl": "/stickers/102/VEmoji_102_01.webp", "count": 1, "reactedByMe": false }
              ]
            }
          ]
        }
        """);

        var payload = await harness.Service.GetModStickersAsync(
            Forge + "/", ["HandViewerMod", "OtherMod"], "voter-123");

        var uri = Assert.Single(harness.Handler.Requests);
        Assert.StartsWith(Forge + "/api/mod-stickers?modIds=", uri);
        Assert.Contains("modIds=" + Uri.EscapeDataString("HandViewerMod,OtherMod"), uri);
        Assert.Equal(["voter-123"], harness.Handler.Voters);

        var item = Assert.Single(payload.Items);
        Assert.Equal("HandViewerMod", item.ModId);
        Assert.Equal(3, item.ReactionTotal);
        Assert.Equal(2, item.Stickers.Count);
        Assert.True(item.Stickers[0].ReactedByMe);
        Assert.Equal(2, item.Stickers[0].Count);
        Assert.Equal("/stickers/101/UT_Item_Emoji_101_01.webp", item.Stickers[0].ImageUrl);
    }

    [Fact]
    public async Task GetModStickersAsync_EmptyIdsSkipsRequest()
    {
        using var harness = new Harness();

        var payload = await harness.Service.GetModStickersAsync(Forge, [], "voter-123");
        var payload2 = await harness.Service.GetModStickersAsync(Forge, ["", "  "], "");

        Assert.Empty(payload.Items);
        Assert.Empty(payload2.Items);
        Assert.Empty(harness.Handler.Requests);
    }

    [Fact]
    public async Task ToggleModStickerAsync_PostsStickerIdAndParsesState()
    {
        using var harness = new Harness();
        harness.Handler.Payload = Encoding.UTF8.GetBytes("""
        {
          "modId": "HandViewerMod",
          "reactionTotal": 4,
          "stickers": [
            { "stickerId": "UT_Item_Emoji_101_01", "imageUrl": "/stickers/101/UT_Item_Emoji_101_01.webp", "count": 3, "reactedByMe": true }
          ]
        }
        """);

        var state = await harness.Service.ToggleModStickerAsync(
            Forge, "HandViewerMod", "UT_Item_Emoji_101_01", "voter-123");

        Assert.Equal(Forge + "/api/mod-stickers/HandViewerMod/reactions", Assert.Single(harness.Handler.Requests));
        Assert.Equal(["POST"], harness.Handler.Methods);
        Assert.Equal(["voter-123"], harness.Handler.Voters);
        Assert.NotEmpty(harness.Handler.Bodies);
        Assert.Contains("UT_Item_Emoji_101_01", harness.Handler.Bodies[0]);

        Assert.Equal("HandViewerMod", state.ModId);
        Assert.Equal(4, state.ReactionTotal);
        Assert.True(Assert.Single(state.Stickers).ReactedByMe);
    }

    [Fact]
    public async Task ToggleModStickerAsync_RejectsEmptyInputWithoutRequest()
    {
        using var harness = new Harness();

        await Assert.ThrowsAsync<WorkshopException>(() =>
            harness.Service.ToggleModStickerAsync(Forge, "", "UT_Item_Emoji_101_01", "voter-123"));
        await Assert.ThrowsAsync<WorkshopException>(() =>
            harness.Service.ToggleModStickerAsync(Forge, "HandViewerMod", "", "voter-123"));

        Assert.Empty(harness.Handler.Requests);
    }

    [Fact]
    public async Task GetStickerCatalogAsync_DownloadsImagesAndRewritesToLocalCache()
    {
        using var harness = new Harness();
        harness.Handler.Payload = Encoding.UTF8.GetBytes("""
        {
          "generatedAt": "2026-11-06T00:00:00Z",
          "groups": [
            { "groupId": "101", "groupName": "帕露南", "count": 2 }
          ],
          "items": [
            { "stickerId": "UT_Item_Emoji_101_01", "imageUrl": "/stickers/101/UT_Item_Emoji_101_01.webp", "groupId": "101", "groupName": "帕露南", "kind": "static", "sortIndex": 0 },
            { "stickerId": "UT_Item_Emoji_101_02", "imageUrl": "/stickers/101/UT_Item_Emoji_101_02.webp", "groupId": "101", "groupName": "帕露南", "kind": "static", "sortIndex": 1 }
          ],
          "total": 2
        }
        """);
        harness.Handler.ImagePayload = Harness.WebpBytes;

        var catalog = await harness.Service.GetStickerCatalogAsync(Forge);

        Assert.Equal(2, catalog.Total);
        Assert.Single(catalog.Groups);
        Assert.Equal(2, catalog.Items.Count);
        // 图片地址已改写为本地虚拟域名，文件落在 covers/stickers/ 下。
        Assert.Equal(
            WorkshopService.CoverOrigin + "stickers/101/UT_Item_Emoji_101_01.webp",
            catalog.Items[0].ImageUrl);
        Assert.Equal(
            WorkshopService.CoverOrigin + "stickers/101/UT_Item_Emoji_101_02.webp",
            catalog.Items[1].ImageUrl);
        Assert.True(File.Exists(Path.Combine(
            harness.CoverDirectory, "stickers", "101", "UT_Item_Emoji_101_01.webp")));
        Assert.Equal(
            Harness.WebpBytes,
            File.ReadAllBytes(Path.Combine(
                harness.CoverDirectory, "stickers", "101", "UT_Item_Emoji_101_01.webp")));
        // 第一个请求是目录 JSON，后面是两张图。
        Assert.Equal(3, harness.Handler.Requests.Count);
        Assert.Equal(Forge + "/api/stickers", harness.Handler.Requests[0]);
        Assert.Contains(Forge + "/stickers/101/UT_Item_Emoji_101_01.webp", harness.Handler.Requests);
        Assert.Contains(Forge + "/stickers/101/UT_Item_Emoji_101_02.webp", harness.Handler.Requests);

        // 第二次：目录 JSON 仍会拉，但图片已缓存，不再下载。
        harness.Handler.Requests.Clear();
        var second = await harness.Service.GetStickerCatalogAsync(Forge);
        Assert.Equal(catalog.Items[0].ImageUrl, second.Items[0].ImageUrl);
        Assert.Single(harness.Handler.Requests);
        Assert.Equal(Forge + "/api/stickers", harness.Handler.Requests[0]);
    }

    [Fact]
    public async Task GetStickerCatalogAsync_FallsBackToCachedCatalogWhenOffline()
    {
        using var harness = new Harness();
        harness.Handler.Payload = Encoding.UTF8.GetBytes("""
        {
          "generatedAt": "2026-11-06T00:00:00Z",
          "groups": [
            { "groupId": "101", "groupName": "帕露南", "count": 1 }
          ],
          "items": [
            { "stickerId": "UT_Item_Emoji_101_01", "imageUrl": "/stickers/101/UT_Item_Emoji_101_01.webp", "groupId": "101", "groupName": "帕露南", "kind": "static", "sortIndex": 0 }
          ],
          "total": 1
        }
        """);
        harness.Handler.ImagePayload = Harness.WebpBytes;

        var first = await harness.Service.GetStickerCatalogAsync(Forge);
        Assert.StartsWith(WorkshopService.CoverOrigin, first.Items[0].ImageUrl);

        // 断网后仍能返回上次的目录（图片走缓存）。
        harness.Handler.Status = HttpStatusCode.NotFound;
        var fallback = await harness.Service.GetStickerCatalogAsync(Forge);
        Assert.Equal(1, fallback.Total);
        Assert.Equal(first.Items[0].ImageUrl, fallback.Items[0].ImageUrl);
    }

    [Fact]
    public async Task RewriteStickerCountsAsync_RewritesImageUrlsToLocalCache()
    {
        using var harness = new Harness();
        harness.Handler.Payload = Encoding.UTF8.GetBytes("""
        {
          "generatedAt": "2026-11-06T00:00:00Z",
          "items": [
            {
              "modId": "HandViewerMod",
              "reactionTotal": 3,
              "stickers": [
                { "stickerId": "UT_Item_Emoji_101_01", "imageUrl": "/stickers/101/UT_Item_Emoji_101_01.webp", "count": 2, "reactedByMe": true }
              ]
            }
          ]
        }
        """);
        harness.Handler.ImagePayload = Harness.WebpBytes;

        var payload = await harness.Service.GetModStickersAsync(Forge, ["HandViewerMod"], "voter-123");
        var item = Assert.Single(payload.Items);
        Assert.Equal("/stickers/101/UT_Item_Emoji_101_01.webp", item.Stickers[0].ImageUrl);

        await harness.Service.RewriteStickerCountsAsync(Forge, item.Stickers);
        Assert.Equal(
            WorkshopService.CoverOrigin + "stickers/101/UT_Item_Emoji_101_01.webp",
            item.Stickers[0].ImageUrl);
        Assert.True(File.Exists(Path.Combine(
            harness.CoverDirectory, "stickers", "101", "UT_Item_Emoji_101_01.webp")));
    }

    [Fact]
    public async Task GetStickerCatalogAsync_ReportsDownloadProgress()
    {
        using var harness = new Harness();
        harness.Handler.Payload = Encoding.UTF8.GetBytes("""
        {
          "generatedAt": "2026-11-06T00:00:00Z",
          "groups": [
            { "groupId": "101", "groupName": "帕露南", "count": 2 }
          ],
          "items": [
            { "stickerId": "UT_Item_Emoji_101_01", "imageUrl": "/stickers/101/UT_Item_Emoji_101_01.webp", "groupId": "101", "groupName": "帕露南", "kind": "static", "sortIndex": 0 },
            { "stickerId": "UT_Item_Emoji_101_02", "imageUrl": "/stickers/101/UT_Item_Emoji_101_02.webp", "groupId": "101", "groupName": "帕露南", "kind": "static", "sortIndex": 1 }
          ],
          "total": 2
        }
        """);
        harness.Handler.ImagePayload = Harness.WebpBytes;

        var reports = new List<WorkshopStickerDownloadProgress>();
        var progress = new InlineProgress<WorkshopStickerDownloadProgress>(reports.Add);
        await harness.Service.GetStickerCatalogAsync(Forge, progress);

        // 从 0/2 到 2/2 单调递增，终点为 100%。
        Assert.NotEmpty(reports);
        Assert.Equal(0, reports[0].Downloaded);
        Assert.Equal(2, reports[0].Total);
        Assert.Equal(0, reports[0].Percent);
        var last = reports[^1];
        Assert.Equal(2, last.Downloaded);
        Assert.Equal(2, last.Total);
        Assert.Equal(100, last.Percent);
        for (var i = 1; i < reports.Count; i++)
            Assert.True(reports[i].Downloaded >= reports[i - 1].Downloaded);
    }

    [Fact]
    public async Task CacheStickerImageAsync_RejectsNonWebpAndUnsafePaths()
    {
        using var harness = new Harness();
        harness.Handler.Payload = "<html>Bad gateway</html>"u8.ToArray();
        harness.Handler.ImagePayload = "<html>Bad gateway</html>"u8.ToArray();

        Assert.Null(await harness.Service.CacheStickerImageAsync(Forge, "/stickers/101/UT_Item_Emoji_101_01.webp"));
        Assert.Null(await harness.Service.CacheStickerImageAsync(Forge, "/stickers/../secret.webp"));
        Assert.Null(await harness.Service.CacheStickerImageAsync(Forge, "/other/101/x.webp"));
        Assert.Null(await harness.Service.CacheStickerImageAsync(Forge, ""));
        Assert.Null(await harness.Service.CacheStickerImageAsync(Forge, null));
    }

    // ============================== 作者主页、站内留言与资源贴纸 ==============================

    [Fact]
    public async Task GetAuthorProfileAsync_ParsesAuthorProfileModsAndResources()
    {
        using var harness = new Harness();
        harness.Handler.Payload = Encoding.UTF8.GetBytes("""
            {
              "publicUid": 1000000009,
              "displayName": "Shimi",
              "handle": "shimi",
              "bio": "**Modder** & artist",
              "avatarUrl": "/api/authors/1000000009/avatar?v=abc",
              "joinedAt": "2026-01-01T00:00:00Z",
              "stats": { "modCount": 1, "resourceCount": 1, "totalDownloads": 420 },
              "mods": [
                {
                  "id": "ModA",
                  "name": "Mod A",
                  "author": "Shimi",
                  "latestVersion": "1.2.0",
                  "downloads": 300,
                  "owner": { "publicUid": 1000000009, "displayName": "Shimi", "handle": "shimi" }
                }
              ],
              "resources": [
                {
                  "id": "res-pack",
                  "type": "content_pack",
                  "typeName": "内容包",
                  "name": "Res Pack",
                  "author": "Shimi",
                  "latestVersion": "2.0.0",
                  "downloads": 120
                }
              ]
            }
            """);

        var profile = await harness.Service.GetAuthorProfileAsync(Forge, "shimi", "zh-Hans");

        Assert.Equal(1000000009, profile.PublicUid);
        Assert.Equal("Shimi", profile.DisplayName);
        Assert.Equal("shimi", profile.Handle);
        Assert.Equal("**Modder** & artist", profile.Bio);
        Assert.Equal(420, profile.Stats.TotalDownloads);
        Assert.Single(profile.Mods);
        Assert.Equal("ModA", profile.Mods[0].Id);
        Assert.Single(profile.Resources);
        Assert.Equal("res-pack", profile.Resources[0].Id);
        Assert.Contains("/api/authors/shimi?lang=zh-Hans", harness.Handler.Requests[0]);
    }

    [Fact]
    public async Task GetAuthorProfileAsync_ThrowsFriendlyErrorOn404()
    {
        using var harness = new Harness();
        harness.Handler.Status = HttpStatusCode.NotFound;

        var ex = await Assert.ThrowsAsync<WorkshopException>(
            () => harness.Service.GetAuthorProfileAsync(Forge, "nobody", "zh-Hans"));
        Assert.Contains("找不到该作者主页", ex.Message);
    }

    [Fact]
    public async Task PostCommentAsync_SendsModAndResourceCommentsAndParsesRateLimitProblem()
    {
        using var harness = new Harness();
        harness.Handler.Payload = Encoding.UTF8.GetBytes("""{"success":true,"createdAt":"2026-12-06T12:00:00Z"}""");

        var modResult = await harness.Service.PostCommentAsync(
            Forge, "mod", "CombatOddsMod", "玩家甲", "很好用！", "voter-42");
        var resResult = await harness.Service.PostCommentAsync(
            Forge, "resource", "skin-pack-1", "", "卡面很棒", "voter-42");

        Assert.True(modResult.Success);
        Assert.True(resResult.Success);
        Assert.Equal("POST", harness.Handler.Methods[0]);
        Assert.EndsWith("/api/mods/CombatOddsMod/comments", harness.Handler.Requests[0]);
        Assert.Equal("voter-42", harness.Handler.Voters[0]);
        using (var doc = System.Text.Json.JsonDocument.Parse(harness.Handler.Bodies[0]))
        {
            Assert.Equal("玩家甲", doc.RootElement.GetProperty("authorName").GetString());
            Assert.Equal("很好用！", doc.RootElement.GetProperty("content").GetString());
        }
        Assert.EndsWith("/api/resources/skin-pack-1/comments", harness.Handler.Requests[1]);

        harness.Handler.ResponseFor = _ => new HttpResponseMessage(HttpStatusCode.TooManyRequests)
        {
            Content = new StringContent("""{"detail":"一小时内最多留言 5 条"}""", Encoding.UTF8, "application/problem+json")
        };

        var rateEx = await Assert.ThrowsAsync<WorkshopException>(
            () => harness.Service.PostCommentAsync(Forge, "mod", "CombatOddsMod", "", "再来一条", "voter-42"));
        Assert.Equal("一小时内最多留言 5 条", rateEx.Message);
    }

    [Fact]
    public async Task ResourceStickers_FetchesAndTogglesWithVoterHeader()
    {
        using var harness = new Harness();
        harness.Handler.PayloadFor = uri =>
        {
            if (uri.AbsolutePath.EndsWith("/reactions", StringComparison.Ordinal))
                return Encoding.UTF8.GetBytes("""{"resourceId":"res-1","reactionTotal":3,"stickers":[{"stickerId":"s1","imageUrl":"/stickers/101/a.webp","count":3,"reactedByMe":true}]}""");
            return Encoding.UTF8.GetBytes("""{"generatedAt":"2026-12-06T00:00:00Z","items":[{"resourceId":"res-1","reactionTotal":2,"stickers":[{"stickerId":"s1","imageUrl":"/stickers/101/a.webp","count":2,"reactedByMe":false}]}]}""");
        };

        var bulk = await harness.Service.GetResourceStickersAsync(Forge, ["res-1"], "voter-9");
        var toggled = await harness.Service.ToggleResourceStickerAsync(Forge, "res-1", "s1", "voter-9");

        Assert.Single(bulk.Items);
        Assert.Equal("res-1", bulk.Items[0].ResourceId);
        Assert.Equal(2, bulk.Items[0].ReactionTotal);
        Assert.True(toggled.Stickers[0].ReactedByMe);
        Assert.Equal(3, toggled.ReactionTotal);
        Assert.Contains("/api/resource-stickers?resourceIds=res-1", harness.Handler.Requests[0]);
        Assert.Contains("/api/resource-stickers/res-1/reactions", harness.Handler.Requests[1]);
        Assert.Equal("voter-9", harness.Handler.Voters[0]);
        Assert.Equal("voter-9", harness.Handler.Voters[1]);
    }

    [Fact]
    public async Task CacheAvatarAsync_CachesPngAndDeduplicatesOnSecondRead()
    {
        using var harness = new Harness();
        byte[] pngBytes = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D];
        harness.Handler.Payload = pngBytes;

        var first = await harness.Service.CacheAvatarAsync(Forge, "/api/authors/1000000009/avatar?v=1");
        var second = await harness.Service.CacheAvatarAsync(Forge, "/api/authors/1000000009/avatar?v=1");

        Assert.NotNull(first);
        Assert.StartsWith(WorkshopService.CoverOrigin + "avatars/", first);
        Assert.EndsWith(".png", first);
        Assert.Equal(first, second);
        Assert.Single(harness.Handler.Requests);
    }

    [Fact]
    public async Task TryGetCachedMediaUrls_ReturnNullWithoutNetworkAndHitAfterCaching()
    {
        using var harness = new Harness();
        const string coverUrl = "/api/mods/ModX/cover?v=deadbeef";
        const string resCoverUrl = "/api/resources/res-x/cover?v=11223344";
        const string previewUrl = "/api/resources/res-x/previews/abcdef123456";
        const string avatarUrl = "/api/authors/1000000009/avatar?v=99";

        Assert.Null(harness.Service.TryGetCachedCoverUrl("ModX", coverUrl));
        Assert.Null(harness.Service.TryGetCachedResourceCoverUrl("res-x", resCoverUrl));
        Assert.Null(harness.Service.TryGetCachedResourcePreviewUrl("res-x", "abcdef1234567890", previewUrl));
        Assert.Null(harness.Service.TryGetCachedAvatarUrl(Forge, avatarUrl));
        Assert.Empty(harness.Handler.Requests);

        harness.Handler.Payload = Harness.WebpBytes;
        var cachedCover = await harness.Service.CacheCoverAsync(Forge, "ModX", coverUrl);
        var cachedResCover = await harness.Service.CacheResourceCoverAsync(Forge, "res-x", resCoverUrl);
        var cachedPreview = await harness.Service.CacheResourcePreviewAsync(Forge, "res-x", "abcdef1234567890", previewUrl);
        var cachedAvatar = await harness.Service.CacheAvatarAsync(Forge, avatarUrl);

        Assert.Equal(cachedCover, harness.Service.TryGetCachedCoverUrl("ModX", coverUrl));
        Assert.Equal(cachedResCover, harness.Service.TryGetCachedResourceCoverUrl("res-x", resCoverUrl));
        Assert.Equal(cachedPreview, harness.Service.TryGetCachedResourcePreviewUrl("res-x", "abcdef1234567890", previewUrl));
        Assert.Equal(cachedAvatar, harness.Service.TryGetCachedAvatarUrl(Forge, avatarUrl));
    }

    [Fact]
    public void QueryCatalogSnapshot_PreservesOwnerAndSearchesOwnerFields()
    {
        var snapshot = new WorkshopCatalogSnapshot
        {
            ApiVersion = 2,
            Items =
            [
                new WorkshopSnapshotItem
                {
                    Id = "TestMod",
                    Name = "Test Mod",
                    Author = "DeclaredAlias",
                    Owner = new WorkshopAuthorRef
                    {
                        PublicUid = 1000000009,
                        DisplayName = "AccountName",
                        Handle = "uniquehandle",
                        AvatarUrl = "/api/authors/1000000009/avatar"
                    }
                }
            ]
        };

        var byHandle = WorkshopService.QueryCatalogSnapshot(snapshot, "zh-Hans", "uniquehandle", null, "updated", 1, 24);
        Assert.Single(byHandle.Items);
        Assert.NotNull(byHandle.Items[0].Owner);
        Assert.Equal(1000000009, byHandle.Items[0].Owner!.PublicUid);
        Assert.Equal("AccountName", byHandle.Items[0].Owner!.DisplayName);
    }

    // ============================== 夹具 ==============================

    /// <summary>沙箱化的市场客户端：假 HTTP 管道 + 独立封面目录。</summary>
    private sealed class Harness : IDisposable
    {
        /// <summary>最小合法 WebP 头（RIFF....WEBP），封面缓存只接受这种内容。</summary>
        public static readonly byte[] WebpBytes =
            [0x52, 0x49, 0x46, 0x46, 0x1A, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20];

        public Harness()
        {
            Sandbox = new TestSandbox("ap-workshop");
            CoverDirectory = Sandbox.EnsureDirectory("covers");
            Service = new WorkshopService
            {
                ApiHandlerOverride = Handler,
                DownloadHandlerOverride = Handler,
                CoverDirectoryOverride = CoverDirectory
            };
        }

        public TestSandbox Sandbox { get; }
        public string CoverDirectory { get; }
        public WorkshopService Service { get; }
        public StubHandler Handler { get; } = new();

        public void Dispose() => Sandbox.Dispose();
    }

    private sealed class StubHandler : HttpMessageHandler
    {
        public List<string> Requests { get; } = [];
        public List<string> UserAgents { get; } = [];
        public List<string> Voters { get; } = [];
        public List<string> Methods { get; } = [];
        public List<string> Bodies { get; } = [];
        public List<string> IfNoneMatches { get; } = [];
        public byte[] Payload { get; set; } = [];
        public Func<Uri, byte[]>? PayloadFor { get; set; }
        public Func<Uri, HttpStatusCode>? StatusFor { get; set; }
        public Func<HttpRequestMessage, HttpResponseMessage>? ResponseFor { get; set; }
        /// <summary>贴纸图片请求（<c>/stickers/…</c>）的返回；目录/计数 JSON 仍用 <see cref="Payload"/>。</summary>
        public byte[] ImagePayload { get; set; } = [];
        public HttpStatusCode Status { get; set; } = HttpStatusCode.OK;
        public long? ContentLength { get; set; }

        protected override async Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Requests.Add(request.RequestUri!.AbsoluteUri);
            Methods.Add(request.Method.Method);
            UserAgents.Add(request.Headers.TryGetValues("User-Agent", out var agents)
                ? string.Join(" ", agents)
                : "");
            Voters.Add(request.Headers.TryGetValues("x-forge-voter", out var voters)
                ? string.Join(" ", voters)
                : "");
            IfNoneMatches.Add(request.Headers.IfNoneMatch.Count > 0
                ? string.Join(", ", request.Headers.IfNoneMatch.Select(tag => tag.ToString()))
                : "");
            Bodies.Add(request.Content is null ? "" : await request.Content.ReadAsStringAsync(cancellationToken));
            cancellationToken.ThrowIfCancellationRequested();

            if (ResponseFor is not null)
                return ResponseFor(request);

            var status = StatusFor?.Invoke(request.RequestUri!) ?? Status;
            var path = request.RequestUri!.AbsolutePath;
            var body = path.StartsWith("/stickers/", StringComparison.OrdinalIgnoreCase) && ImagePayload.Length > 0
                ? ImagePayload
                : PayloadFor?.Invoke(request.RequestUri!) ?? Payload;

            var response = new HttpResponseMessage(status);
            if (status == HttpStatusCode.OK)
            {
                response.Content = new ByteArrayContent(body);
                if (ContentLength is { } length) response.Content.Headers.ContentLength = length;
            }

            return response;
        }
    }

    private sealed class FakeClock(DateTimeOffset initial) : TimeProvider
    {
        private DateTimeOffset _now = initial;
        public override DateTimeOffset GetUtcNow() => _now;
        public void Advance(TimeSpan delta) => _now += delta;
    }

    private sealed class InlineProgress<T>(Action<T> callback) : IProgress<T>
    {
        public void Report(T value) => callback(value);
    }
}
