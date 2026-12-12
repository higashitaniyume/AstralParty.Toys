using System.Text.Json;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using AstralParty.Toys.Services.Skins.ContentPatcher;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

public sealed class SpriteAtlasMemoryTests
{
    private static BitmapSource Image(int w, int h, byte[] pixels)
    {
        var image = BitmapSource.Create(w, h, 96, 96, PixelFormats.Bgra32, null, pixels, w * 4);
        image.Freeze();
        return image;
    }

    [Fact]
    public void AlphaScan_UsesOnlyBoundedScratchAcrossStripBoundaries()
    {
        const int w = 2048, h = 1025;
        var pixels = new byte[w * h * 4];
        pixels[2] = 200; // 完全透明，RGB 不应计入边界。
        pixels[(15 * w + 10) * 4 + 3] = 1;
        pixels[(16 * w + w - 1) * 4 + 3] = 128;
        pixels[((h - 1) * w + 8) * 4 + 3] = 255;
        var bitmap = Image(w, h, pixels);
        var expected = new Int32Rect(8, 15, w - 8, h - 15);
        Assert.Equal(expected, SpriteAtlasPacker.OpaqueBounds(bitmap));
        long start = GC.GetAllocatedBytesForCurrentThread();
        var actual = SpriteAtlasPacker.OpaqueBounds(bitmap);
        long allocated = GC.GetAllocatedBytesForCurrentThread() - start;
        Assert.Equal(expected, actual);
        Assert.True(allocated < pixels.Length / 4, $"扫描分配了 {allocated:N0} 字节");
        Assert.True(SpriteAtlasPacker.OpaqueBounds(Image(2, 2, new byte[16])).IsEmpty);
    }

    [Fact]
    public void CopyRegion_PreservesEveryChannelAndSurroundingPixels()
    {
        const int w = 501, h = 222;
        var source = new byte[w * h * 4];
        new Random(23).NextBytes(source);
        var image = Image(w, h, source);
        var crop = new Int32Rect(3, 4, 433, 210);
        const int destW = 456, destH = 239, dx = 11, dy = 21;
        var destination = new WriteableBitmap(destW, destH, 96, 96, PixelFormats.Bgra32, null);
        byte[] expected = new byte[destW * destH * 4];
        Array.Fill(expected, (byte)77);
        destination.WritePixels(new Int32Rect(0, 0, destW, destH), expected, destW * 4, 0);
        for (int row = 0; row < crop.Height; row++)
            Buffer.BlockCopy(source, ((crop.Y + row) * w + crop.X) * 4,
                expected, ((dy + row) * destW + dx) * 4, crop.Width * 4);

        SpriteAtlasPacker.CopyRegion(image, crop, destination, dx, dy);
        var actual = new byte[expected.Length];
        destination.CopyPixels(actual, destW * 4, 0);
        Assert.True(expected.AsSpan().SequenceEqual(actual));
    }

    [Fact]
    public void FilePacking_PreservesOldPngBytesPivotsAndTransparentGaps()
    {
        using var box = new TestSandbox("atlas-bgra");
        const int w = 512, h = 350;
        var pixels = new byte[w * h * 4];
        for (int y = 11; y < 189; y++)
            for (int x = 33; x < 218; x++)
            {
                int pos = (y * w + x) * 4;
                pixels[pos] = (byte)x;
                pixels[pos + 1] = (byte)y;
                pixels[pos + 2] = 90;
                pixels[pos + 3] = (byte)(1 + x % 255);
            }
        var file = box.WriteFile("frame.png", Encode(Image(w, h, pixels)));
        var empty = box.WriteFile("empty.png", Encode(Image(3, 3, new byte[36])));
        var png = box.Combine("out.png");
        var json = box.Combine("out.json");
        var pack = SpriteAtlasPacker.PackFromFiles([new(file, 0.25, 0.8), new(empty)], png, json);
        using var doc = JsonDocument.Parse(File.ReadAllBytes(json));
        var frames = doc.RootElement.GetProperty("frames");
        Assert.Equal(2, frames.GetArrayLength());
        var rect = frames[0].GetProperty("frame");
        Assert.Equal(185, rect.GetProperty("w").GetInt32());
        Assert.Equal(178, rect.GetProperty("h").GetInt32());
        var pivot = frames[0].GetProperty("pivot");
        Assert.Equal(Math.Round((0.25 * w - 33) / 185, 6), pivot.GetProperty("x").GetDouble());
        Assert.Equal(Math.Round((0.8 * h - (h - 189)) / 178, 6), pivot.GetProperty("y").GetDouble());
        Assert.Equal(2, frames[1].GetProperty("frame").GetProperty("w").GetInt32());
        Assert.Equal(0.5, frames[1].GetProperty("pivot").GetProperty("x").GetDouble());

        // 用旧路径的整图缓冲作对照，包括空白边距和全透明帧。
        var expectedBytes = new byte[pack.Width * pack.Height * 4];
        var image = SpriteAtlasPacker.DecodeImage(file);
        if (image.Format != PixelFormats.Bgra32) image = new FormatConvertedBitmap(image, PixelFormats.Bgra32, null, 0);
        var cropped = new CroppedBitmap(image, new Int32Rect(33, 11, 185, 178));
        var src = new byte[185 * 178 * 4];
        cropped.CopyPixels(src, 185 * 4, 0);
        for (int row = 0; row < 178; row++)
            Buffer.BlockCopy(src, row * 185 * 4, expectedBytes, row * pack.Width * 4, 185 * 4);
        var expected = new WriteableBitmap(pack.Width, pack.Height, 96, 96, PixelFormats.Bgra32, null);
        expected.WritePixels(new Int32Rect(0, 0, pack.Width, pack.Height), expectedBytes, pack.Width * 4, 0);
        Assert.Equal(Encode(expected), File.ReadAllBytes(png));
    }

    private static byte[] Encode(BitmapSource image)
    {
        using var stream = new MemoryStream();
        var encoder = new PngBitmapEncoder { Interlace = PngInterlaceOption.Off };
        encoder.Frames.Add(BitmapFrame.Create(image));
        encoder.Save(stream);
        return stream.ToArray();
    }
}
