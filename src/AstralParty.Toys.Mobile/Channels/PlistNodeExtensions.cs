using Netimobiledevice.Plist;

namespace AstralParty.Toys.Mobile.Channels;

internal static class PlistNodeExtensions
{
    public static PropertyNode? Node(this DictionaryNode dict, string key) =>
        dict.TryGetValue(key, out var value) ? value : null;

    public static string? Text(this DictionaryNode dict, string key) =>
        dict.Node(key) switch
        {
            StringNode s => s.Value,
            IntegerNode i => i.Value.ToString(),
            BooleanNode b => b.Value.ToString(),
            _ => null,
        };

    public static long Number(this DictionaryNode dict, string key) =>
        dict.Node(key) switch
        {
            IntegerNode i => (long)i.Value,
            RealNode r => (long)r.Value,
            StringNode s when long.TryParse(s.Value, out var parsed) => parsed,
            _ => -1,
        };

    /// <summary>
    /// 读取 plist/AFC 时间字段：Netimobiledevice 2.5.2 的 <c>GetFileInfo</c> 会把
    /// <c>st_mtime</c>/<c>st_birthtime</c> 转成 <see cref="DateNode"/>，旧实现只认数字节点会导致恒返回 null。
    /// </summary>
    public static DateTimeOffset? Timestamp(this DictionaryNode dict, string key) =>
        dict.Node(key) switch
        {
            DateNode d => ToDateTimeOffset(d.Value),
            IntegerNode i => FromUnixTimestamp((long)i.Value),
            RealNode r => FromUnixTimestamp((long)r.Value),
            StringNode s when long.TryParse(s.Value, out var parsed) => FromUnixTimestamp(parsed),
            _ => null,
        };

    private static DateTimeOffset? ToDateTimeOffset(DateTime value)
    {
        if (value == DateTime.MinValue)
            return null;
        try
        {
            var normalized = value.Kind == DateTimeKind.Unspecified
                ? DateTime.SpecifyKind(value, DateTimeKind.Local)
                : value;
            return new DateTimeOffset(normalized);
        }
        catch (ArgumentOutOfRangeException)
        {
            return null;
        }
    }

    private static DateTimeOffset? FromUnixTimestamp(long value)
    {
        if (value <= 0)
            return null;
        try
        {
            // AFC 原始 st_mtime 为纳秒；兼容毫秒与秒级时间戳。
            if (value >= 1_000_000_000_000_000L)
                return DateTimeOffset.FromUnixTimeMilliseconds(value / 1_000_000L);
            if (value >= 1_000_000_000_000L)
                return DateTimeOffset.FromUnixTimeMilliseconds(value);
            return DateTimeOffset.FromUnixTimeSeconds(value);
        }
        catch (ArgumentOutOfRangeException)
        {
            return null;
        }
    }
}
