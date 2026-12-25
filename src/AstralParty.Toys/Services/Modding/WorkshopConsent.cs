namespace AstralParty.Toys.Services.Modding;

/// <summary>
/// 市场的使用同意记录：没有同意之前宿主不会发起任何市场网络请求。
/// 文案改动（免责说明实质变化）时提高 <see cref="CurrentVersion"/> 会重新询问一次。
/// v3：涵盖模组与资源包，并纳入 Forge 用户协议与隐私协议确认。
/// </summary>
public static class WorkshopConsent
{
    /// <summary>当前服务协议与免责说明的版本。</summary>
    public const int CurrentVersion = 3;

    public static bool IsGranted(ReplayLibrarySettings settings)
        => settings.WorkshopConsentVersion >= CurrentVersion;
}
