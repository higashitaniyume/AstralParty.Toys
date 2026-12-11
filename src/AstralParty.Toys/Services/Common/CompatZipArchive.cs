using System.IO.Compression;
using System.Text;

namespace AstralParty.Toys.Services.Common;

/// <summary>
/// 打开玩家提供的 ZIP。部分压缩工具在中文 Windows 上按 GBK 写入条目名且不设置 UTF-8 标志位，
/// .NET 默认把这类名字当作 UTF-8 解码，中文会变成 U+FFFD 乱码；这里先按严格 UTF-8 解码，
/// 遇到非法字节再按 GBK（936）重开一次，保证解压出来的文件名与压缩包内一致。
/// </summary>
internal static class CompatZipArchive
{
    internal static ZipArchive OpenRead(string path)
    {
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
        Encoding[] encodings =
        [
            new UTF8Encoding(false, true),
            Encoding.GetEncoding(936, EncoderFallback.ExceptionFallback, DecoderFallback.ExceptionFallback),
            Encoding.GetEncoding(932, EncoderFallback.ExceptionFallback, DecoderFallback.ExceptionFallback),
            new UTF8Encoding(false, false)
        ];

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
