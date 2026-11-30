namespace AstralParty.Toys.Services.Skins;

/// <summary>战损立绘模组根配置（<c>mods\SkinChanceMod\config.json</c> 的公开字段）。</summary>
public sealed class SkinChanceRootOptions
{
    public bool Enabled { get; set; } = true;
    public bool HideFightVideo { get; set; } = true;
    public int ReloadSeconds { get; set; } = 2;
    public string EditKey { get; set; } = "F12";
}

/// <summary>一档血量对应的立绘。Image == "0" 表示保留游戏原图。</summary>
public sealed class SkinChanceStageInfo
{
    /// <summary>在 <c>stages</c> 数组里的原始下标（编辑器按它写回，不按排序后的顺序）。</summary>
    public int Index { get; set; }
    public int HpPercent { get; set; }
    public double Scale { get; set; } = 1;
    public double OffsetX { get; set; }
    public double OffsetY { get; set; }
    public string Image { get; set; } = "0";
    public bool IsOriginal { get; set; }
    public string FileName { get; set; } = "";
    public bool HasImage { get; set; }
    public int Width { get; set; }
    public int Height { get; set; }

    /// <summary>缩略图（data:image/jpeg;base64,…），只有详情接口会带。</summary>
    public string Preview { get; set; } = "";
}

/// <summary>一张皮肤的配置状态。</summary>
public sealed class SkinChanceSkinInfo
{
    /// <summary>皮肤文件夹名（相对 <c>skins\</c>），也是页面操作时的键。</summary>
    public string Folder { get; set; } = "";
    public long ItemId { get; set; }
    public string Name { get; set; } = "";
    public int HeroId { get; set; }
    public string HeroName { get; set; } = "";
    public bool FolderExists { get; set; }
    public bool ConfigExists { get; set; }
    public bool IsKnown { get; set; }

    /// <summary>配置解析失败时的原因；此时 <see cref="Stages"/> 为空，只能走高级 JSON 编辑。</summary>
    public string Error { get; set; } = "";
    public List<SkinChanceStageInfo> Stages { get; set; } = new();

    /// <summary>config.json 原文（详情页的「高级：编辑 JSON」用）；列表接口不带。</summary>
    public string RawJson { get; set; } = "";

    /// <summary>已经指向自定义图片的档位数（不检查文件是否存在）。</summary>
    public int Configured { get; set; }
    public int TotalStages { get; set; }
    public string Modified { get; set; } = "";
}

/// <summary>「自定义 → 战损立绘」整页状态。</summary>
public sealed class SkinChanceState
{
    public string GameDirectory { get; set; } = "";
    public bool LoaderInstalled { get; set; }
    public bool ModInstalled { get; set; }
    public bool ModEnabled { get; set; }
    public string InstalledVersion { get; set; } = "";
    public string ModDirectory { get; set; } = "";
    public string SkinsDirectory { get; set; } = "";
    public bool GameRunning { get; set; }
    public bool Compatible { get; set; } = true;
    public string CatalogError { get; set; } = "";
    public SkinChanceRootOptions Root { get; set; } = new();
    public List<SkinChanceSkinInfo> Skins { get; set; } = new();

    public int SkinCount { get; set; }
    public int ConfiguredCount { get; set; }
}

/// <summary>市场检查结果（只在用户点「检查更新」时联网）。</summary>
public sealed class SkinChanceMarketInfo
{
    public string LatestVersion { get; set; } = "";
    public string UpdatedAt { get; set; } = "";
    public string Author { get; set; } = "";
    public string License { get; set; } = "";
    public string RepositoryUrl { get; set; } = "";
    public string Error { get; set; } = "";
}
