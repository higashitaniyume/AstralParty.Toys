using System.IO.Compression;
using System.Text;

namespace AstralParty.Toys.Services.Common;

/// <summary>
/// 打开玩家提供的 ZIP。部分压缩工具在中文/日文 Windows 上按本地代码页写入条目名且不设置 UTF-8 标志位，
/// 这里依次按严格 UTF-8、GBK (936)、Shift-JIS (932) 与宽松 UTF-8 尝试解码，兼顾正确文件名与容错。
/// </summary>
internal static class CompatZipArchive
{
    private static readonly Lazy<Encoding[]> FallbackEncodings = new(() =>
    {
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
        return
        [
            new UTF8Encoding(false, true),
            Encoding.GetEncoding(936, EncoderFallback.ExceptionFallback, DecoderFallback.ExceptionFallback),
            Encoding.GetEncoding(932, EncoderFallback.ExceptionFallback, DecoderFallback.ExceptionFallback),
            new UTF8Encoding(false, false)
        ];
    });

    internal static ZipArchive OpenRead(string path)
    {
        var encodings = FallbackEncodings.Value;
        for (var i = 0; i < encodings.Length; i++)
        {
            ZipArchive archive = ZipFile.Open(path, ZipArchiveMode.Read, encodings[i]);
            try
            {
                _ = archive.Entries.Count;
                return archive;
            }
            catch (DecoderFallbackException) when (i < encodings.Length - 1)
            {
                archive.Dispose();
            }
            catch
            {
                archive.Dispose();
                throw;
            }
        }

        throw new InvalidDataException($"无法读取压缩包：{path}");
    }
}
