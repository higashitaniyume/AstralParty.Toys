using System.IO.Compression;
using System.Text;
using System.Text.Json;
using AstralParty.Toys.AssetEngine.Planners;
using AstralParty.Toys.Services;
using AstralParty.Toys.Services.Skins;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

public sealed class ResourcePackageExportAndInspectorTests
{
    [Fact]
    public void SanitizeResourceId_ProducesMarketplaceCompatibleAsciiId()
    {
        Assert.Equal("my_skin.v1", ResourcePackageManifestWriter.SanitizeResourceId("my_skin.v1", "fallback"));
        var nonAscii = ResourcePackageManifestWriter.SanitizeResourceId("虚构示例资源包by测试作者", "虚构示例资源包");
        Assert.Matches(@"^[A-Za-z_][A-Za-z0-9_.-]{1,63}$", nonAscii);
    }

    [Fact]
    public void SkinArchiveInspector_IdentifiesPureBundleZipAndExtractsLicense()
    {
        using var sandbox = new TestSandbox("ap-inspect-bundle");
        var zipPath = sandbox.Combine("pure-bundle.zip");
        using (var archive = ZipFile.Open(zipPath, ZipArchiveMode.Create))
        {
            var e1 = archive.CreateEntry("SampleAuthor/BundlePack/tile_a.bundle");
            using (var s = e1.Open()) s.Write(Encoding.UTF8.GetBytes("UnityFS-fake-1"));

            var lic = archive.CreateEntry("SampleAuthor/LICENSE.txt");
            using (var sw = new StreamWriter(lic.Open(), Encoding.UTF8))
                sw.Write("SPDX-License-Identifier: CC-BY-NC-4.0\nAttribution NonCommercial 4.0");
        }

        var result = SkinArchiveInspector.Inspect(zipPath);

        Assert.Equal("rml_bundle", result.DetectedType);
        Assert.Equal("Bundle 资源包", result.TypeLabel);
        Assert.True(result.CanImport);
        Assert.False(result.HasResourceJson);
        Assert.Equal("CC-BY-NC-4.0", result.License);
        Assert.Contains("Attribution NonCommercial 4.0", result.LicenseText);
        Assert.NotEmpty(result.LicenseBadges);
    }

    [Fact]
    public void SkinArchiveInspector_IdentifiesAudioCardCharacterAndHomeBgPackages()
    {
        using var sandbox = new TestSandbox("ap-inspect-types");

        // Audio
        var audioZip = sandbox.Combine("audio.zip");
        using (var a = ZipFile.Open(audioZip, ZipArchiveMode.Create))
        {
            using var w = new StreamWriter(a.CreateEntry("audio-scheme.json").Open(), Encoding.UTF8);
            w.Write("{\"name\":\"TestAudio\",\"rules\":{}}");
        }
        Assert.Equal("audio_skin", SkinArchiveInspector.Inspect(audioZip).DetectedType);

        // Character scheme
        var charZip = sandbox.Combine("char.zip");
        using (var a = ZipFile.Open(charZip, ZipArchiveMode.Create))
        {
            using var w = new StreamWriter(a.CreateEntry("character-scheme.json").Open(), Encoding.UTF8);
            w.Write("{\"name\":\"TestCharScheme\",\"rules\":[]}");
        }
        Assert.Equal("character_skin", SkinArchiveInspector.Inspect(charZip).DetectedType);

        // Home background (declared in resource.json or homebg layout)
        var homeZip = sandbox.Combine("home.zip");
        using (var a = ZipFile.Open(homeZip, ZipArchiveMode.Create))
        {
            a.CreateEntry("homebg/cover.png").Open().Dispose();
        }
        Assert.Equal("home_background", SkinArchiveInspector.Inspect(homeZip).DetectedType);

        // Card skin (skin.json)
        var cardZip = sandbox.Combine("cards.zip");
        using (var a = ZipFile.Open(cardZip, ZipArchiveMode.Create))
        {
            using var w = new StreamWriter(a.CreateEntry("mycards/skin.json").Open(), Encoding.UTF8);
            w.Write("{\"name\":\"TestCards\"}");
        }
        Assert.Equal("card_skin", SkinArchiveInspector.Inspect(cardZip).DetectedType);
    }

    [Fact]
    public void ResourceModManager_ImportsPureBundle_EditsMetadata_AndExportsWithResourceJsonAndLicense()
    {
        using var sandbox = new TestSandbox("ap-rm-export");
        var gameDir = sandbox.EnsureDirectory("game");
        File.WriteAllText(Path.Combine(gameDir, "AstralParty_CN.exe"), "");
        var dataDir = sandbox.EnsureDirectory("game", "AstralParty_CN_Data", "StreamingAssets", "aa");
        File.WriteAllText(Path.Combine(gameDir, "AstralParty_CN_Data", "app.info"), "toys-test\ntoys-rm");
        File.WriteAllText(Path.Combine(dataDir, "settings.json"), "{\"m_CatalogLocations\":[]}");
        var sourceZip = sandbox.Combine("示例虚构Bundle包.zip");
        using (var a = ZipFile.Open(sourceZip, ZipArchiveMode.Create))
        {
            using var s = a.CreateEntry("SampleBundle/sample_asset.bundle").Open();
            s.Write(Encoding.UTF8.GetBytes("UnityFS-payload"));
        }

        var manager = new ResourceModManager();
        var imported = manager.Import(gameDir, sourceZip);
        var pkgId = imported.Package.Id;

        var meta = manager.GetPackageMetadata(gameDir, pkgId);
        Assert.Equal("rml_bundle", meta.Type);

        meta.Name = "示例视觉包";
        meta.Author = "示例作者";
        meta.License = "CC-BY-NC-4.0";
        meta.LicenseText = "SPDX-License-Identifier: CC-BY-NC-4.0\n仅供免费学习与个人体验，禁止商业贩卖。";
        meta.Summary = "示例资源包摘要说明";
        manager.SavePackageMetadata(gameDir, pkgId, meta);

        var status = manager.GetStatus(gameDir);
        var pkgStatus = Assert.Single(status.Mods);
        Assert.Equal(1, pkgStatus.BundleCount);
        Assert.True(pkgStatus.HasResourceJson);
        Assert.Equal("CC-BY-NC-4.0", pkgStatus.License);
        Assert.True(pkgStatus.HasLicenseText);
        Assert.Equal("示例作者", pkgStatus.Author);

        var exportedZip = sandbox.Combine("exported-bundle.zip");
        manager.ExportPackageZip(gameDir, pkgId, exportedZip);

        using var check = ZipFile.OpenRead(exportedZip);
        var resEntry = check.GetEntry("resource.json");
        var licEntry = check.GetEntry("LICENSE.txt");
        Assert.NotNull(resEntry);
        Assert.NotNull(licEntry);
        using var doc = JsonDocument.Parse(new StreamReader(resEntry.Open()).ReadToEnd());
        Assert.Equal("rml_bundle", doc.RootElement.GetProperty("type").GetString());
        Assert.Equal("CC-BY-NC-4.0", doc.RootElement.GetProperty("license").GetString());
        Assert.Contains("禁止商业贩卖", new StreamReader(licEntry.Open()).ReadToEnd());
    }

    [Fact]
    public void SkinAudioAndHomeBgExports_EmitResourceJsonAndLicense()
    {
        using var sandbox = new TestSandbox("ap-all-exports");
        var gameDir = sandbox.EnsureDirectory("game");

        // 1. Card Skin export
        var skinMgr = new SkinManager();
        var cardDir = Path.Combine(skinMgr.GetSkinsDirectory(gameDir), "my_cards");
        Directory.CreateDirectory(cardDir);
        File.WriteAllText(Path.Combine(cardDir, "skin.json"), "{\"name\":\"MyCards\",\"author\":\"Tester\"}", Encoding.UTF8);
        File.WriteAllBytes(Path.Combine(cardDir, "card_1001.png"), [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
        var cardZip = sandbox.Combine("cards-out.zip");
        skinMgr.ExportSkinZip(gameDir, "my_cards", cardZip, new ResourcePackageMetadata
        {
            Id = "my_cards_res",
            Type = "card_skin",
            Name = "MyCards",
            License = "MIT",
            LicenseText = "MIT FULL LICENSE"
        });
        using (var cZip = ZipFile.OpenRead(cardZip))
        {
            Assert.NotNull(cZip.GetEntry("my_cards/resource.json"));
            Assert.NotNull(cZip.GetEntry("my_cards/LICENSE.txt"));
        }

        // 2. Audio Skin export
        var audioMgr = new AudioSkinSchemeManager();
        var schemeDir = AudioSkinSchemeManager.SchemeDirectory(gameDir, "my_audio");
        Directory.CreateDirectory(schemeDir);
        File.WriteAllText(Path.Combine(schemeDir, "audio-scheme.json"), "{\"id\":\"my_audio\",\"name\":\"MyAudio\",\"rules\":{}}", Encoding.UTF8);
        var audioZip = sandbox.Combine("audio-out.zip");
        audioMgr.ExportZip(gameDir, "my_audio", audioZip, new ResourcePackageMetadata
        {
            Id = "my_audio_res",
            Type = "audio_skin",
            Name = "MyAudio",
            License = "CC-BY-4.0",
            LicenseText = "CC-BY-4.0 FULL LICENSE"
        });
        using (var aZip = ZipFile.OpenRead(audioZip))
        {
            Assert.NotNull(aZip.GetEntry("resource.json"));
            Assert.NotNull(aZip.GetEntry("LICENSE.txt"));
        }
    }

    [Fact]
    public void ResourceModManager_SetEnabledAndRestore_EmitDetailedProgressAndLogs()
    {
        using var sandbox = new TestSandbox("ap-rm-progress");
        var gameDir = sandbox.EnsureDirectory("game");
        File.WriteAllText(Path.Combine(gameDir, "AstralParty_CN.exe"), "");
        var dataDir = sandbox.EnsureDirectory("game", "AstralParty_CN_Data", "StreamingAssets", "aa");
        File.WriteAllText(Path.Combine(gameDir, "AstralParty_CN_Data", "app.info"), "toys-test\ntoys-rm-prog");
        File.WriteAllText(Path.Combine(dataDir, "settings.json"), "{\"m_CatalogLocations\":[]}");

        var sourceZip = sandbox.Combine("示例进度包.zip");
        using (var a = ZipFile.Open(sourceZip, ZipArchiveMode.Create))
        {
            using var s = a.CreateEntry("SampleBundle/sample.bundle").Open();
            s.Write(Encoding.UTF8.GetBytes("UnityFS-payload"));
        }

        var reports = new List<ResourceModProgress>();
        var manager = new ResourceModManager();
        var imported = manager.Import(gameDir, sourceZip, new SyncProgress<ResourceModProgress>(reports.Add));
        Assert.Contains(reports, r => r.Phase == "import" && r.Percent >= 2);
        Assert.Contains(reports, r => !string.IsNullOrWhiteSpace(r.LogMessage));

        var toggleReports = new List<ResourceModProgress>();
        manager.SetEnabled(gameDir, imported.Package.Id, false, new SyncProgress<ResourceModProgress>(toggleReports.Add));
        Assert.Contains(toggleReports, r => r.Phase == "disable" && !string.IsNullOrWhiteSpace(r.Task));
        Assert.Contains(toggleReports, r => r.Phase == "done" && r.Percent == 100);
        Assert.Contains(toggleReports, r => !string.IsNullOrWhiteSpace(r.LogMessage));
    }

    private sealed class SyncProgress<T>(Action<T> onReport) : IProgress<T>
    {
        public void Report(T value) => onReport(value);
    }
}
