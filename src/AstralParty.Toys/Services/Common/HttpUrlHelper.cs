namespace AstralParty.Toys.Services.Common;

internal static class HttpUrlHelper
{
    /// <summary>
    /// 规范化 HTTP/HTTPS 基础地址：去除首尾空白与末尾斜杠；若未填写协议头则自动补全 <c>https://</c>，
    /// 保留用户显式填写的 <c>http://</c> / <c>https://</c>；非法或非 HTTP(S) 地址返回 <c>false</c>。
    /// </summary>
    public static bool TryNormalizeHttpBase(string? raw, out string normalized)
    {
        normalized = "";
        var text = (raw ?? "").Trim().TrimEnd('/');
        if (text.Length == 0 || text.Any(char.IsWhiteSpace))
            return false;

        if (text.Equals("http:", StringComparison.OrdinalIgnoreCase) ||
            text.Equals("https:", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        var addedScheme = false;
        if (!text.Contains("://", StringComparison.Ordinal))
        {
            text = "https://" + text;
            addedScheme = true;
        }

        if (!Uri.TryCreate(text, UriKind.Absolute, out var uri)
            || (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps)
            || string.IsNullOrWhiteSpace(uri.Host)
            || (addedScheme && !string.IsNullOrEmpty(uri.UserInfo)))
        {
            return false;
        }

        normalized = text;
        return true;
    }
}
