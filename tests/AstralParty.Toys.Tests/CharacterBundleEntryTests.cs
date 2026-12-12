using System.Text.Json;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

public sealed class CharacterBundleEntryTests
{
    private const string First = "11111111111111111111111111111111";
    private const string Second = "22222222222222222222222222222222";

    [Fact]
    public void Resolve_UsesCatalogOrderAndVisitsCyclicDependenciesOnlyOnce()
    {
        using var sandbox = new TestSandbox("character-catalog-entries");
        string first = sandbox.WriteFile(First + ".bundle", "first");
        string second = sandbox.WriteFile(Second + ".bundle", "second");
        WriteCatalog(sandbox, Ints(3,
            1, 999, 1, 101, 102, 103, 104,
            0, 998, 0, 201, 202, 203, 204,
            1, 997, -1, 301, 302, 303, 304));

        var catalog = new CharacterBundleCatalog("", sandbox.Root);
        Assert.Equal(new[] { second, first }, catalog.Resolve(["B", "A", "A"]));
        Assert.Equal(new[] { first, second }, catalog.Resolve(["B"]));
        Assert.Empty(catalog.Resolve(["a", "absent"]));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(3)]
    public void Constructor_RejectsTruncationEvenInUnusedColumns(int trailingBytes)
    {
        using var sandbox = new TestSandbox("character-catalog-truncated");
        byte[] entries = Ints(1, 0, 0, -1, 0, 0, 0, 0)[..(28 + trailingBytes)];
        WriteCatalog(sandbox, entries);
        var expected = Assert.ThrowsAny<ArgumentException>(() => BitConverter.ToInt32(entries, 28));
        var error = Assert.ThrowsAny<ArgumentException>(() => new CharacterBundleCatalog("", sandbox.Root));
        Assert.Equal(expected.GetType(), error.GetType());
        Assert.Equal(expected.Message, error.Message);
    }

    private static void WriteCatalog(TestSandbox sandbox, byte[] entries)
    {
        sandbox.WriteFile("catalog.json", JsonSerializer.Serialize(new
        {
            m_KeyDataString = Convert.ToBase64String(new byte[] { 0, 1, 0, 0, 0, (byte)'A', 0, 1, 0, 0, 0, (byte)'B' }),
            m_BucketDataString = Convert.ToBase64String(Ints(2, 0, 2, 0, 2, 6, 1, 1)),
            m_EntryDataString = Convert.ToBase64String(entries),
            m_InternalIds = new[] { First + ".bundle", Second + ".bundle" }
        }));
    }

    private static byte[] Ints(params int[] values)
    {
        var bytes = new byte[values.Length * sizeof(int)];
        Buffer.BlockCopy(values, 0, bytes, 0, bytes.Length);
        return bytes;
    }
}
