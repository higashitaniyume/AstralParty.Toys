using System.Text;
using AssetsTools.NET;
using AssetsTools.NET.Extra;
using AstralParty.Toys.AssetEngine.Engine;

namespace AstralParty.Toys.AssetEngine.Patchers;

/// <summary>针对 TextAsset <c>m_Script</c> 字节的 <c>from @@@ to</c> 二进制补丁。</summary>
public sealed class BinPatcher : IAssetPatcher
{
    public bool CanHandleExtension(string extension) =>
        extension.Equals(".bin", StringComparison.OrdinalIgnoreCase);

    public IReadOnlyList<GeneratedFollowUpAsset> ApplyPatches(
        AssetsManager manager,
        AssetsFileInstance assetsFile,
        AssetFileInfo assetInfo,
        IReadOnlyList<string> patchFiles,
        int priority,
        EngineSession session)
    {
        var field = manager.GetBaseField(assetsFile, assetInfo);
        if (field is null || field["m_Script"].IsDummy)
            return Array.Empty<GeneratedFollowUpAsset>();

        var bytes = field["m_Script"].AsByteArray ?? Array.Empty<byte>();
        var edits = new List<(int Start, int Length, byte[] Replacement, string Source)>();

        foreach (var src in patchFiles)
        {
            foreach (var rawLine in File.ReadAllLines(src))
            {
                if (!rawLine.Contains("@@@", StringComparison.Ordinal)) continue;
                var parts = rawLine.Trim().Split("@@@", 2);
                var fromBuf = ParseToken(parts[0].Trim());
                var toBuf = ParseToken(parts[1].Trim());
                if (fromBuf.Length == 0) continue;

                int idx = 0;
                while (idx <= bytes.Length)
                {
                    int hit = bytes.AsSpan(idx).IndexOf(fromBuf);
                    if (hit < 0) break;
                    edits.Add((idx + hit, fromBuf.Length, toBuf, src));
                    idx += hit + fromBuf.Length;
                }
            }
        }

        if (edits.Count == 0)
            return Array.Empty<GeneratedFollowUpAsset>();

        edits.Sort((a, b) => a.Start.CompareTo(b.Start));
        var nonOverlapping = new List<(int Start, int Length, byte[] Replacement)>();
        int lastEnd = -1;
        foreach (var e in edits)
        {
            if (e.Start <= lastEnd)
            {
                session.AddDiagnostic(
                    DiagnosticSeverity.Warning,
                    $"二进制补丁存在重叠替换区间，已跳过冲突项。",
                    code: "BIN_PATCH_OVERLAP",
                    sourceFile: e.Source);
                continue;
            }
            nonOverlapping.Add((e.Start, e.Length, e.Replacement));
            lastEnd = e.Start + e.Length - 1;
        }

        int finalLen = bytes.Length + nonOverlapping.Sum(x => x.Replacement.Length - x.Length);
        var result = new byte[finalLen];
        int srcPos = 0;
        int dstPos = 0;
        foreach (var e in nonOverlapping)
        {
            int copyLen = e.Start - srcPos;
            if (copyLen > 0)
            {
                Buffer.BlockCopy(bytes, srcPos, result, dstPos, copyLen);
                dstPos += copyLen;
            }
            Buffer.BlockCopy(e.Replacement, 0, result, dstPos, e.Replacement.Length);
            dstPos += e.Replacement.Length;
            srcPos = e.Start + e.Length;
        }
        int tail = bytes.Length - srcPos;
        if (tail > 0)
            Buffer.BlockCopy(bytes, srcPos, result, dstPos, tail);

        field["m_Script"].AsByteArray = result;
        assetInfo.SetNewData(field);
        return Array.Empty<GeneratedFollowUpAsset>();
    }

    private static byte[] ParseToken(string token)
    {
        if (token.Length >= 2 && token.StartsWith('"') && token.EndsWith('"'))
            return Encoding.UTF8.GetBytes(token[1..^1]);
        if (token.StartsWith("0x", StringComparison.OrdinalIgnoreCase))
            return Convert.FromHexString(token[2..]);
        return Convert.FromBase64String(token);
    }
}
