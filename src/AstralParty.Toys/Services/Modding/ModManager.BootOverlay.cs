using System.Globalization;
using System.Text;
using System.Text.Json;
using AstralParty.Toys.Models;
using AstralParty.Toys.Services.Common;

namespace AstralParty.Toys.Services.Modding;

public sealed partial class ModManager
{
    // ============================== 加载界面配置 (boot-overlay.json) ==============================

    /// <summary>加载界面配置文件名（位于加载器目录，与 doorstop_config.json 同级）。</summary>
    public const string BootOverlayFileName = "boot-overlay.json";

    /// <summary>加载界面配置完整路径。</summary>
    public string BootOverlayConfigPath(string gameDirectory)
        => Path.Combine(ModConfigLocator.LoaderDirectory(gameDirectory), BootOverlayFileName);

    /// <summary>
    /// 读取加载界面配置；文件缺失时返回内置默认值（不落盘 —— 首次启动游戏时加载器会自己生成带注释的模板）。
    /// </summary>
    public BootOverlayConfig ReadBootOverlayConfig(string gameDirectory)
    {
        var defaults = new BootOverlayConfig();
        try
        {
            var path = BootOverlayConfigPath(gameDirectory);
            if (!File.Exists(path)) return defaults;

            using var doc = JsonDocument.Parse(StripJsonComments(File.ReadAllText(path)));
            if (doc.RootElement.ValueKind != JsonValueKind.Object) return defaults;
            var root = doc.RootElement;

            defaults.Enabled = ReadBool(root, "enabled", defaults.Enabled);
            defaults.WaitForClick = ReadBool(root, "waitForClick", defaults.WaitForClick);
            defaults.AutoEnterHoldSeconds = ReadDouble(root, "autoEnterHoldSeconds", defaults.AutoEnterHoldSeconds);
            defaults.BackgroundOpacity = ReadDouble(root, "backgroundOpacity", defaults.BackgroundOpacity);
            defaults.BackgroundColor = ReadString(root, "backgroundColor", defaults.BackgroundColor);
            defaults.BannerColor = ReadString(root, "bannerColor", defaults.BannerColor);
            defaults.ProgressColor = ReadString(root, "progressColor", defaults.ProgressColor);
            defaults.AccentColor = ReadString(root, "accentColor", defaults.AccentColor);
            defaults.TimelineRows = ReadInt(root, "timelineRows", defaults.TimelineRows);
            defaults.RowSpacing = ReadDouble(root, "rowSpacing", defaults.RowSpacing);
            defaults.BannerHeight = ReadDouble(root, "bannerHeight", defaults.BannerHeight);
            defaults.ExitFadeSeconds = ReadDouble(root, "exitFadeSeconds", defaults.ExitFadeSeconds);
            defaults.ProgressLerpSpeed = ReadDouble(root, "progressLerpSpeed", defaults.ProgressLerpSpeed);
            defaults.EnterText = ReadString(root, "enterText", defaults.EnterText);
            defaults.QuitText = ReadString(root, "quitText", defaults.QuitText);
            defaults.EnterKeys = ReadString(root, "enterKeys", defaults.EnterKeys);
            defaults.MascotEnabled = ReadBool(root, "mascotEnabled", defaults.MascotEnabled);
            defaults.MascotMode = ReadString(root, "mascotMode", defaults.MascotMode);
            defaults.MascotKey = ReadString(root, "mascotKey", defaults.MascotKey);
            defaults.MascotHeightPx = ReadDouble(root, "mascotHeightPx", defaults.MascotHeightPx);
            defaults.MascotFlip = ReadBool(root, "mascotFlip", defaults.MascotFlip);
            defaults.MascotSpeed = ReadDouble(root, "mascotSpeed", defaults.MascotSpeed);
            defaults.MascotLoadTimeoutMs = ReadInt(root, "mascotLoadTimeoutMs", defaults.MascotLoadTimeoutMs);
            defaults.MascotMaxAttempts = ReadInt(root, "mascotMaxAttempts", defaults.MascotMaxAttempts);
            defaults.MascotAvoidRecentCount = ReadInt(root, "mascotAvoidRecentCount", defaults.MascotAvoidRecentCount);
            defaults.MascotFadeSeconds = ReadDouble(root, "mascotFadeSeconds", defaults.MascotFadeSeconds);
        }
        catch
        {
            // 损坏配置按默认值返回（加载器同样容错）
        }
        return defaults;
    }

    /// <summary>
    /// 保存加载界面配置。只就地覆盖已知键的字面量，不动文件里的注释、空行与未知键 ——
    /// 加载器首次生成的模板带中文说明，整体重写会把它们全部抹掉。
    /// 文件不存在时（加载器还没跑过）写一份干净的 JSON。
    /// </summary>
    public void SaveBootOverlayConfig(string gameDirectory, BootOverlayConfig config)
    {
        if (string.IsNullOrWhiteSpace(gameDirectory))
            throw new ArgumentException("请先选择游戏目录。");

        var path = BootOverlayConfigPath(gameDirectory);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);

        var values = BuildBootOverlayValues(config);
        var text = File.Exists(path) ? File.ReadAllText(path) : null;

        var output = string.IsNullOrWhiteSpace(text)
            ? BuildBootOverlayJson(values)
            : BootOverlayJsonPatcher.Patch(text, values);

        WriteBootOverlayText(path, output);
    }

    private void WriteBootOverlayText(string path, string text)
    {
        var temp = path + ".tmp";
        try
        {
            File.WriteAllText(temp, text, new UTF8Encoding(false));
            if (File.Exists(path)) File.SetAttributes(path, FileAttributes.Normal);
            File.Move(temp, path, true);
        }
        catch
        {
            try { if (File.Exists(temp)) File.Delete(temp); } catch { }
            throw;
        }
    }

    /// <summary>把界面字段整理成「键 → JSON 值文本」的字典（供就地替换）。</summary>
    internal static Dictionary<string, string> BuildBootOverlayValues(BootOverlayConfig config)
    {
        static string B(bool v) => v ? "true" : "false";
        static string N(double v) => v.ToString("0.###", CultureInfo.InvariantCulture);
        static string I(int v) => v.ToString(CultureInfo.InvariantCulture);
        static string S(string? v) => JsonSerializer.Serialize(v ?? "");

        return new Dictionary<string, string>(StringComparer.Ordinal)
        {
            ["enabled"] = B(config.Enabled),
            ["waitForClick"] = B(config.WaitForClick),
            ["autoEnterHoldSeconds"] = N(Clamp(config.AutoEnterHoldSeconds, 0, 5)),
            ["backgroundOpacity"] = N(Clamp(config.BackgroundOpacity, 0, 1)),
            ["backgroundColor"] = S(config.BackgroundColor),
            ["bannerColor"] = S(config.BannerColor),
            ["progressColor"] = S(config.ProgressColor),
            ["accentColor"] = S(config.AccentColor),
            ["timelineRows"] = I(Math.Clamp(config.TimelineRows, 3, 14)),
            ["rowSpacing"] = N(Clamp(config.RowSpacing, 40, 160)),
            ["bannerHeight"] = N(Clamp(config.BannerHeight, 40, 240)),
            ["exitFadeSeconds"] = N(Clamp(config.ExitFadeSeconds, 0.05, 2)),
            ["progressLerpSpeed"] = N(Clamp(config.ProgressLerpSpeed, 0.2, 30)),
            ["enterText"] = S(config.EnterText),
            ["quitText"] = S(config.QuitText),
            ["enterKeys"] = S(config.EnterKeys),
            ["mascotEnabled"] = B(config.MascotEnabled),
            ["mascotMode"] = S(NormalizeMascotMode(config.MascotMode)),
            ["mascotKey"] = S(config.MascotKey ?? ""),
            ["mascotHeightPx"] = N(Clamp(config.MascotHeightPx, 64, 640)),
            ["mascotFlip"] = B(config.MascotFlip),
            ["mascotSpeed"] = N(Clamp(config.MascotSpeed, 0.25, 2)),
            ["mascotLoadTimeoutMs"] = I(Math.Clamp(config.MascotLoadTimeoutMs, 500, 10000)),
            ["mascotMaxAttempts"] = I(Math.Clamp(config.MascotMaxAttempts, 1, 6)),
            ["mascotAvoidRecentCount"] = I(Math.Clamp(config.MascotAvoidRecentCount, 0, 50)),
            ["mascotFadeSeconds"] = N(Clamp(config.MascotFadeSeconds, 0, 2))
        };
    }

    private static double Clamp(double value, double min, double max)
        => double.IsFinite(value) ? Math.Clamp(value, min, max) : min;

    private static string NormalizeMascotMode(string? mode)
        => (mode ?? "").Trim().ToLowerInvariant() switch
        {
            "fixed" => "fixed",
            "off" or "none" or "disabled" => "off",
            _ => "random"
        };

    private static string BuildBootOverlayJson(Dictionary<string, string> values)
    {
        var sb = new StringBuilder(2048);
        sb.AppendLine("{");
        var keys = values.Keys.ToList();
        for (var i = 0; i < keys.Count; i++)
        {
            var key = keys[i];
            sb.Append("  \"").Append(key).Append("\": ").Append(values[key]);
            sb.AppendLine(i == keys.Count - 1 ? "" : ",");
        }
        sb.AppendLine("}");
        return sb.ToString();
    }

    private static bool ReadBool(JsonElement root, string name, bool fallback)
        => root.TryGetProperty(name, out var v) && (v.ValueKind == JsonValueKind.True || v.ValueKind == JsonValueKind.False)
            ? v.GetBoolean()
            : fallback;

    private static int ReadInt(JsonElement root, string name, int fallback)
        => root.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var i) ? i : fallback;

    private static double ReadDouble(JsonElement root, string name, double fallback)
        => root.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetDouble(out var d) ? d : fallback;

    private static string ReadString(JsonElement root, string name, string fallback)
        => root.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String
            ? v.GetString() ?? fallback
            : fallback;

    /// <summary>供 <see cref="BootOverlayJsonPatcher"/> 复用的注释剥离（同一份实现，避免两套口径）。</summary>
    internal static string StripJsonCommentsForPatcher(string json) => StripJsonComments(json);
}

/// <summary>
/// 保留注释的 JSON 值替换器：只替换指定键的值，其余文本（注释、空行、未知键、缩进）逐字保留。
///
/// 做法是先按 JSON 词法走一遍，记下「顶层对象的每个键」对应的值区间，再按区间倒序拼接替换。
/// 这样不会被注释里的同名文字骗到，也不依赖正则的贪婪/回溯。
/// 替换完自检：必须仍能解析、且每个键读出来等于目标值，否则原样返回（宁可不动也不写坏配置）。
/// </summary>
internal static class BootOverlayJsonPatcher
{
    public static string Patch(string json, Dictionary<string, string> values)
    {
        var spans = FindTopLevelValueSpans(json);
        if (spans.Count == 0) return json;

        var edits = new List<(int Start, int End, string Replacement)>();
        foreach (var pair in values)
        {
            if (!spans.TryGetValue(pair.Key, out var span)) continue;
            edits.Add((span.Start, span.End, pair.Value));
        }

        var result = json;
        if (edits.Count > 0)
        {
            // 按起始位置倒序拼接：从后往前替换，前面的下标就不会被改动
            edits.Sort((a, b) => b.Start.CompareTo(a.Start));
            var builder = new StringBuilder(json.Length + 256);
            var last = json.Length;
            foreach (var edit in edits)
            {
                builder.Insert(0, json.Substring(edit.End, last - edit.End));
                builder.Insert(0, edit.Replacement);
                last = edit.Start;
            }
            builder.Insert(0, json.Substring(0, last));
            result = builder.ToString();
        }

        // 文件里没有的键: 追加到对象末尾
        var missing = values.Where(p => !spans.ContainsKey(p.Key)).ToList();
        if (missing.Count > 0) result = AppendMissing(result, missing);

        return Verify(result, values) ? result : json;
    }

    private static string AppendMissing(string json, List<KeyValuePair<string, string>> missing)
    {
        var lastBrace = json.LastIndexOf('}');
        if (lastBrace < 0) return json;

        var head = json.Substring(0, lastBrace).TrimEnd();
        var builder = new StringBuilder(head);
        if (!head.EndsWith("{", StringComparison.Ordinal)) builder.Append(',');
        builder.Append('\n');
        for (var i = 0; i < missing.Count; i++)
        {
            builder.Append("  \"").Append(missing[i].Key).Append("\": ").Append(missing[i].Value);
            builder.AppendLine(i == missing.Count - 1 ? "" : ",");
        }
        builder.Append(json.Substring(lastBrace));
        return builder.ToString();
    }

    /// <summary>
    /// 扫出顶层对象里每个键的值区间（[Start, End) 指向值的第一个字符到最后一个字符之后）。
    /// 跳过注释与字符串内部；遇到嵌套对象/数组整段跳过。
    /// </summary>
    private static Dictionary<string, (int Start, int End)> FindTopLevelValueSpans(string json)
    {
        var spans = new Dictionary<string, (int Start, int End)>(StringComparer.Ordinal);
        var i = 0;
        var depth = 0;

        while (i < json.Length)
        {
            var c = json[i];

            if (c == '/' && i + 1 < json.Length && json[i + 1] == '/')
            {
                while (i < json.Length && json[i] != '\n') i++;
                continue;
            }
            if (c == '/' && i + 1 < json.Length && json[i + 1] == '*')
            {
                i += 2;
                while (i + 1 < json.Length && !(json[i] == '*' && json[i + 1] == '/')) i++;
                i = Math.Min(json.Length, i + 2);
                continue;
            }
            if (c == '{' || c == '[')
            {
                depth++;
                i++;
                continue;
            }
            if (c == '}' || c == ']')
            {
                depth--;
                i++;
                continue;
            }
            if (c == '"')
            {
                var stringStart = i;
                i = SkipString(json, i);
                if (depth != 1) continue;

                // 顶层对象里的一串字符串: 看后面是不是冒号（是 → 键）
                var afterKey = SkipWhitespace(json, i);
                if (afterKey >= json.Length || json[afterKey] != ':') continue;

                var key = Unescape(json.Substring(stringStart + 1, i - stringStart - 2));
                var valueStart = SkipWhitespace(json, afterKey + 1);
                var valueEnd = SkipValue(json, valueStart);
                spans[key] = (valueStart, valueEnd);
                i = valueEnd;
                continue;
            }
            i++;
        }

        return spans;
    }

    private static int SkipString(string json, int index)
    {
        index++;   // 开引号
        while (index < json.Length)
        {
            if (json[index] == '\\') { index += 2; continue; }
            if (json[index] == '"') return index + 1;
            index++;
        }
        return index;
    }

    private static int SkipWhitespace(string json, int index)
    {
        while (index < json.Length && char.IsWhiteSpace(json[index])) index++;
        return index;
    }

    private static int SkipValue(string json, int index)
    {
        if (index >= json.Length) return index;
        var c = json[index];

        if (c == '"') return SkipString(json, index);

        if (c == '{' || c == '[')
        {
            var depth = 0;
            while (index < json.Length)
            {
                var ch = json[index];
                if (ch == '"') { index = SkipString(json, index); continue; }
                if (ch == '/' && index + 1 < json.Length && json[index + 1] == '/')
                {
                    while (index < json.Length && json[index] != '\n') index++;
                    continue;
                }
                if (ch == '{' || ch == '[') depth++;
                if (ch == '}' || ch == ']')
                {
                    depth--;
                    if (depth == 0) return index + 1;
                }
                index++;
            }
            return index;
        }

        while (index < json.Length && json[index] != ',' && json[index] != '}' && json[index] != ']')
            index++;
        return index;
    }

    private static string Unescape(string raw)
    {
        if (raw.IndexOf('\\') < 0) return raw;
        var sb = new StringBuilder(raw.Length);
        for (var i = 0; i < raw.Length; i++)
        {
            if (raw[i] == '\\' && i + 1 < raw.Length)
            {
                var next = raw[i + 1];
                sb.Append(next switch
                {
                    'n' => '\n',
                    'r' => '\r',
                    't' => '\t',
                    'b' => '\b',
                    'f' => '\f',
                    'u' when i + 5 < raw.Length => (char)Convert.ToInt32(raw.Substring(i + 2, 4), 16),
                    _ => next
                });
                i += next == 'u' ? 5 : 1;
                continue;
            }
            sb.Append(raw[i]);
        }
        return sb.ToString();
    }

    /// <summary>替换后自检：能解析，且每个键读出来的值与目标一致（数字按数值比较）。</summary>
    private static bool Verify(string json, Dictionary<string, string> values)
    {
        try
        {
            using var doc = JsonDocument.Parse(ModManager.StripJsonCommentsForPatcher(json));
            if (doc.RootElement.ValueKind != JsonValueKind.Object) return false;

            foreach (var pair in values)
            {
                if (!doc.RootElement.TryGetProperty(pair.Key, out var actual)) return false;
                using var expectedDoc = JsonDocument.Parse("{\"v\":" + pair.Value + "}");
                var expected = expectedDoc.RootElement.GetProperty("v");

                if (expected.ValueKind == JsonValueKind.Number)
                {
                    if (actual.ValueKind != JsonValueKind.Number) return false;
                    if (Math.Abs(actual.GetDouble() - expected.GetDouble()) > 1e-6) return false;
                }
                else if (expected.ValueKind == JsonValueKind.String)
                {
                    if (actual.ValueKind != JsonValueKind.String) return false;
                    if (!string.Equals(actual.GetString(), expected.GetString(), StringComparison.Ordinal)) return false;
                }
                else if (actual.ValueKind != expected.ValueKind)
                {
                    return false;
                }
            }
            return true;
        }
        catch
        {
            return false;
        }
    }
}
