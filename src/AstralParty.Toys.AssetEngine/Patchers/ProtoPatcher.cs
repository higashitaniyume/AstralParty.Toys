using System.Text;
using AssetsTools.NET;
using AssetsTools.NET.Extra;
using AstralParty.Toys.AssetEngine.Engine;

namespace AstralParty.Toys.AssetEngine.Patchers;

/// <summary>针对 TextAsset 内 Protobuf 二进制的字段路径补丁（<c>.proto</c>）。</summary>
public sealed class ProtoPatcher : IAssetPatcher
{
    public bool CanHandleExtension(string extension) =>
        extension.Equals(".proto", StringComparison.OrdinalIgnoreCase);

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

        var data = field["m_Script"].AsByteArray ?? Array.Empty<byte>();
        bool anyApplied = false;
        var current = data;

        foreach (var src in patchFiles)
        {
            var (patched, applied) = ApplyPatchLines(current, File.ReadAllLines(src), session, src);
            if (applied)
            {
                current = patched;
                anyApplied = true;
            }
        }

        if (anyApplied)
        {
            field["m_Script"].AsByteArray = current;
            assetInfo.SetNewData(field);
        }

        return Array.Empty<GeneratedFollowUpAsset>();
    }

    internal static (byte[] Data, bool AnyApplied) ApplyPatchLines(
        byte[] data,
        IEnumerable<string> lines,
        EngineSession session,
        string? sourceFile = null)
    {
        var proto = new WireMessage(data);
        bool anyApplied = false;

        foreach (var rawLine in lines)
        {
            var trimmed = rawLine.Trim();
            if (trimmed.Length == 0
                || trimmed.StartsWith('#')
                || trimmed.StartsWith("//", StringComparison.Ordinal)
                || !trimmed.Contains('=', StringComparison.Ordinal))
                continue;
            var parts = trimmed.Split('=', 2);
            var pathExpr = parts[0].Trim();
            var valueExpr = parts[1].Trim();

            bool isAdd = false;
            int toAddId = -1;
            int lastPath = -1;
            if (pathExpr.EndsWith('*'))
            {
                isAdd = true;
                pathExpr = pathExpr[..^1];
                if (pathExpr.EndsWith("[]", StringComparison.Ordinal))
                {
                    pathExpr = pathExpr[..^2];
                    var lastSeg = pathExpr[(pathExpr.LastIndexOf('.') + 1)..];
                    if (!int.TryParse(lastSeg, out lastPath))
                        continue;
                }
                else if (pathExpr.EndsWith(']'))
                {
                    session.AddDiagnostic(
                        DiagnosticSeverity.Warning,
                        $"Protobuf 补丁语法不支持：{pathExpr}",
                        code: "PROTO_PATCH_SYNTAX",
                        sourceFile: sourceFile);
                    continue;
                }
                else
                {
                    var dot = pathExpr.LastIndexOf('.');
                    if (dot < 0 || !int.TryParse(pathExpr[(dot + 1)..], out toAddId))
                        continue;
                    pathExpr = pathExpr[..dot];
                }
            }

            try
            {
                var query = proto.Query(pathExpr);
                if (query.Count != 1)
                {
                    session.AddDiagnostic(
                        DiagnosticSeverity.Warning,
                        $"Protobuf 补丁 {pathExpr} 命中 {query.Count} 个节点，已跳过。",
                        code: "PROTO_PATCH_AMBIGUOUS",
                        sourceFile: sourceFile);
                    continue;
                }

                var targetNode = query[0];
                byte[] valueBytes = valueExpr.StartsWith("##", StringComparison.Ordinal)
                    ? Convert.FromBase64String(valueExpr[2..])
                    : valueExpr.StartsWith("0x", StringComparison.OrdinalIgnoreCase)
                        ? Convert.FromHexString(valueExpr[2..])
                        : Encoding.UTF8.GetBytes(valueExpr);

                if (!isAdd)
                {
                    targetNode.Replace(new WireMessage(valueBytes, targetNode.Path, targetNode.Parent));
                    anyApplied = true;
                }
                else if (targetNode is WireMessage rm)
                {
                    if (lastPath != -1 && rm.Parent is WireMessage parentMsg)
                    {
                        if (!parentMsg.Sub.TryGetValue(lastPath, out var list))
                        {
                            list = new List<WireNode>();
                            parentMsg.Sub[lastPath] = list;
                        }
                        list.Add(new WireMessage(valueBytes, $"{parentMsg.Path}.{lastPath}.{list.Count}", rm.Parent));
                        rm.Parent.MarkChildReplaced();
                        anyApplied = true;
                    }
                    else if (toAddId != -1)
                    {
                        if (!rm.Sub.TryGetValue(toAddId, out var list))
                        {
                            list = new List<WireNode>();
                            rm.Sub[toAddId] = list;
                        }
                        list.Add(new WireMessage(valueBytes, $"{rm.Path}.{toAddId}.{list.Count}", rm));
                        rm.MarkChildReplaced();
                        anyApplied = true;
                    }
                }
            }
            catch (Exception ex)
            {
                session.AddDiagnostic(
                    DiagnosticSeverity.Warning,
                    $"Protobuf 补丁 {pathExpr} 应用失败：{ex.Message}",
                    code: "PROTO_PATCH_ERROR",
                    sourceFile: sourceFile);
            }
        }

        return (anyApplied ? proto.GetBytes() : data, anyApplied);
    }

    private enum WireType
    {
        VarInt = 0,
        I64 = 1,
        Len = 2,
        SGroup = 3,
        EGroup = 4,
        I32 = 5
    }

    private abstract class WireNode
    {
        protected byte[] Buffer { get; }
        public WireType Type { get; }
        public string Path { get; }
        public WireNode? Parent { get; }
        private byte[]? _cached;
        private WireNode? _replacedBy;
        protected bool HasModifiedChild;

        protected WireNode(byte[] buffer, WireType type, string path, WireNode? parent)
        {
            Buffer = buffer;
            Type = type;
            Path = path;
            Parent = parent;
        }

        public byte[] GetBytes() => _cached ??= (_replacedBy ?? this).Serialize();

        public void Replace(WireNode replacement)
        {
            _replacedBy = replacement;
            MarkChildReplaced();
        }

        public void MarkChildReplaced()
        {
            _cached = null;
            HasModifiedChild = true;
            Parent?.MarkChildReplaced();
        }

        public abstract byte[] Serialize();
    }

    private sealed class WireFixed : WireNode
    {
        public WireFixed(byte[] buffer, WireType type, string path, WireNode? parent)
            : base(buffer, type, path, parent) { }

        public override byte[] Serialize() => Buffer;
    }

    private sealed class WireVarInt : WireNode
    {
        private readonly ulong _value;

        public WireVarInt(byte[] buffer, string path, WireNode? parent, ulong value)
            : base(buffer, WireType.VarInt, path, parent) => _value = value;

        public override byte[] Serialize()
        {
            var list = new List<byte>();
            ulong v = _value;
            do
            {
                byte b = (byte)(v & 0x7F);
                v >>= 7;
                if (v != 0) b |= 0x80;
                list.Add(b);
            } while (v != 0);
            return list.ToArray();
        }
    }

    private sealed class WireMessage : WireNode
    {
        private int _offset;
        private Dictionary<int, List<WireNode>>? _sub;

        public WireMessage(byte[] buffer, string path = "0", WireNode? parent = null)
            : base(buffer, WireType.Len, path, parent) { }

        public Dictionary<int, List<WireNode>> Sub => _sub ??= ParseSub();

        private Dictionary<int, List<WireNode>> ParseSub()
        {
            var sub = new Dictionary<int, List<WireNode>>();
            _offset = 0;
            try
            {
                while (_offset < Buffer.Length)
                {
                    ulong key = ReadVarInt();
                    int type = (int)(key & 7);
                    int index = (int)(key >> 3);
                    if (!sub.TryGetValue(index, out var list))
                    {
                        list = new List<WireNode>();
                        sub[index] = list;
                    }

                    switch ((WireType)type)
                    {
                        case WireType.VarInt:
                        {
                            int start = _offset;
                            ulong val = ReadVarInt();
                            list.Add(new WireVarInt(Buffer[start.._offset], $"{Path}.{index}.{list.Count}", this, val));
                            break;
                        }
                        case WireType.Len:
                        {
                            int len = (int)ReadVarInt();
                            var slice = Buffer[_offset..(_offset + len)];
                            _offset += len;
                            list.Add(new WireMessage(slice, $"{Path}.{index}.{list.Count}", this));
                            break;
                        }
                        case WireType.I64:
                        {
                            var slice = Buffer[_offset..(_offset + 8)];
                            _offset += 8;
                            list.Add(new WireFixed(slice, WireType.I64, $"{Path}.{index}.{list.Count}", this));
                            break;
                        }
                        case WireType.I32:
                        {
                            var slice = Buffer[_offset..(_offset + 4)];
                            _offset += 4;
                            list.Add(new WireFixed(slice, WireType.I32, $"{Path}.{index}.{list.Count}", this));
                            break;
                        }
                        case WireType.SGroup:
                        {
                            int start = _offset;
                            while (true)
                            {
                                ulong t = ReadVarInt();
                                if ((int)(t & 7) == (int)WireType.EGroup) break;
                            }
                            list.Add(new WireMessage(Buffer[start.._offset], $"{Path}.{index}.{list.Count}", this));
                            break;
                        }
                    }
                }
            }
            catch
            {
                // 非复合消息字节时安全回退
            }
            return sub;
        }

        public override byte[] Serialize()
        {
            if (!HasModifiedChild) return Buffer;
            var stream = new List<byte>();
            foreach (var fieldNum in Sub.Keys.OrderBy(k => k))
            {
                foreach (var val in Sub[fieldNum])
                {
                    WriteVarInt(stream, (uint)((fieldNum << 3) | (int)val.Type));
                    if (val is WireMessage msg)
                    {
                        var subBytes = msg.GetBytes();
                        WriteVarInt(stream, (ulong)subBytes.Length);
                        stream.AddRange(subBytes);
                    }
                    else
                    {
                        stream.AddRange(val.GetBytes());
                    }
                }
            }
            return stream.ToArray();
        }

        public List<WireNode> Query(string q)
        {
            string rawPath = q.Split(':')[0];
            if (!rawPath.StartsWith(Path, StringComparison.Ordinal))
                rawPath = $"{Path}.{rawPath}";

            string rel = rawPath[(Path.Length + 1)..];
            var indices = TransformPath(rel.Split('.'));
            string targetPath = "0." + string.Join('.', indices);

            List<object> current = new() { this };
            foreach (var idxStr in indices)
            {
                int idx = int.Parse(idxStr);
                var next = new List<object>();
                foreach (var item in current)
                {
                    if (item is WireMessage msg && msg.Sub.TryGetValue(idx, out var list))
                        next.Add(list);
                    else if (item is WireNode node && node.Path == targetPath)
                        next.Add(item);
                    else if (item is List<WireNode> l && idx < l.Count)
                        next.Add(l[idx]);
                }
                current = next;
            }

            return current.OfType<WireNode>().Where(n => n.Path == targetPath).ToList();
        }

        private static List<string> TransformPath(string[] segments)
        {
            var res = new List<string>();
            foreach (var seg in segments)
            {
                var s = seg.Trim();
                if (s.Contains('[') && s.EndsWith(']'))
                {
                    var p = s[..^1].Split('[', 2);
                    res.Add(p[0].Trim());
                    res.Add(p[1].Trim());
                }
                else
                {
                    res.Add(s);
                    res.Add("0");
                }
            }
            return res;
        }

        private ulong ReadVarInt()
        {
            ulong result = 0;
            int shift = 0;
            byte b;
            do
            {
                if (_offset >= Buffer.Length) throw new InvalidOperationException("Protobuf varint buffer overflow.");
                b = Buffer[_offset++];
                result |= (ulong)(b & 0x7F) << shift;
                shift += 7;
            } while ((b & 0x80) != 0);
            return result;
        }

        private static void WriteVarInt(List<byte> stream, ulong value)
        {
            do
            {
                byte b = (byte)(value & 0x7F);
                value >>= 7;
                if (value != 0) b |= 0x80;
                stream.Add(b);
            } while (value != 0);
        }
    }
}
