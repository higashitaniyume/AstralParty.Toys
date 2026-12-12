using System.Text;
using System.Text.Json;
using AstralParty.Toys.AssetEngine.Catalog;
using AstralParty.Toys.AssetEngine.Engine;
using AstralParty.Toys.AssetEngine.Layout;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

public sealed class CatalogIndexerTests
{
    [Fact]
    public void Synchronize_RetainsLegacyIndexFormatAndReplacesFileAfterClosingStream()
    {
        using var sandbox = new TestSandbox("prism-index");
        var path = sandbox.Combine("index.json");
        var bundle = new FileInfo(sandbox.WriteFile("立绘.bundle", "content"));
        var entry = new OfficialBundleEntry("key", bundle.Name, "立绘", bundle.FullName, 0, null!);
        var session = new EngineSession(sandbox.Root);
        var index = CatalogIndexer.LoadOrCreate(path, "1");
        index.EnsureSynchronized([entry], false, session);

        var expected = new BundleCatalogIndexData { CatalogVersion = "1" };
        expected.Bundles.Add("key", new IndexedOfficialBundle
        {
            PrimaryKey = "key", BundleName = bundle.Name, Stem = "立绘", DiskPath = bundle.FullName,
            FileLength = bundle.Length, LastWriteUtcTicks = bundle.LastWriteTimeUtc.Ticks
        });
        var options = new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
        var json = JsonSerializer.Serialize(expected, options);
        Assert.Equal(Encoding.UTF8.GetBytes(json), File.ReadAllBytes(path));
        Assert.Equal("key", CatalogIndexer.LoadOrCreate(path, "1").FindByKeyOrStem("立绘")?.PrimaryKey);

        File.WriteAllText(path, json, Encoding.Unicode);
        index = CatalogIndexer.LoadOrCreate(path, "1");
        Assert.Equal("key", index.FindByKeyOrStem("立绘")?.PrimaryKey);
        index.EnsureSynchronized([], false, session);
        Assert.Null(index.FindByKeyOrStem("立绘"));
        Assert.Empty(CatalogIndexer.LoadOrCreate(path, "1").Bundles);
        Assert.False(File.Exists(path + ".prism-tmp"));
    }

    [Fact]
    public void ContentMatching_RefreshesDocumentFrequenciesWhenBundleIsRemoved()
    {
        using var sandbox = new TestSandbox("prism-match");
        var layout = new AstralGameLayout(sandbox.Root, sandbox.Root, "", "", "1", "", "", "", []);
        var workspace = CatalogWorkspace.OpenFromSources(layout, sandbox.Combine("absent.json"), null);
        var session = new EngineSession(sandbox.Root);
        var entries = new List<OfficialBundleEntry>();
        var data = new BundleCatalogIndexData { CatalogVersion = "1" };
        for (int i = 0; i < 3; i++)
        {
            var key = $"official{i}";
            var file = new FileInfo(sandbox.WriteFile(key + ".bundle", "content"));
            entries.Add(new OfficialBundleEntry(key, file.Name, key, file.FullName, i, null!));
            data.Bundles[key] = new IndexedOfficialBundle
            {
                PrimaryKey = key, BundleName = file.Name, Stem = key, DiskPath = file.FullName,
                FileLength = file.Length, LastWriteUtcTicks = file.LastWriteTimeUtc.Ticks,
                UnityVersion = "2022", ContentScanned = true, NamedAssets = [new(1, "Shared", 28)]
            };
        }
        var path = sandbox.WriteFile("index.json", JsonSerializer.Serialize(data));
        var index = CatalogIndexer.LoadOrCreate(path, "1");
        var signature = new IndexedOfficialBundle { NamedAssets = [new(2, "shared", 28), new(3, "other", 28)] };
        BundleMatchResult Match(string file) =>
            index.MatchModBundle(sandbox.Combine(file), null, entries, workspace, session, preReadSignature: signature);

        // 仅一个名称命中，文档频率从 3 降为 2 后才达到 0.5 的匹配阈值。
        Assert.False(Match("first.bundle").Matched);
        entries.RemoveAt(0);
        var matched = Match("second.bundle");
        Assert.True(matched.Matched);
        Assert.Equal("official1", matched.OfficialPrimaryKey);
        Assert.Equal("asset_name_idf_match", matched.MatchMethod);
        Assert.Equal(0.375, matched.Confidence);
        Assert.Equal(matched.OfficialPrimaryKey, Match("third.bundle").OfficialPrimaryKey);
        Assert.Equal("cached_legacy_map", Match("second.bundle").MatchMethod);
    }

    [Theory]
    [InlineData(0, 0, 0, -1)]
    [InlineData(70001, 70001, 70001, -1)]
    [InlineData(70001, 70001, 70001, 0)]
    [InlineData(70001, 70001, 70001, 32768)]
    [InlineData(70001, 70001, 70001, 70000)]
    [InlineData(70001, 70001, 70000, 70000)]
    [InlineData(60000, 60000, 70001, -1)]
    [InlineData(60000, 61000, 70001, -1)]
    public void ChunkComparison_MatchesReadBytesForPartialReadsAndEof(int sizeA, int sizeB, int length, int mismatch)
    {
        var a = new byte[sizeA + 3];
        var b = new byte[sizeB + 5];
        if (mismatch >= 0) b[mismatch + 5] = 1;
        using var oldLeft = new BinaryReader(new MemoryStream(a) { Position = 3 });
        using var oldRight = new BinaryReader(new MemoryStream(b) { Position = 5 });
        bool expected = oldLeft.ReadBytes(length).AsSpan().SequenceEqual(oldRight.ReadBytes(length));
        using var left = new ShortReadStream(a, 513) { Position = 3 };
        using var right = new ShortReadStream(b, 257) { Position = 5 };
        Assert.Equal(expected, CatalogIndexer.AssetBytesEqual(left, right, length));
        Assert.True(left.Position <= 3 + length && right.Position <= 5 + length);
    }

    private sealed class ShortReadStream(byte[] bytes, int limit) : MemoryStream(bytes)
    {
        public override int Read(Span<byte> buffer) => base.Read(buffer[..Math.Min(buffer.Length, limit)]);
    }
}
