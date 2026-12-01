using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace AstralParty.Toys.AssetEngine.Bundles;

public sealed record MergeConflictRecord(string AssetName, string IncomingFile, string PreviousFile);

public sealed class BundleMergeCacheEntry
{
    public string InputSignature { get; set; } = "";
    public string OutputPath { get; set; } = "";
    public List<MergeConflictRecord> Conflicts { get; set; } = new();
}

public sealed class BundleMergeCacheData
{
    public int SchemaVersion { get; set; } = 1;
    public Dictionary<string, BundleMergeCacheEntry> Entries { get; set; } = new(StringComparer.OrdinalIgnoreCase);
}

/// <summary>
/// 合并产物增量缓存（保存在 <c>prism\cache\merge-cache-&lt;ver&gt;.json</c>，替代根目录下的 <c>rml.data</c>）。
/// </summary>
public sealed class BundleMergeCache
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = false,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true
    };

    private readonly string _cachePath;
    private readonly BundleMergeCacheData _data;
    private bool _dirty;

    private BundleMergeCache(string cachePath, BundleMergeCacheData data)
    {
        _cachePath = cachePath;
        _data = data;
    }

    public static BundleMergeCache LoadOrCreate(string cachePath)
    {
        BundleMergeCacheData? data = null;
        if (File.Exists(cachePath))
        {
            try
            {
                data = JsonSerializer.Deserialize<BundleMergeCacheData>(File.ReadAllText(cachePath), JsonOptions);
                if (data is not null && data.SchemaVersion != 1)
                    data = null;
            }
            catch
            {
                data = null;
            }
        }
        return new BundleMergeCache(cachePath, data ?? new BundleMergeCacheData());
    }

    public bool TryGetReusableOutput(
        string targetKey,
        string signature,
        out string outputPath,
        out IReadOnlyList<MergeConflictRecord> conflicts)
    {
        if (_data.Entries.TryGetValue(targetKey, out var entry)
            && string.Equals(entry.InputSignature, signature, StringComparison.Ordinal)
            && File.Exists(entry.OutputPath))
        {
            outputPath = entry.OutputPath;
            conflicts = entry.Conflicts;
            return true;
        }

        outputPath = "";
        conflicts = Array.Empty<MergeConflictRecord>();
        return false;
    }

    public void Record(string targetKey, string signature, string outputPath, IEnumerable<MergeConflictRecord> conflicts)
    {
        _data.Entries[targetKey] = new BundleMergeCacheEntry
        {
            InputSignature = signature,
            OutputPath = outputPath,
            Conflicts = conflicts.ToList()
        };
        _dirty = true;
    }

    public void SaveIfDirty()
    {
        if (!_dirty) return;
        var dir = Path.GetDirectoryName(_cachePath);
        if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
        var temp = _cachePath + ".prism-tmp";
        File.WriteAllText(temp, JsonSerializer.Serialize(_data, JsonOptions));
        File.Move(temp, _cachePath, overwrite: true);
        _dirty = false;
    }

    public static string ComputeInputSignature(IEnumerable<string> inputPaths, IEnumerable<string>? extraTokens = null)
    {
        var hashes = new List<string>();
        foreach (var path in inputPaths.Where(File.Exists).OrderBy(p => p, StringComparer.OrdinalIgnoreCase))
        {
            using var fs = File.OpenRead(path);
            hashes.Add(Convert.ToHexString(SHA256.HashData(fs)));
        }
        if (extraTokens is not null)
        {
            hashes.AddRange(extraTokens.OrderBy(t => t, StringComparer.Ordinal));
        }

        var joined = string.Join("|", hashes);
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(joined))).ToLowerInvariant();
    }
}
