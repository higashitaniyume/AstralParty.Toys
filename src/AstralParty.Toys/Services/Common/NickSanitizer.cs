using System.Text;

namespace AstralParty.Toys.Services.Common;

/// <summary>
/// 昵称清洗：删掉 FairyGUI 的 UBB 富文本标签（<c>[b]</c> / <c>[color=#…]</c> / <c>[size=36]</c> / <c>[#RRGGBB]</c> / <c>[-]</c>）
/// 与 Unity 富文本标签（<c>&lt;color=…&gt;</c>），只保留纯文字，并折叠连续空白。
///
/// 游戏允许玩家在昵称里用 UBB（「炫彩ID」一类模组就是这么改名的），服务器原样保存，
/// 组队大厅的结算页 / 对局明细直接显示就会露出 <c>[color=#9B5CFF]</c> 这种方括号。
/// 玩家名字里真正的方括号（<c>[GG]玩家</c>、<c>玩家[1]</c>）原样保留。
/// </summary>
public static class NickSanitizer
{
    /// <summary>FairyGUI UBB 支持的标签名。只有这些才算标签，避免吃掉昵称里真正的方括号。</summary>
    private static readonly string[] UbbTags =
    [
        "b", "i", "u", "s", "sup", "sub", "font", "size", "color", "url", "img", "align", "li",
        "b1", "strike", "shadow", "outline", "glow", "gradient",
    ];

    public static string Clean(string? raw)
    {
        var stripped = StripUbbTags(raw);
        return CollapseWhitespace(stripped);
    }

    public static string StripUbbTags(string? raw)
    {
        if (string.IsNullOrEmpty(raw))
        {
            return "";
        }

        var builder = new StringBuilder(raw.Length);
        var index = 0;
        while (index < raw.Length)
        {
            var ch = raw[index];
            if ((ch == '[' || ch == '<') && index + 1 < raw.Length)
            {
                var closeChar = ch == '[' ? ']' : '>';
                var end = raw.IndexOf(closeChar, index + 1);
                if (end < 0)
                {
                    if (ch == '[')
                    {
                        // 被截断的残缺标签（昵称超长时游戏会把 "[b][i][color=#9B5CFF" 砍断）。
                        var rest = raw[(index + 1)..];
                        if (LooksLikeTruncatedUbbTag(rest, builder.Length == 0))
                        {
                            break;
                        }
                    }
                }
                else if (end > index && end - index <= 40)
                {
                    var inner = raw.Substring(index + 1, end - index - 1);
                    var nested = raw.IndexOf(ch, index + 1);
                    if ((nested < 0 || nested > end) && inner.Length > 0 && !inner.Any(char.IsWhiteSpace) && LooksLikeUbbTag(inner))
                    {
                        index = end + 1;
                        continue;
                    }
                }
            }

            builder.Append(ch);
            index++;
        }

        return builder.ToString();
    }

    private static bool LooksLikeUbbTag(string inner)
    {
        if (inner.Length == 0)
        {
            return false;
        }

        // NGUI / 简写颜色重置标签：[-] 或 [/#]
        if (inner is "-" or "/#")
        {
            return true;
        }

        // 简写颜色标签：[#FF00A8]、[#f0a]、[#FF00A8FF]、[#color]、[/#color]、[#9B5CFF,#FF00A8]
        var body = inner[0] == '/' ? inner[1..] : inner;
        if (body.Length == 0)
        {
            return false;
        }

        if (body[0] == '#')
        {
            var hexOrName = body[1..];
            if (hexOrName.Length == 0)
            {
                return inner[0] == '/';
            }
            if (string.Equals(hexOrName, "color", StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }
            return IsHexColorSpec(hexOrName);
        }

        if (!char.IsLetter(body[0]))
        {
            return false;
        }

        // 取标签名（到 '=' 为止），其余是参数。
        var equals = body.IndexOf('=');
        var tag = equals >= 0 ? body[..equals] : body;

        return UbbTags.Any(t => string.Equals(t, tag, StringComparison.OrdinalIgnoreCase));
    }

    private static bool IsHexColorSpec(string spec)
    {
        var parts = spec.Split(',');
        if (parts.Length is < 1 or > 4)
        {
            return false;
        }

        foreach (var rawPart in parts)
        {
            var part = rawPart.StartsWith('#') ? rawPart[1..] : rawPart;
            if (part.Length is not (3 or 6 or 8))
            {
                return false;
            }
            foreach (var c in part)
            {
                if (!Uri.IsHexDigit(c))
                {
                    return false;
                }
            }
        }

        return true;
    }

    private static bool LooksLikeTruncatedUbbTag(string rest, bool atStart)
    {
        if (rest.Length == 0)
        {
            return false;
        }

        var name = rest[0] == '/' ? rest[1..] : rest;
        if (name.StartsWith('#'))
        {
            var tail = name[1..];
            return tail.Length > 0 && (atStart || tail.Length >= 3)
                   && tail.All(c => Uri.IsHexDigit(c) || c == ',' || c == '#');
        }
        var equals = name.IndexOf('=');
        var tag = equals >= 0 ? name[..equals] : name;

        // 带参数（color= / size=）或以 '/' 开头：无论位置都算标签。
        if (equals >= 0 || rest[0] == '/')
        {
            return UbbTags.Any(t =>
                t.StartsWith(tag, StringComparison.OrdinalIgnoreCase) ||
                tag.StartsWith(t, StringComparison.OrdinalIgnoreCase));
        }

        // 光秃秃的标签名（b / i / color…）：只在整串开头才敢丢，
        // 否则 "a[b" 这类正常昵称会被吃掉尾部。
        if (!atStart)
        {
            return false;
        }

        return UbbTags.Any(t =>
            t.StartsWith(tag, StringComparison.OrdinalIgnoreCase) ||
            tag.StartsWith(t, StringComparison.OrdinalIgnoreCase));
    }

    private static string CollapseWhitespace(string text)
    {
        if (string.IsNullOrEmpty(text))
        {
            return "";
        }

        var builder = new StringBuilder(text.Length);
        var pendingSpace = false;
        foreach (var ch in text)
        {
            if (char.IsWhiteSpace(ch))
            {
                pendingSpace = builder.Length > 0;
                continue;
            }
            if (char.IsControl(ch))
            {
                continue;
            }
            if (pendingSpace)
            {
                builder.Append(' ');
                pendingSpace = false;
            }
            builder.Append(ch);
        }

        return builder.ToString().Trim();
    }
}
