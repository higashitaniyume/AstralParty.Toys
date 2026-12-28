using System.Text;
using AssetsTools.NET;
using AssetsTools.NET.Extra;
using AstralParty.Toys.AssetEngine.Engine;

namespace AstralParty.Toys.AssetEngine.Patchers;

/// <summary>Wwise SoundBank (<c>.bnk</c>) 按事件名替换音频段，同时支持多 Bundle 合并时的音频事件去重合并。</summary>
public sealed class WwisePatcher : IAssetPatcher
{
    public bool CanHandleExtension(string extension) =>
        extension.Equals(".bnk", StringComparison.OrdinalIgnoreCase);

    public IReadOnlyList<GeneratedFollowUpAsset> ApplyPatches(
        AssetsManager manager,
        AssetsFileInstance assetsFile,
        AssetFileInfo assetInfo,
        IReadOnlyList<string> patchFiles,
        int priority,
        EngineSession session)
    {
        var field = manager.GetBaseField(assetsFile, assetInfo);
        if (field is null || field["RawData.Array"].IsDummy || field["eventNames.Array"].IsDummy)
            return Array.Empty<GeneratedFollowUpAsset>();

        var eventNames = field["eventNames.Array"].Children.Select(c => c.AsString ?? "").ToArray();
        var rawData = field["RawData.Array"].AsByteArray ?? Array.Empty<byte>();
        var bnk = new WwiseBankCodec(rawData, eventNames);
        bool any = false;

        foreach (var src in patchFiles)
        {
            var baseName = Path.GetFileNameWithoutExtension(src);
            if (baseName.EndsWith(".patch", StringComparison.OrdinalIgnoreCase))
                baseName = baseName[..^".patch".Length];

            var segments = (baseName + "@@@").Split('@');
            var targetEvent = segments.Length > 3 ? segments[3].Trim() : "";
            if (targetEvent.Length == 0)
            {
                session.AddDiagnostic(
                    DiagnosticSeverity.Warning,
                    "Wwise BankPatch 未指定 eventName，将覆盖 bank 内全部声音。",
                    code: "WWISE_EMPTY_EVENT",
                    sourceFile: src);
            }

            var replacement = File.ReadAllBytes(src);
            foreach (var item in bnk.Items)
            {
                if (targetEvent.Length > 0 && !item.EventNames.Contains(targetEvent)) continue;
                if (item.Modified)
                {
                    session.AddDiagnostic(
                        DiagnosticSeverity.Warning,
                        $"修改 Bank {item.DescriptorId}:{targetEvent} 时与前一条补丁冲突。",
                        code: "WWISE_CONFLICT",
                        sourceFile: src);
                    continue;
                }
                bnk.ReplaceItemData(item.DescriptorId, replacement);
                any = true;
            }
        }

        if (any)
        {
            field["RawData.Array"].AsByteArray = bnk.Build();
            assetInfo.SetNewData(field);
        }

        return Array.Empty<GeneratedFollowUpAsset>();
    }

    /// <summary>用于在多 Bundle 合并阶段对同包内的 Wwise SoundBank 按事件精确合并。</summary>
    public static bool TryMergeSoundBank(AssetFileInfo info, AssetTypeValueField incomingField, AssetTypeValueField originalField)
    {
        var inData = incomingField["RawData.Array"];
        var inEvents = incomingField["eventNames.Array"];
        var origData = originalField["RawData.Array"];
        var origEvents = originalField["eventNames.Array"];
        if (inData.IsDummy || inEvents.IsDummy || origData.IsDummy || origEvents.IsDummy)
            return false;

        var origBank = new WwiseBankCodec(
            origData.AsByteArray ?? Array.Empty<byte>(),
            origEvents.Children.Select(c => c.AsString ?? "").ToArray());
        var inBank = new WwiseBankCodec(
            inData.AsByteArray ?? Array.Empty<byte>(),
            inEvents.Children.Select(c => c.AsString ?? "").ToArray());

        bool any = false;
        var origById = new Dictionary<uint, SoundItem>(origBank.Items.Count);
        foreach (var origItem in origBank.Items)
            origById.TryAdd(origItem.DescriptorId, origItem);

        var unmatchedIncoming = new List<SoundItem>();
        foreach (var inItem in inBank.Items)
        {
            if (origById.TryGetValue(inItem.DescriptorId, out var origItem))
            {
                if (!origItem.Modified && !origItem.Data.AsSpan().SequenceEqual(inItem.Data))
                {
                    origBank.ReplaceItemData(origItem.DescriptorId, inItem.Data);
                    any = true;
                }
            }
            else
            {
                unmatchedIncoming.Add(inItem);
            }
        }

        foreach (var inItem in unmatchedIncoming)
        {
            if (inItem.EventNames.Count == 0) continue;
            var inSorted = inItem.EventNames.OrderBy(x => x, StringComparer.Ordinal).ToArray();
            foreach (var origItem in origBank.Items)
            {
                if (origItem.Modified || origItem.EventNames.Count != inSorted.Length) continue;
                var origSorted = origItem.EventNames.OrderBy(x => x, StringComparer.Ordinal).ToArray();
                if (inSorted.SequenceEqual(origSorted, StringComparer.Ordinal))
                {
                    if (!origItem.Data.AsSpan().SequenceEqual(inItem.Data))
                    {
                        origBank.ReplaceItemData(origItem.DescriptorId, inItem.Data);
                        any = true;
                    }
                    break;
                }
            }
        }

        if (!any) return false;
        origData.AsByteArray = origBank.Build();
        return true;
    }

    private sealed class SoundItem
    {
        public uint DescriptorId { get; init; }
        public List<string> EventNames { get; } = new();
        public bool Modified { get; set; }
        public byte[] Data { get; set; } = Array.Empty<byte>();
    }

    private sealed class RawSection
    {
        public required string Magic { get; init; }
        public uint Size { get; init; }
        public required byte[] Body { get; init; }
    }

    private sealed class ChainRef
    {
        public List<uint> Next { get; } = new();
        public List<uint> SourceIds { get; } = new();
        public List<long> DurationOffsets { get; } = new();
    }

    private sealed class WwiseBankCodec
    {
        private readonly byte[] _originalData;
        private readonly List<RawSection> _sections = new();
        private readonly List<(uint Id, uint Offset, uint Size)> _descriptors = new();
        private readonly Dictionary<uint, List<uint>> _eventActions = new();
        private readonly Dictionary<uint, uint> _actionExternal = new();
        private readonly Dictionary<uint, ChainRef> _chainables = new();
        private readonly Dictionary<uint, string> _idToName = new();
        private byte[] _dataBody = Array.Empty<byte>();

        public List<SoundItem> Items { get; } = new();

        public WwiseBankCodec(byte[] data, string[] events)
        {
            _originalData = data;
            ParseSections();
            ParseDidx();
            ParseData();
            ParseStid();
            ParseHirc();
            if (_idToName.Count == 0)
            {
                foreach (var name in events)
                {
                    uint hash = ComputeFnv1(name);
                    _idToName.TryAdd(hash, name);
                }
            }
            BuildItems();
        }

        public void ReplaceItemData(uint descriptorId, byte[] newData)
        {
            var item = Items.FirstOrDefault(x => x.DescriptorId == descriptorId)
                ?? throw new ArgumentException($"未找到 Wwise Sound ID: {descriptorId}");
            item.Data = newData;
            item.Modified = true;
        }

        public byte[] Build()
        {
            if (!Items.Any(i => i.Modified)) return (byte[])_originalData.Clone();

            var relOffsets = new List<uint>();
            byte[] newDataBody;
            using (var dataMs = new MemoryStream())
            {
                for (int i = 0; i < Items.Count; i++)
                {
                    if (i > 0)
                    {
                        var pad = (16 - (int)(dataMs.Position & 15)) & 15;
                        for (int p = 0; p < pad; p++)
                            dataMs.WriteByte(0);
                    }
                    relOffsets.Add((uint)dataMs.Position);
                    dataMs.Write(Items[i].Data);
                }
                newDataBody = dataMs.ToArray();
            }

            byte[] newDidxBody;
            using (var didxMs = new MemoryStream())
            using (var bw = new BinaryWriter(didxMs))
            {
                for (int i = 0; i < Items.Count; i++)
                {
                    bw.Write(Items[i].DescriptorId);
                    bw.Write(relOffsets[i]);
                    bw.Write((uint)Items[i].Data.Length);
                }
                newDidxBody = didxMs.ToArray();
            }

            using var outMs = new MemoryStream();
            using var writer = new BinaryWriter(outMs);
            foreach (var sec in _sections)
            {
                if (sec.Magic == "DIDX")
                {
                    writer.Write(Encoding.ASCII.GetBytes("DIDX"));
                    writer.Write((uint)newDidxBody.Length);
                    writer.Write(newDidxBody);
                }
                else if (sec.Magic == "DATA")
                {
                    writer.Write(Encoding.ASCII.GetBytes("DATA"));
                    writer.Write((uint)newDataBody.Length);
                    writer.Write(newDataBody);
                }
                else if (sec.Magic == "HIRC")
                {
                    var patchedHirc = PatchHircDurations(sec.Body);
                    writer.Write(Encoding.ASCII.GetBytes("HIRC"));
                    writer.Write((uint)patchedHirc.Length);
                    writer.Write(patchedHirc);
                }
                else
                {
                    writer.Write(Encoding.ASCII.GetBytes(sec.Magic));
                    writer.Write(sec.Size);
                    writer.Write(sec.Body);
                }
            }
            return outMs.ToArray();
        }

        private void ParseSections()
        {
            using var ms = new MemoryStream(_originalData);
            using var br = new BinaryReader(ms);
            while (ms.Length - ms.Position >= 8)
            {
                var magic = Encoding.ASCII.GetString(br.ReadBytes(4));
                var size = br.ReadUInt32();
                var body = br.ReadBytes((int)size);
                _sections.Add(new RawSection { Magic = magic, Size = size, Body = body });
            }
        }

        private void ParseDidx()
        {
            var sec = _sections.FirstOrDefault(s => s.Magic == "DIDX");
            if (sec is null) return;
            using var ms = new MemoryStream(sec.Body);
            using var br = new BinaryReader(ms);
            while (ms.Position + 12 <= ms.Length)
                _descriptors.Add((br.ReadUInt32(), br.ReadUInt32(), br.ReadUInt32()));
        }

        private void ParseData()
        {
            var sec = _sections.FirstOrDefault(s => s.Magic == "DATA");
            if (sec is not null) _dataBody = sec.Body;
        }

        private void ParseStid()
        {
            var sec = _sections.FirstOrDefault(s => s.Magic == "STID");
            if (sec is null) return;
            using var ms = new MemoryStream(sec.Body);
            using var br = new BinaryReader(ms);
            br.ReadUInt32();
            uint count = br.ReadUInt32();
            for (int i = 0; i < count; i++)
            {
                uint id = br.ReadUInt32();
                byte len = br.ReadByte();
                _idToName[id] = Encoding.UTF8.GetString(br.ReadBytes(len));
            }
        }

        private void ParseHirc()
        {
            var sec = _sections.FirstOrDefault(s => s.Magic == "HIRC");
            if (sec is null) return;
            using var ms = new MemoryStream(sec.Body);
            using var br = new BinaryReader(ms);
            int count = br.ReadInt32();
            for (int i = 0; i < count; i++)
            {
                byte bodyType = br.ReadByte();
                uint size = br.ReadUInt32();
                long nextPos = br.BaseStream.Position + size;
                uint id = br.ReadUInt32();
                var cor = new ChainRef();
                switch (bodyType)
                {
                    case 0x03:
                        br.ReadUInt16();
                        uint extId = br.ReadUInt32();
                        br.ReadByte();
                        _actionExternal[id] = extId;
                        break;
                    case 0x04:
                        byte actionCount = br.ReadByte();
                        var list = new List<uint>(actionCount);
                        for (int a = 0; a < actionCount; a++) list.Add(br.ReadUInt32());
                        _eventActions[id] = list;
                        break;
                    case 0x02:
                        ReadFullSound(br, cor);
                        break;
                    case 0x0B:
                        br.ReadByte();
                        uint cnt = br.ReadUInt32();
                        for (int t = 0; t < cnt; t++) ReadFullSound(br, cor);
                        uint listCnt = br.ReadUInt32();
                        for (int t = 0; t < listCnt; t++)
                        {
                            br.ReadUInt32(); br.ReadUInt32(); br.ReadUInt32();
                            br.ReadDouble(); br.ReadDouble(); br.ReadDouble();
                            cor.DurationOffsets.Add(br.BaseStream.Position);
                            br.ReadDouble();
                        }
                        break;
                    case 0x0D:
                        SkipMusicTransNodeParams(br);
                        uint rsplLen = br.ReadUInt32();
                        for (int r = 0; r < rsplLen; r++)
                        {
                            cor.Next.Add(br.ReadUInt32());
                            br.BaseStream.Position += 26;
                        }
                        break;
                    case 0x0A:
                        br.ReadByte();
                        SkipNodeBaseParams(br);
                        uint segLen = br.ReadUInt32();
                        for (int s = 0; s < segLen; s++) cor.Next.Add(br.ReadUInt32());
                        SkipStingerAndMeters(br);
                        cor.DurationOffsets.Add(br.BaseStream.Position);
                        double oLen = br.ReadDouble();
                        uint markerCnt = br.ReadUInt32();
                        for (int m = 0; m <= markerCnt; m++)
                        {
                            br.ReadUInt32();
                            double oMp = br.ReadDouble();
                            if (oLen - oMp < 1000) cor.DurationOffsets.Add(br.BaseStream.Position - 8);
                            while (br.ReadByte() > 0) { }
                        }
                        break;
                }
                _chainables[id] = cor;
                br.BaseStream.Position = nextPos;
            }
        }

        private static void ReadFullSound(BinaryReader br, ChainRef cor)
        {
            br.ReadUInt32();
            br.ReadByte();
            uint sourceId = br.ReadUInt32();
            br.ReadUInt32();
            br.ReadByte();
            cor.SourceIds.Add(sourceId);
        }

        private void BuildItems()
        {
            foreach (var (id, off, size) in _descriptors)
            {
                var buf = new byte[size];
                if (off + size <= _dataBody.Length)
                    Buffer.BlockCopy(_dataBody, (int)off, buf, 0, (int)size);
                Items.Add(new SoundItem { DescriptorId = id, Data = buf });
            }

            foreach (var (eventId, actionIds) in _eventActions)
            {
                if (!_idToName.TryGetValue(eventId, out var eventName)) continue;
                foreach (var actId in actionIds)
                {
                    if (!_actionExternal.TryGetValue(actId, out var extId)) continue;
                    if (!_chainables.TryGetValue(extId, out var chain)) continue;
                    foreach (var sid in ResolveSourceIds(chain))
                    {
                        var item = Items.FirstOrDefault(i => i.DescriptorId == sid);
                        if (item is not null && !item.EventNames.Contains(eventName))
                            item.EventNames.Add(eventName);
                    }
                }
            }
        }

        private List<uint> ResolveSourceIds(ChainRef c)
        {
            if (c.SourceIds.Count > 0) return c.SourceIds;
            var res = new List<uint>();
            foreach (var nextId in c.Next)
            {
                if (_chainables.TryGetValue(nextId, out var next))
                    res.AddRange(ResolveSourceIds(next));
            }
            return res;
        }

        private byte[] PatchHircDurations(byte[] original)
        {
            var copy = (byte[])original.Clone();
            using var ms = new MemoryStream(copy);
            using var bw = new BinaryWriter(ms);
            foreach (var c in _chainables.Values)
            {
                if (c.DurationOffsets.Count == 0) continue;
                var sources = ResolveSourceIds(c);
                double totalMs = 0;
                bool changed = false;
                bool valid = true;
                foreach (var sid in sources)
                {
                    var si = Items.FirstOrDefault(i => i.DescriptorId == sid);
                    if (si is null) { valid = false; break; }
                    if (si.Modified) changed = true;
                    var dur = ReadWemDurationMs(si.Data);
                    if (dur is null) { valid = false; break; }
                    totalMs += dur.Value;
                }
                if (valid && changed)
                {
                    foreach (var offset in c.DurationOffsets)
                    {
                        bw.BaseStream.Position = offset;
                        bw.Write(totalMs);
                    }
                }
            }
            return copy;
        }

        private static double? ReadWemDurationMs(byte[] wem)
        {
            using var ms = new MemoryStream(wem);
            using var br = new BinaryReader(ms);
            if (ms.Length < 12 || br.ReadUInt32() != 1179011410) return null;
            uint len = br.ReadUInt32();
            br.ReadUInt32();
            long end = Math.Min(ms.Length, br.BaseStream.Position + len);
            long bps = 0, dataSz = 0;
            while (br.BaseStream.Position + 8 <= end)
            {
                uint type = br.ReadUInt32();
                uint size = br.ReadUInt32();
                long pos = br.BaseStream.Position;
                if (type == 544501094 && size >= 12)
                {
                    br.ReadUInt16(); br.ReadUInt16(); br.ReadUInt32();
                    bps = br.ReadUInt32();
                }
                else if (type == 1635017060)
                {
                    dataSz = size;
                }
                if (dataSz != 0 && bps != 0) break;
                br.BaseStream.Position = pos + size;
            }
            return bps > 0 && dataSz > 0 ? 1000.0 * dataSz / bps : null;
        }

        private static uint ComputeFnv1(string input)
        {
            uint hash = 2166136261u;
            foreach (byte b in Encoding.ASCII.GetBytes(input.ToLowerInvariant()))
            {
                hash *= 16777619u;
                hash ^= b;
            }
            return hash;
        }

        private static void SkipNodeBaseParams(BinaryReader br)
        {
            br.ReadByte();
            byte fxCount = br.ReadByte();
            if (fxCount > 0) br.ReadByte();
            br.BaseStream.Position += fxCount * 7;
            br.BaseStream.Position += 12;

            byte propCount = br.ReadByte();
            br.BaseStream.Position += propCount * 5;
            byte rangedCount = br.ReadByte();
            br.BaseStream.Position += rangedCount * 9;

            byte b1 = br.ReadByte();
            br.ReadByte();
            bool listenerRel = ((b1 >> 1) & 1) == 1;
            int posType = (b1 >> 5) & 0x03;
            if (listenerRel) br.ReadByte();
            if (posType != 0)
            {
                br.ReadByte(); br.ReadInt32();
                uint vCount = br.ReadUInt32();
                br.BaseStream.Position += vCount * 16;
                uint pCount = br.ReadUInt32();
                br.BaseStream.Position += pCount * 20;
            }

            byte auxByte = br.ReadByte();
            if (((auxByte >> 2) & 1) == 1) br.BaseStream.Position += 16;
            br.ReadUInt32();

            ushort statePropCount = br.ReadUInt16();
            br.BaseStream.Position += statePropCount * 3;
            ushort stateGroupCount = br.ReadUInt16();
            for (int i = 0; i < stateGroupCount; i++)
            {
                br.ReadUInt32(); br.ReadByte();
                byte sc = br.ReadByte();
                br.BaseStream.Position += sc * 8;
            }

            ushort rtpcCount = br.ReadUInt16();
            for (int i = 0; i < rtpcCount; i++)
            {
                br.BaseStream.Position += 11;
                ushort pts = br.ReadUInt16();
                br.BaseStream.Position += pts * 12;
            }
        }

        private static void SkipStingerAndMeters(BinaryReader br)
        {
            br.BaseStream.Position += 23;
            uint stingerCount = br.ReadUInt32();
            br.BaseStream.Position += stingerCount * 24;
        }

        private static void SkipMusicTransNodeParams(BinaryReader br)
        {
            br.ReadByte();
            SkipNodeBaseParams(br);
            uint childCount = br.ReadUInt32();
            br.BaseStream.Position += childCount * 4;
            SkipStingerAndMeters(br);

            uint ruleCount = br.ReadUInt32();
            for (int i = 0; i < ruleCount; i++)
            {
                uint srcCount = br.ReadUInt32();
                br.BaseStream.Position += srcCount * 4;
                uint dstCount = br.ReadUInt32();
                br.BaseStream.Position += dstCount * 4;
                br.BaseStream.Position += 47;
                byte allocFlag = br.ReadByte();
                if (allocFlag != 0) br.BaseStream.Position += 30;
            }
        }
    }
}
