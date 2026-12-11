using System.IO.Compression;
using System.Text;
using AstralParty.Toys.AssetEngine.Planners;

namespace AstralParty.Toys.Tests;

/// <summary>
/// 新资源引擎内部嵌套 ZIP 解压：Mod 目录里再放 ZIP 时也要保留中文文件名。
/// </summary>
public sealed class ResourceEngineZipTests
{
    [Fact]
    public void NestedTreeZipKeepsGbkEntryNames()
    {
        var root = Path.Combine(Path.GetTempPath(), "toys-engine-zip-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try
        {
            var zip = Path.Combine(root, "嵌套模组.zip");
            Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
            var gbk = Encoding.GetEncoding(936, EncoderFallback.ExceptionFallback, DecoderFallback.ExceptionFallback);
            byte[] content = { 1, 2, 3 };
            using (var archive = ZipFile.Open(zip, ZipArchiveMode.Create, gbk))
            {
                using (var stream = archive.CreateEntry("预览/效果图.png").Open()) stream.Write(content);
                using (var stream = archive.CreateEntry("皮肤/替换.bundle").Open()) stream.Write(content);
            }

            var work = Path.Combine(root, ".work");
            var extracted = ArchiveExtractor.ExtractToWorkDirectory(zip, work);

            Assert.False(string.IsNullOrEmpty(extracted));
            Assert.True(File.Exists(Path.Combine(extracted, "预览", "效果图.png")));
            Assert.True(File.Exists(Path.Combine(extracted, "皮肤", "替换.bundle")));
            Assert.DoesNotContain(
                Directory.EnumerateFileSystemEntries(extracted, "*", SearchOption.AllDirectories),
                path => path.Contains('\uFFFD'));
        }
        finally
        {
            try { Directory.Delete(root, true); } catch { }
        }
    }

    [Fact]
    public void ExtractToWorkDirectory_AllowsDoubleDotsInFileNameAndBlocksTraversal()
    {
        var root = Path.Combine(Path.GetTempPath(), "toys-engine-zip-dots-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try
        {
            var zip = Path.Combine(root, "mod.zip");
            using (var archive = ZipFile.Open(zip, ZipArchiveMode.Create))
            {
                using (var s = archive.CreateEntry("skins/hero..v2.png").Open()) s.Write([1, 2, 3]);
                using (var s = archive.CreateEntry("../escape.txt").Open()) s.Write([9, 9]);
                using (var s = archive.CreateEntry("skins/../escape2.txt").Open()) s.Write([9, 9]);
            }

            var work = Path.Combine(root, ".work");
            var extracted = ArchiveExtractor.ExtractToWorkDirectory(zip, work);

            Assert.True(File.Exists(Path.Combine(extracted, "skins", "hero..v2.png")));
            Assert.False(File.Exists(Path.Combine(work, "nested-zips", "escape.txt")));
            Assert.False(File.Exists(Path.Combine(extracted, "escape2.txt")));
        }
        finally
        {
            try { Directory.Delete(root, true); } catch { }
        }
    }

    [Fact]
    public void ExtractToWorkDirectory_EnforcesSizeLimitsAndCleansUpOnFailure()
    {
        var root = Path.Combine(Path.GetTempPath(), "toys-engine-zip-limit-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try
        {
            var zip = Path.Combine(root, "multi.zip");
            using (var archive = ZipFile.Open(zip, ZipArchiveMode.Create))
            {
                using (var s1 = archive.CreateEntry("part1.bin").Open()) s1.Write(new byte[100]);
                using (var s2 = archive.CreateEntry("part2.bin").Open()) s2.Write(new byte[200]);
            }

            var work = Path.Combine(root, ".work");
            Assert.Throws<InvalidDataException>(() =>
                ArchiveExtractor.ExtractToWorkDirectory(zip, work, maxEntryBytes: 256, maxTotalBytes: 250, maxEntries: 16));

            var nestedRoot = Path.Combine(work, "nested-zips");
            Assert.True(!Directory.Exists(nestedRoot) || Directory.GetFileSystemEntries(nestedRoot).Length == 0);

            Assert.Throws<InvalidDataException>(() =>
                ArchiveExtractor.ExtractToWorkDirectory(zip, work, maxEntryBytes: 150, maxTotalBytes: 1024, maxEntries: 16));
            Assert.True(!Directory.Exists(nestedRoot) || Directory.GetFileSystemEntries(nestedRoot).Length == 0);
        }
        finally
        {
            try { Directory.Delete(root, true); } catch { }
        }
    }

    [Fact]
    public void OpenRead_FallsBackToShiftJisWhenNotUtf8OrGbk()
    {
        var root = Path.Combine(Path.GetTempPath(), "toys-engine-zip-sjis-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(root);
        try
        {
            var zip = Path.Combine(root, "jp.zip");
            Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
            var sjis = Encoding.GetEncoding(932, EncoderFallback.ExceptionFallback, DecoderFallback.ExceptionFallback);
            const string entryName = "ｶﾀｶﾅ/ﾃｽﾄ.png";
            using (var archive = ZipFile.Open(zip, ZipArchiveMode.Create, sjis))
            {
                using var s = archive.CreateEntry(entryName).Open();
                s.Write([1, 2, 3]);
            }

            using (var opened = ArchiveExtractor.OpenRead(zip))
                Assert.Equal(entryName, Assert.Single(opened.Entries).FullName);

            using (var compat = AstralParty.Toys.Services.Common.CompatZipArchive.OpenRead(zip))
                Assert.Equal(entryName, Assert.Single(compat.Entries).FullName);
        }
        finally
        {
            try { Directory.Delete(root, true); } catch { }
        }
    }
}
