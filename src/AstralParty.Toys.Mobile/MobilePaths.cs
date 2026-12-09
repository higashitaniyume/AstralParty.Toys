namespace AstralParty.Toys.Mobile;

/// <summary>Container-relative layout constants shared by detection and installation.</summary>
public static class MobilePaths
{
    public const string AddressablesRelative = "com.unity.addressables";
    public const string BundlesRelative = AddressablesRelative + "/AssetBundles";
    public const string LoaderRelative = "CesiumLoader";

    /// <summary>加载器目录下的启用模组目录。</summary>
    public const string ModsRelative = "mods";

    /// <summary>加载器目录下的停用模组目录（启停 = 整目录在这两个之间搬移）。</summary>
    public const string DisabledModsRelative = "disabled_mods";

    /// <summary>Content Patcher 内容包根目录（与桌面版及 Android Toys 完全一致）。</summary>
    public const string ContentPacksRelative = "content-packs";

    /// <summary>旧版卡面方案根目录。</summary>
    public const string SkinsRelative = "skins";

    /// <summary>旧版音效方案根目录。</summary>
    public const string AudioSkinsRelative = "audio-schemes";

    /// <summary>旧版角色皮肤包根目录。</summary>
    public const string CharacterSkinsRelative = "character-skins";

    /// <summary>加载器数据目录（含资源市场已装清单 workshop-resources.json）。</summary>
    public const string DataRelative = "data";

    /// <summary>资源市场已安装记录文件（相对加载器根）。</summary>
    public const string WorkshopResourcesRelative = DataRelative + "/workshop-resources.json";

    public const string ContentPatcherModId = "ContentPatcherMod";
    public const string HomeBackgroundModId = "HomeBackgroundMod";

    /// <summary>旧版独立皮肤模组，会与 ContentPatcherMod 争抢同一套资源钩子。</summary>
    public static readonly string[] LegacySkinModIds =
    [
        "CardSkinMod",
        "AudioSkinMod",
        "CharacterSkinMod",
    ];

    /// <summary>
    /// 包名 / bundle id 里出现这些字样之一，就认为「可能是这款游戏」。渠道服很多
    /// （国服、好友快爆、4399、国际服…），固定清单永远追不上，所以按特征扫、让玩家确认。
    /// </summary>
    public static readonly string[] GameIdMarkers =
    [
        "astralparty",
        "feimo",
        "jxpd",
        "star-engine",
    ];

    /// <summary>命中原因（用于界面展示）。</summary>
    public static string? MatchGameIdMarker(string appId)
    {
        foreach (var marker in GameIdMarkers)
        {
            if (appId.Contains(marker, StringComparison.OrdinalIgnoreCase))
                return marker;
        }

        return null;
    }

    public static readonly string[] IosCandidateIds =
    [
        "com.feimo.astralpartycn",
        "com.feimo.astralparty",
        "com.feimo.jxpd",
        "com.feimo.astralparty.cesium",
    ];

    public static readonly string[] AndroidCandidateIds =
    [
        "com.feimo.astralparty",
        "com.jxpd.feimo.m4399",
        "com.feimo.astralparty.haoyou",
    ];
}
