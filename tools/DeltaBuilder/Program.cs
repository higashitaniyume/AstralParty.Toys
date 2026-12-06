using System.Diagnostics;
using System.Globalization;
using System.IO.Compression;
using System.Text.Json;
using AstralParty.Toys.Delta;

if (args.Length == 0)
{
    Console.Error.WriteLine("Usage: DeltaBuilder <directory|single-file> [options]");
    return 2;
}

var mode = args[0].ToLowerInvariant();
var options = ParseOptions(args.Skip(1).ToArray());

try
{
    return mode switch
    {
        "directory" => RunDirectory(options),
        "single-file" => RunSingleFile(options),
        _ => Fail($"Unknown command: {mode}")
    };
}
catch (Exception ex)
{
    Console.Error.WriteLine($"DeltaBuilder failed: {ex.Message}");
    return 1;
}

static int Fail(string message)
{
    Console.Error.WriteLine(message);
    return 2;
}

static int RunDirectory(Dictionary<string, string> opts)
{
    var output = Require(opts, "output");
    var fromVer = Require(opts, "from");
    var toVer = Require(opts, "to");
    var runtime = Require(opts, "runtime");
    var level = opts.TryGetValue("level", out var lvlStr) ? int.Parse(lvlStr, CultureInfo.InvariantCulture) : ZstdPatchCodec.DefaultCompressionLevel;
    var maxRatio = opts.TryGetValue("max-ratio", out var ratioStr) ? double.Parse(ratioStr, CultureInfo.InvariantCulture) : 0.65;

    var tempDirs = new List<string>();
    try
    {
        string oldDir;
        if (opts.TryGetValue("old-dir", out var od))
        {
            oldDir = od;
        }
        else
        {
            var oldZip = Require(opts, "old-zip");
            oldDir = ExtractToTemp(oldZip, "old");
            tempDirs.Add(oldDir);
        }

        string newDir;
        long inferredFullSize = 0;
        if (opts.TryGetValue("new-dir", out var nd))
        {
            newDir = nd;
        }
        else
        {
            var newZip = Require(opts, "new-zip");
            inferredFullSize = new FileInfo(newZip).Length;
            newDir = ExtractToTemp(newZip, "new");
            tempDirs.Add(newDir);
        }

        var fullSize = opts.TryGetValue("full-size", out var fsStr)
            ? long.Parse(fsStr, CultureInfo.InvariantCulture)
            : inferredFullSize;

        var sw = Stopwatch.StartNew();
        var summary = DeltaPackageBuilder.BuildDirectoryDelta(oldDir, newDir, output, fromVer, toVer, runtime, level);
        sw.Stop();

        if (fullSize > 0 && maxRatio > 0 && summary.OutputSizeBytes >= fullSize * maxRatio)
        {
            if (File.Exists(output)) File.Delete(output);
            EmitJson(new
            {
                skipped = true,
                reason = $"delta size {summary.OutputSizeBytes} >= {maxRatio:P0} of full size {fullSize}",
                size = summary.OutputSizeBytes,
                fullSize,
                elapsedMs = (long)sw.Elapsed.TotalMilliseconds
            });
            return 0;
        }

        var sha = ZstdPatchCodec.Sha256File(output);
        EmitJson(new
        {
            skipped = false,
            kind = DeltaConstants.KindDirectory,
            fromVersion = fromVer,
            toVersion = toVer,
            runtimeKind = runtime,
            fileName = Path.GetFileName(output),
            sha256 = sha,
            size = summary.OutputSizeBytes,
            fullSize,
            unchangedFiles = summary.UnchangedFiles,
            patchedFiles = summary.PatchedFiles,
            replacedFiles = summary.ReplacedFiles,
            deletedFiles = summary.DeletedFiles,
            elapsedMs = (long)sw.Elapsed.TotalMilliseconds
        });
        return 0;
    }
    finally
    {
        foreach (var td in tempDirs)
        {
            try { if (Directory.Exists(td)) Directory.Delete(td, recursive: true); } catch { }
        }
    }
}

static int RunSingleFile(Dictionary<string, string> opts)
{
    var oldExe = Require(opts, "old");
    var newExe = Require(opts, "new");
    var output = Require(opts, "output");
    var fromVer = Require(opts, "from");
    var toVer = Require(opts, "to");
    var runtime = Require(opts, "runtime");
    var level = opts.TryGetValue("level", out var lvlStr) ? int.Parse(lvlStr, CultureInfo.InvariantCulture) : ZstdPatchCodec.DefaultCompressionLevel;
    var maxRatio = opts.TryGetValue("max-ratio", out var ratioStr) ? double.Parse(ratioStr, CultureInfo.InvariantCulture) : 0.65;
    var fullSize = new FileInfo(newExe).Length;

    var sw = Stopwatch.StartNew();
    var summary = DeltaPackageBuilder.BuildSingleFileDelta(oldExe, newExe, output, fromVer, toVer, runtime, "AstralParty.Toys.exe", level);
    sw.Stop();

    if (fullSize > 0 && maxRatio > 0 && summary.OutputSizeBytes >= fullSize * maxRatio)
    {
        if (File.Exists(output)) File.Delete(output);
        EmitJson(new
        {
            skipped = true,
            reason = $"delta size {summary.OutputSizeBytes} >= {maxRatio:P0} of full size {fullSize}",
            size = summary.OutputSizeBytes,
            fullSize,
            elapsedMs = (long)sw.Elapsed.TotalMilliseconds
        });
        return 0;
    }

    var sha = ZstdPatchCodec.Sha256File(output);
    EmitJson(new
    {
        skipped = false,
        kind = DeltaConstants.KindSingleFile,
        fromVersion = fromVer,
        toVersion = toVer,
        runtimeKind = runtime,
        fileName = Path.GetFileName(output),
        sha256 = sha,
        size = summary.OutputSizeBytes,
        fullSize,
        patchedFiles = summary.PatchedFiles,
        elapsedMs = (long)sw.Elapsed.TotalMilliseconds
    });
    return 0;
}

static string ExtractToTemp(string zipPath, string tag)
{
    var dir = Path.Combine(Path.GetTempPath(), $"toys-delta-build-{tag}-{Guid.NewGuid():N}");
    Directory.CreateDirectory(dir);
    ZipFile.ExtractToDirectory(zipPath, dir);
    return dir;
}

static Dictionary<string, string> ParseOptions(string[] args)
{
    var map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    for (int i = 0; i < args.Length; i++)
    {
        var arg = args[i];
        if (!arg.StartsWith("--")) continue;
        var key = arg[2..];
        if (i + 1 < args.Length && !args[i + 1].StartsWith("--"))
        {
            map[key] = args[++i];
        }
        else
        {
            map[key] = "true";
        }
    }
    return map;
}

static string Require(Dictionary<string, string> opts, string key)
{
    if (!opts.TryGetValue(key, out var val) || string.IsNullOrWhiteSpace(val))
        throw new ArgumentException($"Missing required option --{key}");
    return val;
}

static void EmitJson(object payload)
{
    Console.WriteLine(JsonSerializer.Serialize(payload, new JsonSerializerOptions { WriteIndented = false }));
}
