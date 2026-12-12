using System.Text;
using System.Text.Json;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

public sealed class BackendPhaseTests
{
    [Fact]
    public void Catalog_ReloadSeesSameSizeEditAndFailedReloadPreservesPreviousData()
    {
        using var box = new TestSandbox("catalog-changes");
        var data = box.EnsureDirectory("GameData");
        foreach (var path in Directory.EnumerateFiles(TestPaths.GameDataDirectory, "*.bin"))
            File.Copy(path, Path.Combine(data, Path.GetFileName(path)));
        var protocol = new GameProtocolContext(Path.Combine(TestPaths.AppDirectory, "Protocol"));
        var catalog = new ConfigCatalog(protocol, data);
        Assert.Equal("帕露南", catalog.Character(101));
        var pathOfNames = Path.Combine(data, "STRCharacter.bin");
        var time = File.GetLastWriteTimeUtc(pathOfNames);
        var names = File.ReadAllBytes(pathOfNames);
        var from = Encoding.UTF8.GetBytes("帕露南");
        int offset = names.AsSpan().IndexOf(from);
        Assert.True(offset >= 0);
        Encoding.UTF8.GetBytes("测名字").CopyTo(names, offset);
        File.WriteAllBytes(pathOfNames, names);
        File.SetLastWriteTimeUtc(pathOfNames, time);
        catalog.Reload();
        Assert.Equal("测名字", catalog.Character(101));

        var relic = Path.Combine(data, "Relic.bin");
        File.Move(relic, relic + ".hold");
        Assert.Throws<FileNotFoundException>(() => catalog.Reload(AppLanguage.English));
        Assert.Equal(AppLanguage.SimplifiedChinese, catalog.Language);
        Assert.Equal("测名字", catalog.Character(101));
        File.Move(relic + ".hold", relic);
        catalog.Reload(AppLanguage.English);
        Assert.Equal("Character 999999", catalog.Character(999999));
    }

    [Fact]
    public void Home_UsesSamePortraitDataAsFullCatalog()
    {
        var full = TestPaths.CreateAnalyzer().Config;
        var expected = new HomeDataService(TestPaths.AppDirectory, full).GetHomeData();
        var actual = new HomeDataService(TestPaths.AppDirectory).GetHomeData();
        Assert.Equal(JsonSerializer.Serialize(expected), JsonSerializer.Serialize(actual));
    }

    [Fact]
    public void Mods_PrefersSubfoldersThenLooseFilesThenDisabledAndRefreshesSidecars()
    {
        using var box = new TestSandbox("mod-scan");
        var manager = new ModManager(TestPaths.AppDirectory, box.EnsureDirectory("settings"));
        var game = box.EnsureDirectory("mock");
        var mods = $"mock/{ModManager.LoaderFolderName}/{ModManager.ModsFolderName}";
        var disabled = $"mock/{ModManager.LoaderFolderName}/{ModManager.DisabledModsFolderName}";
        box.WriteFile($"{mods}/Demo/Demo.dll", "folder");
        box.WriteFile($"{mods}/DEMO.dll", "loose");
        box.WriteFile($"{mods}/Another.dll", "other");
        box.WriteFile($"{disabled}/demo.dll", "disabled");
        box.WriteFile($"{disabled}/Other.dll", "disabled");
        var metadata = box.WriteFile($"{mods}/Demo/Demo.json", """{"version":"1"}""");
        var result = manager.GetInstalledMods(game);
        Assert.Equal(new[] { "Demo", "Another", "Other" }, result.Select(m => m.Name));
        Assert.Equal("Demo", result[0].DirectoryName);
        Assert.Equal("1", result[0].Version);
        Assert.True(result[^1].DisabledFolder);
        var stamp = File.GetLastWriteTimeUtc(metadata);
        File.WriteAllText(metadata, """{"version":"2"}""");
        File.SetLastWriteTimeUtc(metadata, stamp);
        Assert.Equal("2", manager.GetInstalledMods(game)[0].Version);
    }

    [Fact]
    public async Task PreparedReport_RetainsWireFormatAndReleasesGateAfterErrorOrCancellation()
    {
        using var box = new TestSandbox("prepared");
        var input = box.WriteFile("sample", ReplayFixture.Create(new ReplayFixtureOptions { RoundCount = 3 }));
        var session = new ReplayAnalysisSession(_ => TestPaths.CreateAnalyzer());
        var options = new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
        static string Url(string path) => string.IsNullOrEmpty(path) ? "" : "test/" + path;
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            session.AnalyzeAsync(input, "en", null, report => report, new CancellationToken(true)));
        await Assert.ThrowsAsync<InvalidDataException>(() =>
            session.AnalyzeAsync<string>(input, "en", null, _ => throw new InvalidDataException(), default));

        foreach (var lang in AppLanguage.Supported)
        {
            var (report, json) = await session.AnalyzeAsync(input, lang, null,
                value => (value, ReplayClientReport.Serialize(value, Url, options)), default);
            using (report)
            {
                var original = new { type = "report", payload = new ReplayClientReport(Url).Build(report) };
                Assert.Equal(JsonSerializer.Serialize(original, options), json);
            }
        }
    }
}
