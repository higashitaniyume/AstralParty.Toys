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
    bool ExceedsMobileLimit);

/// <summary>
/// 纯 WPF 位图雪碧图打包器：裁剪透明白边、Shelf 紧凑排布并精确换算裁边后的逐帧 Pivot，
/// 产出 ContentPatcherMod 可直接读取的 PNG 与 TexturePacker Array JSON。
/// </summary>
public static class SpriteAtlasPacker
{
    private const int PaddingPx = 2;
    private const int DefaultMaxWidth = 4096;
    private const int StripBytes = 128 * 1024;

    private sealed record TrimmedFrame(
        int Index,
        BitmapSource Image,
        int Width,
        int Height,
        double PivotX,
        double PivotY);

    private sealed record Placement(TrimmedFrame Frame, int X, int Y);

    public static AtlasPackResult PackFromFiles(
        IReadOnlyList<SpriteFrameInput> frames,
        string outputPngPath,
        string outputAtlasJsonPath,
        int maxWidth = DefaultMaxWidth)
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

        return PackPrepared(trimmed, outputPngPath, outputAtlasJsonPath, maxWidth);
    }

    public static AtlasPackResult PackFromBitmaps(
        IReadOnlyList<SpriteBitmapInput> frames,
        string outputPngPath,
        string outputAtlasJsonPath,
        int maxWidth = DefaultMaxWidth)
    {
        if (frames == null || frames.Count == 0)
            throw new InvalidOperationException("请至少提供一张动画帧图片。");

        var trimmed = new List<TrimmedFrame>(frames.Count);
        for (int i = 0; i < frames.Count; i++)
        {
            var input = frames[i];
            trimmed.Add(PrepareFrame(i, input.Image, input.PivotX, input.PivotY, input.Trim));
        }

        return PackPrepared(trimmed, outputPngPath, outputAtlasJsonPath, maxWidth);
    }

    private static AtlasPackResult PackPrepared(List<TrimmedFrame> trimmed, string outputPngPath,
        string outputAtlasJsonPath, int maxWidth)
    {
        var (atlasW, atlasH, placements) = ArrangeShelf(trimmed, maxWidth);
        RenderAtlasPng(atlasW, atlasH, placements, outputPngPath);
        WriteAtlasJson(atlasW, atlasH, placements, Path.GetFileName(outputPngPath), outputAtlasJsonPath);

        long pngBytes = new FileInfo(outputPngPath).Length;
        return new AtlasPackResult(atlasW, atlasH, trimmed.Count, pngBytes, atlasW > 4096 || atlasH > 4096);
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

    private static (int Width, int Height, List<Placement> Placements) ArrangeShelf(List<TrimmedFrame> frames, int maxWidth)
    {
        var ordered = frames.OrderByDescending(f => f.Height).ThenByDescending(f => f.Width).ToList();
        long area = ordered.Sum(f => (long)(f.Width + PaddingPx) * (f.Height + PaddingPx));
        int maxFrameW = ordered.Max(f => f.Width);
        int targetW = Math.Max(maxFrameW, Math.Min(maxWidth, (int)Math.Ceiling(Math.Sqrt(area * 1.12))));
        targetW = ((targetW + 3) / 4) * 4;

        var attempt = TryShelfPack(ordered, targetW);
        if (attempt == null || (attempt.Value.Height > maxWidth && targetW < maxWidth))
            attempt = TryShelfPack(ordered, Math.Max(maxWidth, maxFrameW));
        attempt ??= TryShelfPack(ordered, maxFrameW);
        return attempt!.Value;
    }

    private static (int Width, int Height, List<Placement> Placements)? TryShelfPack(List<TrimmedFrame> ordered, int width)
    {
        int x = 0, y = 0, rowH = 0, usedW = 0;
        var list = new List<Placement>(ordered.Count);
        foreach (var f in ordered)
        {
            if (f.Width > width) return null;
            if (x + f.Width > width)
            {
                x = 0;
                y += rowH + PaddingPx;
                rowH = 0;
            }
            list.Add(new Placement(f, x, y));
            if (x + f.Width > usedW) usedW = x + f.Width;
            x += f.Width + PaddingPx;
            if (f.Height > rowH) rowH = f.Height;
        }
        return (Math.Max(4, usedW), Math.Max(4, y + rowH), list);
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
        int width,
        int height,
        List<Placement> placements,
        string imageFileName,
        string outputJsonPath)
    {
        var byIndex = placements.OrderBy(p => p.Frame.Index).Select(p => new
        {
            filename = p.Frame.Index.ToString("D4"),
            frame = new { x = p.X, y = p.Y, w = p.Frame.Width, h = p.Frame.Height },
            pivot = new { x = Math.Round(p.Frame.PivotX, 6), y = Math.Round(p.Frame.PivotY, 6) }
        }).ToList();

        var doc = new
        {
            frames = byIndex,
            meta = new
            {
                app = "AstralParty.Toys.SpriteAtlasPacker",
                image = imageFileName,
                size = new { w = width, h = height }
            }
        };

        Directory.CreateDirectory(Path.GetDirectoryName(outputJsonPath)!);
        var json = JsonSerializer.Serialize(doc, new JsonSerializerOptions { WriteIndented = true });
        File.WriteAllText(outputJsonPath, json);
    }
}
