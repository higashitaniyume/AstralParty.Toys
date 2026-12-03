namespace AstralParty.Toys.Services.Common;

/// <summary>
/// GitHub 加速代理助手。
/// 支持 gh-proxy.com、ghfast 等前缀加速，解决国内网络下载 Release 慢或超时的痛点。
/// </summary>
public static class GitHubMirrorHelper
{
    public const string TypeDirect = "direct";
    public const string TypeGhProxy = "gh-proxy";
    public const string TypeGhFast = "ghfast";
    public const string TypeCustom = "custom";

    public const string DefaultMirrorType = TypeGhProxy;
    public const string GhProxyPrefix = "https://gh-proxy.com/";
    public const string GhFastPrefix = "https://ghfast.top/";

    /// <summary>
    /// 标准化镜像前缀：未写协议头时自动补全 <c>https://</c>（保留显式填写的 <c>http://</c> / <c>https://</c>），并确保以 / 结尾；非法输入返回空串。
    /// </summary>
    public static string NormalizePrefix(string? prefix)
        => HttpUrlHelper.TryNormalizeHttpBase(prefix, out var normalized)
            ? normalized + "/"
            : "";

    /// <summary>
    /// 根据配置的镜像类型和自定义地址获取前缀字符串。
    /// </summary>
    public static string GetPrefix(string? mirrorType, string? customUrl = null)
    {
        var normalized = (mirrorType ?? "").Trim().ToLowerInvariant();
        return normalized switch
        {
            TypeDirect or "none" => "",
            TypeGhFast => GhFastPrefix,
            TypeCustom => NormalizePrefix(customUrl),
            TypeGhProxy => GhProxyPrefix,
            _ => GhProxyPrefix // 默认推荐 gh-proxy
        };
    }

    /// <summary>
    /// 若链接已经套了一层或多层加速代理前缀（如 <c>https://gh-proxy.com/https://github.com/…</c>），
    /// 剥离外部代理前缀并还原为规范的 GitHub 原始地址；非代理封装的链接原样返回。
    /// </summary>
    public static string UnwrapGitHubUrl(string url)
    {
        if (string.IsNullOrWhiteSpace(url)) return url;

        var current = url.Trim();
        if (IsGitHubUrl(current)) return current;

        if (!Uri.TryCreate(current, UriKind.Absolute, out var outerUri)
            || (outerUri.Scheme != Uri.UriSchemeHttp && outerUri.Scheme != Uri.UriSchemeHttps))
        {
            return url;
        }

        var schemeEnd = current.IndexOf("://", StringComparison.Ordinal);
        if (schemeEnd < 0) return url;

        var authorityEnd = current.IndexOf('/', schemeEnd + 3);
        if (authorityEnd < 0) return url;

        // 只在查询串与锚点之前的路径段里识别被代理拼接的 GitHub 地址，避免误拆 ?redirect=https://github.com/... 这类参数。
        var queryOrFragment = current.IndexOfAny(['?', '#'], authorityEnd);
        var pathEnd = queryOrFragment >= 0 ? queryOrFragment : current.Length;

        for (var pos = pathEnd - 1; pos >= authorityEnd; pos--)
        {
            if (current[pos] != '/') continue;
            var tail = current[(pos + 1)..];
            var candidate = NormalizeEmbeddedGitHubCandidate(tail);
            if (candidate is not null)
                return candidate;
        }

        return url;
    }

    private static string? NormalizeEmbeddedGitHubCandidate(string tail)
    {
        if (string.IsNullOrWhiteSpace(tail)) return null;

        string candidate;
        if (tail.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
        {
            candidate = tail;
        }
        else if (tail.StartsWith("http://", StringComparison.OrdinalIgnoreCase))
        {
            candidate = "https://" + tail["http://".Length..];
        }
        else if (tail.StartsWith("https:/", StringComparison.OrdinalIgnoreCase))
        {
            candidate = "https://" + tail["https:/".Length..];
        }
        else if (tail.StartsWith("http:/", StringComparison.OrdinalIgnoreCase))
        {
            candidate = "https://" + tail["http:/".Length..];
        }
        else
        {
            candidate = "https://" + tail;
        }

        return IsGitHubUrl(candidate) ? candidate : null;
    }

    /// <summary>
    /// 将原始（或已带第三方加速前缀的）GitHub 链接转换为符合当前加速配置的链接。
    /// </summary>
    public static string ApplyMirror(string originalUrl, string? mirrorType, string? customUrl = null)
    {
        if (string.IsNullOrWhiteSpace(originalUrl)) return originalUrl;

        var canonicalUrl = UnwrapGitHubUrl(originalUrl);
        var prefix = GetPrefix(mirrorType, customUrl);
        if (string.IsNullOrEmpty(prefix))
            return IsGitHubUrl(canonicalUrl) ? canonicalUrl : originalUrl;

        // 只对 GitHub 相关域名做镜像代理拼接
        if (!IsGitHubUrl(canonicalUrl))
            return originalUrl;

        // 若链接已经包含该前缀，避免重复拼接
        if (originalUrl.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
            return originalUrl;

        return $"{prefix}{canonicalUrl}";
    }

    /// <summary>
    /// 判断是否为可代理的 GitHub 相关链接。
    /// </summary>
    public static bool IsGitHubUrl(string url)
    {
        if (string.IsNullOrWhiteSpace(url)) return false;
        return url.StartsWith("https://github.com/", StringComparison.OrdinalIgnoreCase)
            || url.StartsWith("https://api.github.com/", StringComparison.OrdinalIgnoreCase)
            || url.StartsWith("https://raw.githubusercontent.com/", StringComparison.OrdinalIgnoreCase)
            || url.StartsWith("https://objects.githubusercontent.com/", StringComparison.OrdinalIgnoreCase);
    }
}
