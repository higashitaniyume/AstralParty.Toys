#nullable enable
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

        var inputs = new List<SpriteBitmapInput>(frames.Count);
        for (int i = 0; i < frames.Count; i++)
        {
            var input = frames[i];
            if (!File.Exists(input.SourceFilePath))
                throw new FileNotFoundException("找不到动画帧文件: " + input.SourceFilePath, input.SourceFilePath);

            inputs.Add(new SpriteBitmapInput(DecodeImage(input.SourceFilePath), input.PivotX, input.PivotY, Trim: true));
        }

        return PackFromBitmaps(inputs, outputPngPath, outputAtlasJsonPath, maxWidth);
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

        var (atlasW, atlasH, placements) = ArrangeShelf(trimmed, maxWidth);
        RenderAtlasPng(atlasW, atlasH, placements, outputPngPath);
        WriteAtlasJson(atlasW, atlasH, placements, Path.GetFileName(outputPngPath), outputAtlasJsonPath);

        long pngBytes = new FileInfo(outputPngPath).Length;
        return new AtlasPackResult(atlasW, atlasH, frames.Count, pngBytes, atlasW > 4096 || atlasH > 4096);
    }

    private static TrimmedFrame PrepareFrame(int index, BitmapSource src, double pivotX, double pivotY, bool trim)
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

        int stride = w * 4;
        var pixels = new byte[h * stride];
        src.CopyPixels(pixels, stride, 0);

        int minX = w, minY = h, maxX = -1, maxY = -1;
        for (int y = 0; y < h; y++)
        {
            int row = y * stride;
            for (int x = 0; x < w; x++)
            {
                if (pixels[row + x * 4 + 3] == 0) continue;
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }

        if (maxX < minX || maxY < minY)
        {
            var blank = BitmapSource.Create(2, 2, 96, 96, PixelFormats.Bgra32, null, new byte[16], 8);
            blank.Freeze();
            return new TrimmedFrame(index, blank, 2, 2, 0.5, 0.5);
        }

        int cw = maxX - minX + 1;
        int ch = maxY - minY + 1;
        BitmapSource cropped = (cw == w && ch == h)
            ? src
            : new CroppedBitmap(src, new Int32Rect(minX, minY, cw, ch));
        if (!cropped.IsFrozen) cropped.Freeze();

        int lower = maxY + 1;
        double trimmedPx = ((pivotX * w) - minX) / cw;
        double trimmedPy = ((pivotY * h) - (h - lower)) / ch;
        return new TrimmedFrame(index, cropped, cw, ch, trimmedPx, trimmedPy);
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
        int atlasStride = width * 4;
        var canvas = new byte[height * atlasStride];

        foreach (var p in placements)
        {
            int fw = p.Frame.Width;
            int fh = p.Frame.Height;
            int fStride = fw * 4;
            var buf = new byte[fh * fStride];
            p.Frame.Image.CopyPixels(buf, fStride, 0);

            for (int row = 0; row < fh; row++)
            {
                int srcOff = row * fStride;
                int dstOff = (p.Y + row) * atlasStride + p.X * 4;
                Buffer.BlockCopy(buf, srcOff, canvas, dstOff, fStride);
            }
        }

        wb.WritePixels(new Int32Rect(0, 0, width, height), canvas, atlasStride, 0);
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
