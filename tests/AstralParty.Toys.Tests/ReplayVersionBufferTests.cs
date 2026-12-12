using System.Buffers.Binary;
using System.Text;

namespace AstralParty.Toys.Tests;

public sealed class ReplayVersionBufferTests
{
    private static byte[] Frame(short command, byte[] payload)
    {
        var frame = new byte[6 + payload.Length];
        BinaryPrimitives.WriteInt16BigEndian(frame, command);
        BinaryPrimitives.WriteInt32BigEndian(frame.AsSpan(2), payload.Length);
        payload.CopyTo(frame, 6);
        return frame;
    }

    [Fact]
    public void Upgrade_ChangesAllVersionsAndPreservesEveryOtherByte()
    {
        var prefix = Frame(-1, [0x62, 1, 0x78]);
        var empty = Frame(1016, []);
        var tail = Frame(1113, [0x42, 0x63, 0x11, 0x81]);
        // 其它字段的字节中也包含 0x62，不能当成顶层 Version 替换。
        byte[] other = [0x08, 0x80, 0x01, 0x12, 0x03, 0x62, 1, 0x61];
        byte[] original = [
            .. prefix, .. Frame(1016, [.. other, 0x62, 1, 0x41]),
            .. empty, .. Frame(1016, [0x62, 2, 0x42, 0x43, .. other]), .. tail
        ];
        var copy = original.ToArray();
        var target = new string('v', 131);
        byte[] field = [0x62, 0x83, 0x01, .. Encoding.UTF8.GetBytes(target)];
        byte[] expected = [
            .. prefix, .. Frame(1016, [.. other, .. field]),
            .. empty, .. Frame(1016, [.. field, .. other]), .. tail
        ];

        Assert.True(ReplayVersionUpgrader.TryUpgrade(original, target, out var upgraded, out var oldVersion, out var error), error);
        Assert.Equal("BC", oldVersion);
        Assert.Equal(copy, original);
        Assert.Equal(expected, upgraded);
        Assert.True(ReplayVersionUpgrader.TryReadVersion(upgraded, out var version, out error), error);
        Assert.Equal(target, version);
    }

    [Fact]
    public void VersionScanAndUpgrade_DoNotDuplicateLargeUnchangedFrames()
    {
        var payload = new byte[4 * 1024 * 1024 + 17];
        payload[^1] = 9;
        byte[] original = [.. Frame(1113, payload), .. Frame(1016, [0x62, 1, 0x41])];
        var before = GC.GetAllocatedBytesForCurrentThread();
        var read = ReplayVersionUpgrader.TryReadVersion(original, out var version, out var readError);
        var success = ReplayVersionUpgrader.TryUpgrade(original, "B", out var upgraded, out _, out var error);
        var allocated = GC.GetAllocatedBytesForCurrentThread() - before;

        Assert.True(read, readError);
        Assert.Equal("A", version);
        Assert.True(success, error);
        Assert.Equal(original.Length, upgraded.Length);
        Assert.True(original.AsSpan(0, original.Length - 1).SequenceEqual(upgraded.AsSpan(0, upgraded.Length - 1)));
        Assert.Equal((byte)'B', upgraded[^1]);
        Assert.True(allocated < original.Length * 2L, $"版本读取与升级分配了 {allocated:N0} 字节");
    }

    [Theory]
    [InlineData("03F8", "回放帧头被截断（offset=0）。")]
    [InlineData("03F8FFFFFFFF", "回放帧负载长度非法（cmdId=1016, length=-1, remaining=0）。")]
    [InlineData("03F800000003620261", "1016.Version 字段长度越界。")]
    [InlineData("03F80000000180", "protobuf varint 被截断。")]
    [InlineData("03F80000000362016103", "回放帧头被截断（offset=9）。")]
    public void Upgrade_InvalidFrameLeavesNoPartialResult(string hex, string expectedError)
    {
        var original = Convert.FromHexString(hex);
        Assert.False(ReplayVersionUpgrader.TryReadVersion(original, out _, out _));
        Assert.False(ReplayVersionUpgrader.TryUpgrade(original, "new", out var upgraded, out _, out var error));
        Assert.Empty(upgraded);
        Assert.Equal(expectedError, error);
    }
}
