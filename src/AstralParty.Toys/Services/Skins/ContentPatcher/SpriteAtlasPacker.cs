#nullable enable
using System.Buffers;
using System.IO;
using System.Text.Json;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace AstralParty.Toys.Services.Skins.ContentPatcher;

public sealed record SpriteFrameInput(string SourceFilePath, double PivotX = 0.5, double PivotY = 0.1);

public sealed record SpriteBitmapInput(BitmapSource Image, double PivotX = 0.5, double PivotY = 0.1, bool Trim = true);

public sealed record AtlasPackResult(
    int Width,
    int Height,
    int FrameCount,
    long PngBytes,
    bool ExceedsMobileLimit,
    int PageCount = 1);

/// <summary>
/// 纯 WPF 位图雪碧图打包器：裁剪透明白边、Shelf 紧凑排布并精确换算裁边后的逐帧 Pivot，
/// 产出 ContentPatcherMod 可直接读取的 PNG 与 TexturePacker Array JSON。
/// 当单动作所有帧超出 4096x4096 上限时自动拆分为多页（foo.png + foo_p1.png...），
/// 且每页宽高自动向上对齐到 4 的倍数以支持桌面端 DXT5 显存块压缩。
/// </summary>
public static class SpriteAtlasPacker
{
    private const int PaddingPx = 2;
    private const int DefaultMaxWidth = 4096;
    private const int DefaultMaxHeight = 4096;
    private const int StripBytes = 128 * 1024;

    private sealed record TrimmedFrame(
        int Index,
        BitmapSource Image,
        int Width,
        int Height,
        double PivotX,
        double PivotY);

    private sealed record Placement(TrimmedFrame Frame, int X, int Y, int Page);

    private sealed record PackedPage(int PageIndex, int Width, int Height, List<Placement> Placements);

    public static AtlasPackResult PackFromFiles(
        IReadOnlyList<SpriteFrameInput> frames,
        string outputPngPath,
        string outputAtlasJsonPath,
        int maxWidth = DefaultMaxWidth,
        int maxHeight = DefaultMaxHeight)
    {
        if (frames == null || frames.Count == 0)
            throw new InvalidOperationException("请至少提供一张动画帧图片。");

        var trimmed = new List<TrimmedFrame>(frames.Count);
        for (int i = 0; i < frames.Count; i++)
        {
            var input = frames[i];
            if (!File.Exists(input.SourceFilePath))
                throw new FileNotFoundException("找不到动画帧文件: " + input.SourceFilePath, input.SourceFilePath);

            trimmed.Add(PrepareFrame(i, DecodeImage(input.SourceFilePath), input.PivotX, input.PivotY,
                trim: true, detachCrop: true));
        }

        return PackPrepared(trimmed, outputPngPath, outputAtlasJsonPath, maxWidth, maxHeight);
    }

    public static AtlasPackResult PackFromBitmaps(
        IReadOnlyList<SpriteBitmapInput> frames,
        string outputPngPath,
        string outputAtlasJsonPath,
        int maxWidth = DefaultMaxWidth,
        int maxHeight = DefaultMaxHeight)
    {
        if (frames == null || frames.Count == 0)
            throw new InvalidOperationException("请至少提供一张动画帧图片。");

        var trimmed = new List<TrimmedFrame>(frames.Count);
        for (int i = 0; i < frames.Count; i++)
        {
            var input = frames[i];
            trimmed.Add(PrepareFrame(i, input.Image, input.PivotX, input.PivotY, input.Trim));
        }

        return PackPrepared(trimmed, outputPngPath, outputAtlasJsonPath, maxWidth, maxHeight);
    }

    public static string BuildPagePngPath(string primaryPngPath, int pageIndex)
    {
        if (pageIndex <= 0) return primaryPngPath;
        string dir = Path.GetDirectoryName(primaryPngPath) ?? "";
        string stem = Path.GetFileNameWithoutExtension(primaryPngPath);
        string ext = Path.GetExtension(primaryPngPath);
        if (string.IsNullOrEmpty(ext)) ext = ".png";
        return Path.Combine(dir, $"{stem}_p{pageIndex}{ext}");
    }

    private static AtlasPackResult PackPrepared(
        List<TrimmedFrame> trimmed,
        string outputPngPath,
        string outputAtlasJsonPath,
        int maxWidth,
        int maxHeight)
    {
        int safeMaxW = Math.Max(4, maxWidth);
        int safeMaxH = Math.Max(4, maxHeight);
        var pages = ArrangePages(trimmed, safeMaxW, safeMaxH);

        CleanupStalePageFiles(outputPngPath, pages.Count);

        long totalPngBytes = 0;
        int maxPageW = 0;
        int maxPageH = 0;
        var pageFiles = new List<(string FileName, int Width, int Height)>(pages.Count);
        var allPlacements = new List<Placement>(trimmed.Count);

        for (int i = 0; i < pages.Count; i++)
        {
            var page = pages[i];
            string pagePath = BuildPagePngPath(outputPngPath, i);
            RenderAtlasPng(page.Width, page.Height, page.Placements, pagePath);
            totalPngBytes += new FileInfo(pagePath).Length;
            if (page.Width > maxPageW) maxPageW = page.Width;
            if (page.Height > maxPageH) maxPageH = page.Height;
            pageFiles.Add((Path.GetFileName(pagePath), page.Width, page.Height));
            allPlacements.AddRange(page.Placements);
        }

        WriteAtlasJson(maxPageW, maxPageH, pageFiles, allPlacements, outputAtlasJsonPath);

        return new AtlasPackResult(
            maxPageW,
            maxPageH,
            trimmed.Count,
            totalPngBytes,
            maxPageW > 4096 || maxPageH > 4096,
            pages.Count);
    }

    private static void CleanupStalePageFiles(string primaryPngPath, int activePageCount)
    {
        try
        {
            string? dir = Path.GetDirectoryName(primaryPngPath);
            if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) return;
            string stem = Path.GetFileNameWithoutExtension(primaryPngPath);
            string ext = Path.GetExtension(primaryPngPath);
            if (string.IsNullOrEmpty(ext)) ext = ".png";
            string prefix = stem + "_p";
            foreach (string file in Directory.GetFiles(dir, prefix + "*" + ext))
            {
                string name = Path.GetFileNameWithoutExtension(file);
                if (!name.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) continue;
                string suffix = name[prefix.Length..];
                if (int.TryParse(suffix, out int idx) && idx >= activePageCount)
                {
                    try { File.Delete(file); } catch { }
                }
            }
        }
        catch { }
    }

    private static TrimmedFrame PrepareFrame(int index, BitmapSource src, double pivotX, double pivotY, bool trim,
        bool detachCrop = false)
    {
        if (src.Format != PixelFormats.Bgra32)
        {
            src = new FormatConvertedBitmap(src, PixelFormats.Bgra32, null, 0);
            if (src.CanFreeze) src.Freeze();
        }

        int w = src.PixelWidth;
        int h = src.PixelHeight;
        if (!trim)
        {
            if (w <= 0 || h <= 0)
            {
                var blank = BitmapSource.Create(2, 2, 96, 96, PixelFormats.Bgra32, null, new byte[16], 8);
                blank.Freeze();
                return new TrimmedFrame(index, blank, 2, 2, 0.5, 0.5);
            }
            return new TrimmedFrame(index, src, w, h, pivotX, pivotY);
        }

        var bounds = OpaqueBounds(src);
        if (bounds.IsEmpty)
        {
            var blank = BitmapSource.Create(2, 2, 96, 96, PixelFormats.Bgra32, null, new byte[16], 8);
            blank.Freeze();
            return new TrimmedFrame(index, blank, 2, 2, 0.5, 0.5);
        }

        int cw = bounds.Width, ch = bounds.Height;
        BitmapSource cropped = src;
        if (cw != w || ch != h)
        {
            // 文件导入时 CroppedBitmap 会一直引用原始大图，裁边显著时只保留可见区域。
            if (detachCrop && (long)cw * ch <= (long)w * h / 2)
            {
                var compact = new WriteableBitmap(cw, ch, 96, 96, PixelFormats.Bgra32, null);
                CopyRegion(src, bounds, compact, 0, 0);
                cropped = compact;
            }
            else cropped = new CroppedBitmap(src, bounds);
        }
        if (!cropped.IsFrozen) cropped.Freeze();

        int lower = bounds.Y + ch;
        double trimmedPx = ((pivotX * w) - bounds.X) / cw;
        double trimmedPy = ((pivotY * h) - (h - lower)) / ch;
        return new TrimmedFrame(index, cropped, cw, ch, trimmedPx, trimmedPy);
    }

    // 按行块扫描 BGRA32 的 alpha，避免每帧分配完整像素数组。每行只需找左右两个非零端点。
    internal static Int32Rect OpaqueBounds(BitmapSource src)
    {
        int w = src.PixelWidth, h = src.PixelHeight;
        int stride = checked(w * 4);
        int rows = Math.Min(h, Math.Max(1, StripBytes / stride));
        var pixels = ArrayPool<byte>.Shared.Rent(rows * stride);
        int minX = w, minY = h, maxX = -1, maxY = -1;
        try
        {
            for (int y = 0; y < h; y += rows)
            {
                int count = Math.Min(rows, h - y);
                src.CopyPixels(new Int32Rect(0, y, w, count), pixels, stride, 0);
                for (int r = 0; r < count; r++)
                {
                    int alpha = r * stride + 3;
                    int first = 0;
                    while (first < w && pixels[alpha + first * 4] == 0) first++;
                    if (first == w) continue;
                    int last = w - 1;
                    while (last > first && pixels[alpha + last * 4] == 0) last--;
                    minX = Math.Min(first, minX);
                    maxX = Math.Max(last, maxX);
                    minY = Math.Min(y + r, minY);
                    maxY = y + r;
                }
            }
        }
        finally { ArrayPool<byte>.Shared.Return(pixels); }
        return maxX < 0 ? Int32Rect.Empty : new Int32Rect(minX, minY, maxX - minX + 1, maxY - minY + 1);
    }

    internal static void CopyRegion(BitmapSource source, Int32Rect region, WriteableBitmap destination, int x, int y)
    {
        int stride = checked(region.Width * 4);
        int rows = Math.Min(region.Height, Math.Max(1, StripBytes / stride));
        var pixels = ArrayPool<byte>.Shared.Rent(rows * stride);
        try
        {
            for (int offset = 0; offset < region.Height; offset += rows)
            {
                int count = Math.Min(rows, region.Height - offset);
                source.CopyPixels(new Int32Rect(region.X, region.Y + offset, region.Width, count), pixels, stride, 0);
                destination.WritePixels(new Int32Rect(0, 0, region.Width, count), pixels, stride, x, y + offset);
            }
        }
        finally { ArrayPool<byte>.Shared.Return(pixels); }
    }

    internal static BitmapSource DecodeImage(string filePath)
    {
        using var fs = File.OpenRead(filePath);
        var decoder = BitmapDecoder.Create(fs, BitmapCreateOptions.PreservePixelFormat, BitmapCacheOption.OnLoad);
        var frame = decoder.Frames[0];
        if (frame.CanFreeze) frame.Freeze();
        return frame;
    }

    private static int Align4(int value)
    {
        if (value <= 4) return 4;
        return ((value + 3) / 4) * 4;
    }

    private static List<PackedPage> ArrangePages(List<TrimmedFrame> frames, int maxWidth, int maxHeight)
    {
        var ordered = frames.OrderByDescending(f => f.Height).ThenByDescending(f => f.Width).ToList();

        // 先尝试全量打进单页（尽量方正且不超过 maxWidth x maxHeight）
        var single = TryPackSinglePage(ordered, maxWidth, maxHeight, pageIndex: 0);
        if (single != null)
            return [single];

        // 超出单页上限时按行分页，确保每页均控制在 maxWidth x maxHeight 内（除非单帧自身超限）
        var pages = new List<PackedPage>();
        int remainingStart = 0;
        while (remainingStart < ordered.Count)
        {
            int pageIndex = pages.Count;
            var remaining = ordered.GetRange(remainingStart, ordered.Count - remainingStart);

            // 若剩余全部帧能装进最后一页，尽量选紧凑方正宽度
            var fitRest = TryPackSinglePage(remaining, maxWidth, maxHeight, pageIndex);
            if (fitRest != null)
            {
                pages.Add(fitRest);
                break;
            }

            // 否则以该页可用最大宽度按 Shelf 尽量塞满一页
            int pageLimitW = Math.Max(maxWidth, remaining[0].Width);
            int x = 0, y = 0, rowH = 0, usedW = 0;
            var placements = new List<Placement>();
            int taken = 0;

            for (int i = 0; i < remaining.Count; i++)
            {
                var f = remaining[i];
                int nextX = x;
                int nextY = y;
                int nextRowH = rowH;

                if (nextX > 0 && nextX + f.Width > pageLimitW)
                {
                    nextX = 0;
                    nextY += rowH + PaddingPx;
                    nextRowH = 0;
                }

                int candidateH = nextY + Math.Max(nextRowH, f.Height);
                if (placements.Count > 0 && candidateH > maxHeight)
                    break;

                placements.Add(new Placement(f, nextX, nextY, pageIndex));
                if (nextX + f.Width > usedW) usedW = nextX + f.Width;
                x = nextX + f.Width + PaddingPx;
                y = nextY;
                rowH = Math.Max(nextRowH, f.Height);
                taken++;
            }

            if (taken == 0)
            {
                // 兜底：单帧超高时独占一页，保证不死循环
                var giant = remaining[0];
                placements.Add(new Placement(giant, 0, 0, pageIndex));
                usedW = giant.Width;
                y = 0;
                rowH = giant.Height;
                taken = 1;
            }

            pages.Add(new PackedPage(pageIndex, Align4(usedW), Align4(y + rowH), placements));
            remainingStart += taken;
        }

        return pages;
    }

    private static PackedPage? TryPackSinglePage(List<TrimmedFrame> ordered, int maxWidth, int maxHeight, int pageIndex)
    {
        long area = ordered.Sum(f => (long)(f.Width + PaddingPx) * (f.Height + PaddingPx));
        int maxFrameW = ordered.Max(f => f.Width);
        int limitW = Math.Max(maxWidth, maxFrameW);
        int targetW = Align4(Math.Max(maxFrameW, Math.Min(limitW, (int)Math.Ceiling(Math.Sqrt(area * 1.12)))));

        var attempt = TryShelfPack(ordered, targetW, pageIndex);
        if (attempt != null && attempt.Height <= maxHeight)
            return attempt;

        if (targetW < limitW)
        {
            var wide = TryShelfPack(ordered, limitW, pageIndex);
            if (wide != null && wide.Height <= maxHeight)
                return wide;
        }

        return null;
    }

    private static PackedPage? TryShelfPack(List<TrimmedFrame> ordered, int width, int pageIndex)
    {
        int x = 0, y = 0, rowH = 0, usedW = 0;
        var list = new List<Placement>(ordered.Count);
        foreach (var f in ordered)
        {
            if (f.Width > width) return null;
            if (x > 0 && x + f.Width > width)
            {
                x = 0;
                y += rowH + PaddingPx;
                rowH = 0;
            }
            list.Add(new Placement(f, x, y, pageIndex));
            if (x + f.Width > usedW) usedW = x + f.Width;
            x += f.Width + PaddingPx;
            if (f.Height > rowH) rowH = f.Height;
        }
        return new PackedPage(pageIndex, Align4(usedW), Align4(y + rowH), list);
    }

    private static void RenderAtlasPng(int width, int height, List<Placement> placements, string outputPngPath)
    {
        var wb = new WriteableBitmap(width, height, 96, 96, PixelFormats.Bgra32, null);
        foreach (var p in placements)
        {
            CopyRegion(p.Frame.Image, new Int32Rect(0, 0, p.Frame.Width, p.Frame.Height), wb, p.X, p.Y);
        }

        Directory.CreateDirectory(Path.GetDirectoryName(outputPngPath)!);
        var encoder = new PngBitmapEncoder { Interlace = PngInterlaceOption.Off };
        encoder.Frames.Add(BitmapFrame.Create(wb));
        using var fs = File.Create(outputPngPath);
        encoder.Save(fs);
    }

    private static void WriteAtlasJson(
        int maxPageW,
        int maxPageH,
        List<(string FileName, int Width, int Height)> pageFiles,
        List<Placement> placements,
        string outputJsonPath)
    {
        bool multiPage = pageFiles.Count > 1;
        string primaryName = pageFiles.Count > 0 ? pageFiles[0].FileName : "";

        object doc;
        if (!multiPage)
        {
            var byIndex = placements.OrderBy(p => p.Frame.Index).Select(p => new
            {
                filename = p.Frame.Index.ToString("D4"),
                frame = new { x = p.X, y = p.Y, w = p.Frame.Width, h = p.Frame.Height },
                pivot = new { x = Math.Round(p.Frame.PivotX, 6), y = Math.Round(p.Frame.PivotY, 6) }
            }).ToList();

            doc = new
            {
                frames = byIndex,
                meta = new
                {
                    app = "AstralParty.Toys.SpriteAtlasPacker",
                    image = primaryName,
                    size = new { w = maxPageW, h = maxPageH }
                }
            };
        }
        else
        {
            var byIndex = placements.OrderBy(p => p.Frame.Index).Select(p => new
            {
                filename = p.Frame.Index.ToString("D4"),
                page = p.Page,
                frame = new { x = p.X, y = p.Y, w = p.Frame.Width, h = p.Frame.Height },
                pivot = new { x = Math.Round(p.Frame.PivotX, 6), y = Math.Round(p.Frame.PivotY, 6) }
            }).ToList();

            doc = new
            {
                frames = byIndex,
                meta = new
                {
                    app = "AstralParty.Toys.SpriteAtlasPacker",
                    image = primaryName,
                    size = new { w = maxPageW, h = maxPageH },
                    pages = pageFiles.Select(pf => new { image = pf.FileName, w = pf.Width, h = pf.Height }).ToList()
                }
            };
        }

        Directory.CreateDirectory(Path.GetDirectoryName(outputJsonPath)!);
        var json = JsonSerializer.Serialize(doc, new JsonSerializerOptions { WriteIndented = true });
        File.WriteAllText(outputJsonPath, json);
    }
}
