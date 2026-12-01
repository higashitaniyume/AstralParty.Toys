using System.Buffers.Binary;
using System.Text;
using AssetsTools.NET;
using AssetsTools.NET.Extra;
using AstralParty.Toys.AssetEngine.Engine;

namespace AstralParty.Toys.AssetEngine.Patchers;

/// <summary>FairyGUI UI 包合并补丁（<c>.fgui</c>），同步产出需注册的图集贴图。</summary>
public sealed class FguiPatcher : IAssetPatcher
{
    public bool CanHandleExtension(string extension) =>
        extension.Equals(".fgui", StringComparison.OrdinalIgnoreCase);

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

        var data = field["m_Script"].AsByteArray;
        if (data is null || data.Length == 0)
            return Array.Empty<GeneratedFollowUpAsset>();

        var pkg = new FairyGuiPackage(data);
        var followUps = new List<GeneratedFollowUpAsset>();
        bool anyApplied = false;

        foreach (var src in patchFiles)
        {
            var baseDir = Path.GetDirectoryName(src) ?? "";
            var incoming = new FairyGuiPackage(File.ReadAllBytes(src));
            pkg.Merge(incoming);
            anyApplied = true;

            foreach (var item in incoming.Items)
            {
                if (item.Type != GuiItemType.Atlas) continue;
                var atlasFile = Path.Combine(baseDir, $"{incoming.PkgName}_{item.OriginalPath}");
                var targetAssetName = $"{pkg.PkgName}_{Path.GetFileNameWithoutExtension(item.Path)}";
                if (!File.Exists(atlasFile))
                {
                    session.AddDiagnostic(
                        DiagnosticSeverity.Warning,
                        $"FGUI 依赖图集未找到：{Path.GetFileName(atlasFile)}",
                        code: "FGUI_MISSING_ATLAS",
                        sourceFile: src);
                }
                else
                {
                    followUps.Add(new GeneratedFollowUpAsset(targetAssetName, "Common_atlas0", atlasFile, priority));
                }
            }
        }

        if (anyApplied)
        {
            field["m_Script"].AsByteArray = pkg.GetBytes();
            assetInfo.SetNewData(field);
        }

        return followUps;
    }

    private enum GuiItemType : byte
    {
        Image = 0,
        MovieClip = 1,
        Sound = 2,
        Component = 3,
        Atlas = 4,
        Font = 5,
        Misc = 7
    }

    private sealed class BigEndianReader : IDisposable
    {
        public Stream BaseStream { get; }

        public BigEndianReader(Stream stream) => BaseStream = stream;

        public byte ReadByte()
        {
            int b = BaseStream.ReadByte();
            if (b < 0) throw new EndOfStreamException();
            return (byte)b;
        }

        public bool ReadBoolean() => ReadByte() != 0;

        public byte[] ReadBytes(int count)
        {
            var buf = new byte[count];
            int off = 0;
            while (off < count)
            {
                int n = BaseStream.Read(buf, off, count - off);
                if (n == 0) throw new EndOfStreamException();
                off += n;
            }
            return buf;
        }

        public short ReadInt16() { Span<byte> b = stackalloc byte[2]; BaseStream.ReadExactly(b); return BinaryPrimitives.ReadInt16BigEndian(b); }
        public ushort ReadUInt16() { Span<byte> b = stackalloc byte[2]; BaseStream.ReadExactly(b); return BinaryPrimitives.ReadUInt16BigEndian(b); }
        public int ReadInt32() { Span<byte> b = stackalloc byte[4]; BaseStream.ReadExactly(b); return BinaryPrimitives.ReadInt32BigEndian(b); }
        public uint ReadUInt32() { Span<byte> b = stackalloc byte[4]; BaseStream.ReadExactly(b); return BinaryPrimitives.ReadUInt32BigEndian(b); }

        public void Dispose() { }
    }

    private sealed class BigEndianWriter : IDisposable
    {
        public Stream BaseStream { get; }

        public BigEndianWriter(Stream stream) => BaseStream = stream;

        public void Write(byte value) => BaseStream.WriteByte(value);
        public void Write(bool value) => BaseStream.WriteByte(value ? (byte)1 : (byte)0);
        public void Write(ReadOnlySpan<byte> buf) => BaseStream.Write(buf);
        public void Write(short v) { Span<byte> b = stackalloc byte[2]; BinaryPrimitives.WriteInt16BigEndian(b, v); BaseStream.Write(b); }
        public void Write(ushort v) { Span<byte> b = stackalloc byte[2]; BinaryPrimitives.WriteUInt16BigEndian(b, v); BaseStream.Write(b); }
        public void Write(int v) { Span<byte> b = stackalloc byte[4]; BinaryPrimitives.WriteInt32BigEndian(b, v); BaseStream.Write(b); }
        public void Write(uint v) { Span<byte> b = stackalloc byte[4]; BinaryPrimitives.WriteUInt32BigEndian(b, v); BaseStream.Write(b); }

        public void Dispose() { }
    }

    private sealed class GuiItem
    {
        public GuiItemType Type { get; }
        public string? Id { get; private set; }
        public string? File { get; private set; }
        public string? Path { get; private set; }
        public string? OriginalPath { get; }
        public string? Name { get; }
        private readonly byte[] _raw;
        private ushort _stIdx;
        private ushort _fileIdx;
        private ushort _nameIdx;
        private ushort _pathIdx;
        private readonly int _len;

        public GuiItem(BigEndianReader reader, int len, List<string> st)
        {
            _len = len;
            long start = reader.BaseStream.Position;
            Type = (GuiItemType)reader.ReadByte();
            _stIdx = reader.ReadUInt16();
            Id = FairyGuiPackage.GetStringTable(st, _stIdx);
            _nameIdx = reader.ReadUInt16();
            Name = FairyGuiPackage.GetStringTable(st, _nameIdx);
            _fileIdx = reader.ReadUInt16();
            File = FairyGuiPackage.GetStringTable(st, _fileIdx);
            _pathIdx = reader.ReadUInt16();
            Path = FairyGuiPackage.GetStringTable(st, _pathIdx);
            OriginalPath = Path;
            reader.BaseStream.Position = start;
            _raw = reader.ReadBytes(len);
        }

        public void TransferStringTable(List<string> stringTables, List<string> old)
        {
            _nameIdx = FairyGuiPackage.GetOrAddStringTable(stringTables, Name);
            if (Type != GuiItemType.MovieClip) return;

            Span<byte> buf = stackalloc byte[2];
            using var s = new MemoryStream(_raw);
            using var r = new BigEndianReader(s);
            FairyGuiPackage.SeekBlock(r, 23, 1);
            short count = r.ReadInt16();
            for (int i = 0; i < count; i++)
            {
                short itemLen = r.ReadInt16();
                long sp = r.BaseStream.Position;
                r.BaseStream.Position += 20;
                int wp = (int)r.BaseStream.Position;
                ushort id = r.ReadUInt16();
                BinaryPrimitives.WriteUInt16BigEndian(buf, FairyGuiPackage.TransferStringTableId(old, stringTables, id));
                _raw[wp] = buf[0];
                _raw[wp + 1] = buf[1];
                r.BaseStream.Position = sp + itemLen;
            }
        }

        public void PrefixIdAndAddSt(int prefixId, List<string> stringTables)
        {
            string prefix = Type == GuiItemType.Atlas ? $"p{prefixId}_" : "";
            Id = prefix + Id;
            _stIdx = FairyGuiPackage.GetOrAddStringTable(stringTables, Id);
            if (File is not null)
            {
                File = prefix + File;
                _fileIdx = FairyGuiPackage.GetOrAddStringTable(stringTables, File);
            }
            Path = prefix + Path;
            _pathIdx = FairyGuiPackage.GetOrAddStringTable(stringTables, Path);
        }

        public void Write(BigEndianWriter writer)
        {
            writer.Write(_len);
            writer.Write((byte)Type);
            writer.Write(_stIdx);
            writer.Write(_nameIdx);
            writer.Write(_fileIdx);
            writer.Write(_pathIdx);
            writer.Write(_raw.AsSpan(9));
        }
    }

    private sealed class GuiSprite
    {
        private ushort _stIdx;
        private ushort _fileIdx;
        public string? Id { get; }
        public string? Atlas { get; private set; }
        private readonly byte[] _raw;
        private readonly int _len;

        public GuiSprite(BigEndianReader reader, int len, List<string> st)
        {
            _len = len;
            long start = reader.BaseStream.Position;
            _stIdx = reader.ReadUInt16();
            Id = FairyGuiPackage.GetStringTable(st, _stIdx);
            _fileIdx = reader.ReadUInt16();
            Atlas = FairyGuiPackage.GetStringTable(st, _fileIdx);
            reader.BaseStream.Position = start;
            _raw = reader.ReadBytes(len);
        }

        public void TransferStringTables(List<string> stringTables)
        {
            if (Id is not null)
                _stIdx = FairyGuiPackage.GetOrAddStringTable(stringTables, Id);
        }

        public void PrefixIdAndAddSt(int prefixId, List<string> stringTables)
        {
            if (Atlas is not null)
            {
                Atlas = $"p{prefixId}_{Atlas}";
                _fileIdx = FairyGuiPackage.GetOrAddStringTable(stringTables, Atlas);
            }
        }

        public void Write(BigEndianWriter writer)
        {
            writer.Write((ushort)_len);
            writer.Write(_stIdx);
            writer.Write(_fileIdx);
            writer.Write(_raw.AsSpan(4));
        }
    }

    private sealed class FairyGuiPackage
    {
        private readonly int _version;
        public string PkgId { get; }
        public string PkgName { get; }
        private readonly List<string> _stringTables = new();
        private readonly List<(ushort, ushort)> _deps = new();
        public List<GuiItem> Items { get; } = new();
        public List<GuiSprite> Sprites { get; } = new();
        private readonly List<byte[]> _phtd = new();
        private int _atlasCounter;
        private readonly byte[] _res1;

        public FairyGuiPackage(byte[] data)
        {
            using var s = new MemoryStream(data);
            using var reader = new BigEndianReader(s);
            reader.ReadUInt32();
            _version = reader.ReadInt32();
            reader.ReadBoolean();
            PkgId = ReadUShortString(reader);
            PkgName = ReadUShortString(reader);
            _res1 = reader.ReadBytes(20);

            long indexPos = reader.BaseStream.Position;
            SeekBlock(reader, indexPos, 4);
            int stCount = reader.ReadInt32();
            for (int i = 0; i < stCount; i++) _stringTables.Add(ReadUShortString(reader));

            SeekBlock(reader, indexPos, 0);
            int depCnt = reader.ReadInt16();
            for (int i = 0; i < depCnt; i++) _deps.Add((reader.ReadUInt16(), reader.ReadUInt16()));

            SeekBlock(reader, indexPos, 1);
            int itemCnt = reader.ReadUInt16();
            for (int i = 0; i < itemCnt; i++) Items.Add(new GuiItem(reader, reader.ReadInt32(), _stringTables));

            SeekBlock(reader, indexPos, 2);
            int spriteCnt = reader.ReadInt16();
            for (int i = 0; i < spriteCnt; i++) Sprites.Add(new GuiSprite(reader, reader.ReadUInt16(), _stringTables));

            if (SeekBlock(reader, indexPos, 3))
            {
                int phtdCnt = reader.ReadUInt16();
                for (int i = 0; i < phtdCnt; i++) _phtd.Add(reader.ReadBytes(reader.ReadInt32()));
            }
        }

        public void Merge(FairyGuiPackage target)
        {
            _atlasCounter++;
            foreach (var item in target.Items)
            {
                item.PrefixIdAndAddSt(_atlasCounter, _stringTables);
                int found = Items.FindIndex(x => x.Id == item.Id);
                if (found < 0) Items.Add(item);
                else Items[found] = item;
                item.TransferStringTable(_stringTables, target._stringTables);
            }

            foreach (var sprite in target.Sprites)
            {
                sprite.PrefixIdAndAddSt(_atlasCounter, _stringTables);
                int found = Sprites.FindIndex(x => x.Id == sprite.Id);
                if (found < 0) Sprites.Add(sprite);
                else Sprites[found] = sprite;
                sprite.TransferStringTables(_stringTables);
            }
        }

        public byte[] GetBytes()
        {
            using var ms = new MemoryStream();
            using var writer = new BigEndianWriter(ms);
            writer.Write(0x46475549u);
            writer.Write(_version);
            writer.Write(false);
            WriteUShortString(writer, PkgId);
            WriteUShortString(writer, PkgName);
            writer.Write(_res1);

            long indexPos = writer.BaseStream.Position;
            const int segCount = 5;
            writer.Write((byte)segCount);
            for (int i = 0; i < segCount; i++)
            {
                writer.Write((byte)0);
                writer.Write(0u);
            }

            var offsets = new long[segCount];
            offsets[0] = writer.BaseStream.Position - indexPos;
            writer.Write((short)_deps.Count);
            foreach (var (a, b) in _deps) { writer.Write(a); writer.Write(b); }
            writer.Write((short)0);

            offsets[1] = writer.BaseStream.Position - indexPos;
            writer.Write((ushort)Items.Count);
            foreach (var item in Items) item.Write(writer);

            offsets[2] = writer.BaseStream.Position - indexPos;
            writer.Write((short)Sprites.Count);
            foreach (var sp in Sprites) sp.Write(writer);

            offsets[3] = writer.BaseStream.Position - indexPos;
            writer.Write((ushort)_phtd.Count);
            foreach (var p in _phtd) { writer.Write(p.Length); writer.Write(p); }

            offsets[4] = writer.BaseStream.Position - indexPos;
            writer.Write(_stringTables.Count);
            foreach (var s in _stringTables) WriteUShortString(writer, s);

            writer.BaseStream.Position = indexPos;
            writer.Write((byte)segCount);
            writer.Write(false);
            for (int i = 0; i < segCount; i++) writer.Write((uint)offsets[i]);
            return ms.ToArray();
        }

        public static bool SeekBlock(BigEndianReader reader, long indexPos, int blockIndex)
        {
            long saved = reader.BaseStream.Position;
            reader.BaseStream.Position = indexPos;
            byte segCount = reader.ReadByte();
            if (blockIndex >= segCount) { reader.BaseStream.Position = saved; return false; }
            bool useShort = reader.ReadByte() == 1;
            reader.BaseStream.Position += (useShort ? 2 : 4) * blockIndex;
            uint rel = useShort ? reader.ReadUInt16() : reader.ReadUInt32();
            if (rel == 0) { reader.BaseStream.Position = saved; return false; }
            reader.BaseStream.Position = indexPos + rel;
            return true;
        }

        private static string ReadUShortString(BigEndianReader r) => Encoding.UTF8.GetString(r.ReadBytes(r.ReadUInt16()));
        private static void WriteUShortString(BigEndianWriter w, string s)
        {
            var bytes = Encoding.UTF8.GetBytes(s);
            w.Write((ushort)bytes.Length);
            w.Write(bytes);
        }

        public static string? GetStringTable(List<string> st, ushort id) => id == 65534 ? null : id == 65533 ? "" : st[id];
        public static ushort GetOrAddStringTable(List<string> st, string? s)
        {
            if (s is null) return 65534;
            if (s.Length == 0) return 65533;
            int idx = st.IndexOf(s);
            if (idx < 0) { idx = st.Count; st.Add(s); }
            return (ushort)idx;
        }
        public static ushort TransferStringTableId(List<string> prev, List<string> next, ushort id) =>
            GetOrAddStringTable(next, GetStringTable(prev, id));
    }
}
