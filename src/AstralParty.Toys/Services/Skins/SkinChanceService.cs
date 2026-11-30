using System.IO;
using System.Linq;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using AstralParty.Toys.Models;
using AstralParty.Toys.Services.Common;
using AstralParty.Toys.Services.Game;
using AstralParty.Toys.Services.Modding;
using AstralParty.Toys.Services.Speedhack;

namespace AstralParty.Toys.Services.Skins;

/// <summary>
/// 「自定义 → 战损立绘」：把 TenkinMori 的 SkinChanceMod（市场安装，不改包）接进工具箱。
/// <para>
/// 模组的数据形态是「每张皮肤一个文件夹 + 一份 config.json + 贴图」：
/// <c>mods\SkinChanceMod\skins\&lt;ItemID&gt;_&lt;皮肤名&gt;\config.json</c>，
/// <c>stages[]</c> 里的 <c>hpPercent</c> 是这一档的血量上限，<c>image</c> 是文件名
/// （<c>"0"</c> = 游戏原图）。模组每 2 秒按时间戳热重载配置，所以写完即生效。
/// </para>
/// <para>
/// 这里只做宿主侧的读写与图片转换；贴图统一转成 PNG（模组对 PNG/BMP/TGA 走后台解码），
/// 每次写配置/贴图都进 <see cref="ModRollbackJournal"/>，回滚会恢复配置原文并删掉本次新生成的贴图。
/// </para>
/// </summary>
public sealed class SkinChanceService
{
    public const string ModId = "SkinChanceMod";
    public const string ModFileName = ModId + ".dll";
    public const string SkinsFolderName = "skins";
    public const string ConfigFileName = "config.json";

    /// <summary>模组自带的默认三档（血量上限）。</summary>
    public static readonly int[] DefaultPercents = [100, 60, 25];

    private static readonly string[] ImageExtensions = [".png", ".jpg", ".jpeg", ".bmp", ".gif", ".tga", ".webp", ".tif", ".tiff"];
    private const int MaxLongEdge = 2048;
    private const int PreviewLongEdge = 360;
    private const long MaxSourceBytes = 64L * 1024 * 1024;

    private static readonly JsonSerializerOptions WriteOptions = new()
    {
        WriteIndented = true,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };

    private readonly ModManager _mods;
    private readonly ModRollbackJournal _journal;
    private readonly string _protocolDirectory;
    private readonly string _dataDirectory;
    private readonly object _catalogGate = new();
    private List<CharacterSkinDetail>? _catalog;
    private string _catalogError = "";

    public SkinChanceService(ModManager mods, ModRollbackJournal journal, string protocolDirectory, string dataDirectory)
    {
        _mods = mods;
        _journal = journal;
        _protocolDirectory = protocolDirectory;
        _dataDirectory = dataDirectory;
    }

    public static IReadOnlyList<string> SupportedImageExtensions => ImageExtensions;

    // ============================== 位置 / 版本 ==============================

    private static string LoaderRoot(string game) => Path.Combine(game, ModManager.LoaderFolderName);

    public static bool IsLoaderInstalled(string game)
        => Directory.Exists(LoaderRoot(game)) && File.Exists(Path.Combine(game, "version.dll"));

    /// <summary>找已安装的模组（启用或停用在 <c>disabled_mods</c> 都算）。</summary>
    private ModEntryInfo? FindInstalled(string game)
        => _mods.GetInstalledMods(game).FirstOrDefault(mod =>
            string.Equals(mod.Id, ModId, StringComparison.OrdinalIgnoreCase) ||
            string.Equals(mod.FileName, ModFileName, StringComparison.OrdinalIgnoreCase));

    /// <summary>模组目录：装在 mods / disabled_mods 的哪个位置就是哪个（没装时返回 mods 下的目标位置）。</summary>
    public static string ModDirectory(string game, ModEntryInfo? installed)
    {
        if (installed is not null)
        {
            var root = installed.DisabledFolder ? ModManager.DisabledModsRoot(game) : ModManager.ModsRoot(game);
            var folder = string.IsNullOrWhiteSpace(installed.DirectoryName)
                ? Path.GetFileNameWithoutExtension(installed.FileName)
                : installed.DirectoryName!;
            return Path.Combine(root, folder);
        }
        return Path.Combine(ModManager.ModsRoot(game), ModId);
    }

    public static string SkinsDirectory(string game, ModEntryInfo? installed)
        => Path.Combine(ModDirectory(game, installed), SkinsFolderName);

    /// <summary>1.2.0 起才是「每张皮肤一个 config.json」的结构；更早的版本只支持打开目录。</summary>
    private static bool IsCompatibleVersion(string version)
    {
        if (string.IsNullOrWhiteSpace(version)) return true;
        return !Version.TryParse(version, out var parsed) || parsed >= new Version(1, 2, 0);
    }

    // ============================== 配表 ==============================

    private List<CharacterSkinDetail> Catalog(out string error)
    {
        lock (_catalogGate)
        {
            if (_catalog is null && _catalogError.Length == 0)
            {
                try
                {
                    var protocol = new GameProtocolContext(_protocolDirectory);
                    _catalog = CharacterSkinCatalog.LoadDetailed(protocol, _dataDirectory);
                }
                catch (Exception ex)
                {
                    _catalogError = ex.Message;
                }
            }
            error = _catalogError;
            return _catalog ?? new List<CharacterSkinDetail>();
        }
    }

    // ============================== 状态 ==============================

    public SkinChanceState GetState(string game, bool includePreviews = false)
    {
        var installed = FindInstalled(game);
        var modDirectory = ModDirectory(game, installed);
        var state = new SkinChanceState
        {
            GameDirectory = game,
            LoaderInstalled = IsLoaderInstalled(game),
            ModInstalled = installed is not null,
            ModEnabled = installed is { DisabledFolder: false },
            InstalledVersion = installed?.Version ?? "",
            ModDirectory = modDirectory,
            SkinsDirectory = Path.Combine(modDirectory, SkinsFolderName),
            GameRunning = SpeedhackManager.IsGameRunning(),
            Compatible = IsCompatibleVersion(installed?.Version ?? ""),
            Root = ReadRootOptions(game)
        };
        if (installed is null) return state;

        try
        {
            state.Skins = BuildSkins(game, installed, includePreviews);
        }
        catch (Exception ex)
        {
            state.CatalogError = "读取皮肤配置失败：" + ex.Message;
        }
        state.SkinCount = state.Skins.Count;
        state.ConfiguredCount = state.Skins.Count(skin => skin.Configured > 0);
        return state;
    }

    private List<SkinChanceSkinInfo> BuildSkins(string game, ModEntryInfo installed, bool includePreviews)
    {
        var skinsRoot = SkinsDirectory(game, installed);
        var catalog = Catalog(out var catalogError);
        if (catalogError.Length > 0)
            throw new InvalidOperationException(catalogError);

        var parsed = new List<(string Folder, ParsedSkin Skin)>();
        if (Directory.Exists(skinsRoot))
        {
            foreach (var folder in Directory.GetDirectories(skinsRoot).OrderBy(path => path, StringComparer.OrdinalIgnoreCase))
                parsed.Add((Path.GetFileName(folder), ReadParsedSkin(Path.Combine(folder, ConfigFileName), includePreviews, folder)));
        }

        var consumed = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var result = new List<SkinChanceSkinInfo>();
        foreach (var entry in catalog)
        {
            var match = parsed.FirstOrDefault(item => !consumed.Contains(item.Folder) && item.Skin.ItemId == entry.ItemId);
            var folder = match.Skin is not null
                ? match.Folder
                : parsed.FirstOrDefault(item => string.Equals(item.Folder, BuildFolderName(entry), StringComparison.OrdinalIgnoreCase)).Folder;
            if (folder is not null)
            {
                consumed.Add(folder);
                var skin = match.Skin ?? parsed.First(item => string.Equals(item.Folder, folder, StringComparison.OrdinalIgnoreCase)).Skin;
                result.Add(ToSkinInfo(entry, folder, skin, includePreviews));
            }
            else
            {
                result.Add(ToSkinInfo(entry, BuildFolderName(entry), null, includePreviews));
            }
        }

        foreach (var (folder, skin) in parsed)
        {
            if (consumed.Contains(folder)) continue;
            result.Add(ToSkinInfo(null, folder, skin, includePreviews));
        }

        return result
            .OrderBy(item => item.HeroId == 0 ? int.MaxValue : item.HeroId)
            .ThenBy(item => item.ItemId)
            .ThenBy(item => item.Name, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    private static SkinChanceSkinInfo ToSkinInfo(CharacterSkinDetail? entry, string folder, ParsedSkin? skin, bool includePreviews)
    {
        var info = new SkinChanceSkinInfo
        {
            Folder = folder,
            ItemId = skin is { ItemId: > 0 } ? skin.ItemId : entry?.ItemId ?? SkinIdFromFolder(folder),
            Name = !string.IsNullOrWhiteSpace(skin?.Name) ? skin!.Name : entry?.Name ?? folder,
            HeroId = entry?.HeroId ?? 0,
            HeroName = entry?.HeroName ?? "",
            IsKnown = entry is not null,
            FolderExists = skin is not null,
            ConfigExists = skin is { Exists: true },
            Error = skin?.Error ?? "",
            Stages = skin?.Stages ?? DefaultStages(),
            RawJson = skin?.RawJson ?? "",
            Modified = skin?.Modified ?? ""
        };
        info.TotalStages = info.Stages.Count;
        // 只把「图确实在文件夹里」算已配置：配置里写着 1.png 但文件还没放进来时，
        // 页面应该显示「缺图」，不能当成已经配置好。
        info.Configured = info.Stages.Count(stage => !stage.IsOriginal && stage.HasImage);
        return info;
    }

    private static List<SkinChanceStageInfo> DefaultStages()
    {
        var list = new List<SkinChanceStageInfo>();
        for (var i = 0; i < DefaultPercents.Length; i++)
        {
            list.Add(new SkinChanceStageInfo
            {
                Index = i,
                HpPercent = DefaultPercents[i],
                Image = "0",
                IsOriginal = true
            });
        }
        return list;
    }

    /// <summary>单张皮肤的详情；配置坏了也返回错误信息，方便页面回退到高级 JSON 编辑。</summary>
    public SkinChanceSkinInfo GetSkin(string game, string folder)
    {
        var installed = FindInstalled(game) ?? throw new InvalidOperationException("还没有安装战损立绘模组。");
        var safe = ValidateFolder(folder);
        var dir = Path.Combine(SkinsDirectory(game, installed), safe);
        var parsed = File.Exists(Path.Combine(dir, ConfigFileName))
            ? ReadParsedSkin(Path.Combine(dir, ConfigFileName), includePreviews: true, dir)
            : null;
        var entry = Catalog(out _).FirstOrDefault(item =>
            item.ItemId == (parsed?.ItemId ?? SkinIdFromFolder(safe)) ||
            string.Equals(BuildFolderName(item), safe, StringComparison.OrdinalIgnoreCase));
        if (entry is null && parsed is null)
            throw new InvalidOperationException("这个皮肤文件夹不存在。");
        var info = ToSkinInfo(entry, safe, parsed, includePreviews: true);
        info.FolderExists = Directory.Exists(dir);
        return info;
    }

    // ============================== 配置读写 ==============================

    internal sealed class ParsedSkin
    {
        public string Folder { get; set; } = "";
        public bool Exists { get; set; }
        public JsonObject? Root { get; set; }
        public long ItemId { get; set; }
        public string Name { get; set; } = "";
        public string Error { get; set; } = "";
        public string Modified { get; set; } = "";
        public string RawJson { get; set; } = "";
        public List<SkinChanceStageInfo> Stages { get; set; } = new();
    }

    private ParsedSkin ReadParsedSkin(string configPath, bool includePreviews, string skinDirectory)
    {
        var result = new ParsedSkin
        {
            Folder = Path.GetFileName(skinDirectory),
            Exists = File.Exists(configPath),
            Modified = File.Exists(configPath) ? File.GetLastWriteTime(configPath).ToString("yyyy-MM-dd HH:mm") : ""
        };
        if (!File.Exists(configPath))
        {
            result.Stages = DefaultStages();
            return result;
        }

        try
        {
            var text = File.ReadAllText(configPath);
            if (includePreviews) result.RawJson = text;
            var root = ParseObject(text);
            result.Root = root;
            result.ItemId = LongOf(root, "itemId", SkinIdFromFolder(result.Folder));
            result.Name = StringOf(root, "name") ?? result.Folder;
            result.Stages = ReadStages(root, skinDirectory, includePreviews);
        }
        catch (Exception ex)
        {
            result.Error = "config.json 解析失败：" + ex.Message;
        }
        return result;
    }

    private static List<SkinChanceStageInfo> ReadStages(JsonObject root, string skinDirectory, bool includePreviews)
    {
        var list = new List<SkinChanceStageInfo>();
        if (root["stages"] is not JsonArray stages)
            throw new InvalidDataException("缺少 stages 数组");

        for (var i = 0; i < stages.Count; i++)
        {
            if (stages[i] is not JsonObject stage)
                throw new InvalidDataException($"stages[{i}] 不是对象");
            var image = StringOf(stage, "image") ?? "0";
            var isOriginal = string.Equals(image.Trim(), "0", StringComparison.Ordinal);
            var info = new SkinChanceStageInfo
            {
                Index = i,
                HpPercent = IntOf(stage, "hpPercent", DefaultPercents[Math.Min(i, DefaultPercents.Length - 1)]),
                Scale = DoubleOf(stage, "scale", 1),
                OffsetX = DoubleOf(stage, "offsetX", 0),
                OffsetY = DoubleOf(stage, "offsetY", 0),
                Image = image,
                IsOriginal = isOriginal,
                FileName = isOriginal ? "" : image
            };
            if (!isOriginal && TryResolveInside(skinDirectory, image, out var imagePath) && File.Exists(imagePath))
            {
                info.HasImage = true;
                if (includePreviews)
                {
                    try
                    {
                        var (w, h, preview) = ReadPreview(imagePath);
                        info.Width = w;
                        info.Height = h;
                        info.Preview = preview;
                    }
                    catch
                    {
                        // 图能读到但解不开：保留「有文件」状态，页面显示占位。
                    }
                }
            }
            list.Add(info);
        }
        return list;
    }

    private JsonObject LoadForWrite(string game, string folder, out string configPath, out string skinDirectory)
    {
        var installed = FindInstalled(game) ?? throw new InvalidOperationException("还没有安装战损立绘模组。");
        var safe = ValidateFolder(folder);
        skinDirectory = Path.Combine(SkinsDirectory(game, installed), safe);
        configPath = Path.Combine(skinDirectory, ConfigFileName);
        if (File.Exists(configPath))
        {
            var parsed = ReadParsedSkin(configPath, includePreviews: false, skinDirectory);
            if (parsed.Error.Length > 0) throw new InvalidOperationException(parsed.Error);
            return parsed.Root ?? throw new InvalidOperationException("config.json 不是对象");
        }
        return DefaultConfig(safe);
    }

    private JsonObject DefaultConfig(string folder)
    {
        var entry = Catalog(out _).FirstOrDefault(item =>
            string.Equals(BuildFolderName(item), folder, StringComparison.OrdinalIgnoreCase) ||
            item.ItemId == SkinIdFromFolder(folder));
        var stages = new JsonArray();
        for (var i = 0; i < DefaultPercents.Length; i++)
        {
            stages.Add(new JsonObject
            {
                ["hpPercent"] = DefaultPercents[i],
                ["image"] = "0",
                ["scale"] = 1.0,
                ["offsetX"] = 0.0,
                ["offsetY"] = 0.0
            });
        }
        return new JsonObject
        {
            ["itemId"] = entry?.ItemId ?? SkinIdFromFolder(folder),
            ["name"] = entry?.SkinNameFallback(folder) ?? folder,
            ["stages"] = stages
        };
    }

    private JsonObject GetStage(JsonObject root, int index)
    {
        if (root["stages"] is not JsonArray stages || index < 0 || index >= stages.Count)
            throw new InvalidOperationException("血量档位不存在，请刷新后重试。");
        return stages[index] as JsonObject ?? throw new InvalidOperationException("配置里的 stages 结构不正确。");
    }

    public SkinChanceSkinInfo UpdateStage(string game, string folder, int index, int? hpPercent, double? scale, double? offsetX, double? offsetY)
    {
        var root = LoadForWrite(game, folder, out var configPath, out var skinDirectory);
        var stage = GetStage(root, index);
        if (hpPercent is { } hp)
        {
            if (hp is < 1 or > 100) throw new InvalidOperationException("血量上限必须在 1 ~ 100 之间。");
            stage["hpPercent"] = hp;
        }
        if (scale is { } sc)
        {
            if (sc is < 0.05 or > 5) throw new InvalidOperationException("缩放必须在 0.05 ~ 5 之间。");
            stage["scale"] = Math.Round(sc, 3);
        }
        if (offsetX is { } ox)
        {
            if (ox is < -2000 or > 2000) throw new InvalidOperationException("水平偏移超出范围。");
            stage["offsetX"] = Math.Round(ox, 1);
        }
        if (offsetY is { } oy)
        {
            if (oy is < -2000 or > 2000) throw new InvalidOperationException("垂直偏移超出范围。");
            stage["offsetY"] = Math.Round(oy, 1);
        }
        ValidateStages(root);
        WriteConfigJournaled(game, configPath, root, $"调整战损立绘：{DisplayName(folder)}");
        return GetSkin(game, folder);
    }

    public SkinChanceSkinInfo ResetStage(string game, string folder, int index)
    {
        var root = LoadForWrite(game, folder, out var configPath, out _);
        var stage = GetStage(root, index);
        stage["image"] = "0";
        stage["scale"] = 1.0;
        stage["offsetX"] = 0.0;
        stage["offsetY"] = 0.0;
        ValidateStages(root);
        WriteConfigJournaled(game, configPath, root, $"恢复战损立绘原图：{DisplayName(folder)}");
        return GetSkin(game, folder);
    }

    public SkinChanceSkinInfo SetStageImage(string game, string folder, int index, string sourcePath)
    {
        if (!File.Exists(sourcePath)) throw new FileNotFoundException("找不到要导入的图片。", sourcePath);
        var length = new FileInfo(sourcePath).Length;
        if (length > MaxSourceBytes) throw new InvalidOperationException("图片太大（超过 64 MB），请先压缩或缩小。");
        var png = ConvertToModPng(File.ReadAllBytes(sourcePath), out _, out _);

        var root = LoadForWrite(game, folder, out var configPath, out var skinDirectory);
        var stage = GetStage(root, index);
        Directory.CreateDirectory(skinDirectory);
        var fileName = $"toys-{DateTime.Now:yyyyMMdd-HHmmss-fff}-{index}-{Guid.NewGuid().ToString("N")[..4]}.png";
        var target = Path.Combine(skinDirectory, fileName);

        using var operation = _journal.Begin(
            "skinChanceImage", $"战损立绘贴图：{DisplayName(folder)}", game,
            includeMods: false, includeLoader: false, includeProfiles: false);
        try
        {
            operation.TrackFile(configPath);
            File.WriteAllBytes(target, png);
            operation.TrackCreatedFile(target);
            stage["image"] = fileName;
            ValidateStages(root);
            WriteConfig(configPath, root);
            operation.Commit();
        }
        catch
        {
            try { if (File.Exists(target)) File.Delete(target); } catch { }
            operation.Discard();
            throw;
        }
        return GetSkin(game, folder);
    }

    public SkinChanceSkinInfo SaveRawConfig(string game, string folder, string json)
    {
        var root = ParseObject(json);
        ValidateStages(root);
        var installed = FindInstalled(game) ?? throw new InvalidOperationException("还没有安装战损立绘模组。");
        var configPath = Path.Combine(SkinsDirectory(game, installed), ValidateFolder(folder), ConfigFileName);
        if (!File.Exists(configPath))
            throw new InvalidOperationException("这个皮肤还没有 config.json，请先导入一张贴图或调整一次档位。");
        // 允许用合法 JSON 覆盖一份坏配置：这正是高级编辑的用途。
        WriteConfigJournaled(game, configPath, root, $"编辑战损立绘 JSON：{DisplayName(folder)}");
        return GetSkin(game, folder);
    }

    private void WriteConfigJournaled(string game, string configPath, JsonObject root, string title)
    {
        using var operation = _journal.Begin(
            "skinChanceConfig", title, game,
            includeMods: false, includeLoader: false, includeProfiles: false);
        try
        {
            operation.TrackFile(configPath);
            WriteConfig(configPath, root);
            operation.Commit();
        }
        catch
        {
            operation.Discard();
            throw;
        }
    }

    private static void WriteConfig(string configPath, JsonObject root)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(configPath)!);
        var json = root.ToJsonString(WriteOptions);
        var temp = configPath + ".toys-tmp";
        File.WriteAllText(temp, json, new UTF8Encoding(false));
        if (File.Exists(configPath)) File.SetAttributes(configPath, FileAttributes.Normal);
        File.Move(temp, configPath, overwrite: true);
    }

    // ============================== 根配置 / 启停 ==============================

    public SkinChanceRootOptions ReadRootOptions(string game)
    {
        var options = new SkinChanceRootOptions();
        try
        {
            var text = _mods.ReadModConfig(game, ModFileName);
            if (string.IsNullOrWhiteSpace(text)) return options;
            var root = ParseObject(text);
            options.Enabled = BoolOf(root, "enabled", options.Enabled);
            options.HideFightVideo = BoolOf(root, "hideFightVideo", options.HideFightVideo);
            options.ReloadSeconds = Math.Clamp(IntOf(root, "reloadSeconds", options.ReloadSeconds), 1, 60);
            options.EditKey = StringOf(root, "editKey") ?? options.EditKey;
        }
        catch
        {
            // 根配置坏了不影响皮肤列表；页面会显示默认值，保存时会重写成合法 JSON。
        }
        return options;
    }

    public SkinChanceRootOptions SetRootOptions(string game, bool? enabled, bool? hideFightVideo, int? reloadSeconds, string? editKey)
    {
        var installed = FindInstalled(game) ?? throw new InvalidOperationException("还没有安装战损立绘模组。");
        var path = _mods.ModConfigWritePathFor(game, installed.FileName);
        JsonObject root;
        try
        {
            var text = File.Exists(path) ? File.ReadAllText(path) : "";
            root = string.IsNullOrWhiteSpace(text) ? new JsonObject() : ParseObject(text);
        }
        catch
        {
            root = new JsonObject();
        }
        if (enabled is { } value) root["enabled"] = value;
        if (hideFightVideo is { } hide) root["hideFightVideo"] = hide;
        if (reloadSeconds is { } seconds)
        {
            if (seconds is < 1 or > 60) throw new InvalidOperationException("热重载间隔必须在 1 ~ 60 秒之间。");
            root["reloadSeconds"] = seconds;
        }
        if (editKey is not null)
        {
            var key = editKey.Trim();
            root["editKey"] = key.Length == 0 ? "None" : key;
        }

        using var operation = _journal.Begin(
            "skinChanceRoot", "战损立绘设置", game,
            includeMods: false, includeLoader: false, includeProfiles: false);
        try
        {
            operation.TrackFile(path);
            var json = root.ToJsonString(WriteOptions);
            _mods.WriteModConfigBytes(game, installed.FileName, new UTF8Encoding(false).GetBytes(json));
            operation.Commit();
        }
        catch
        {
            operation.Discard();
            throw;
        }
        return ReadRootOptions(game);
    }

    public SkinChanceState SetEnabled(string game, bool enabled)
    {
        var installed = FindInstalled(game) ?? throw new InvalidOperationException("还没有安装战损立绘模组。");
        if (enabled == !installed.DisabledFolder) return GetState(game);
        using var operation = _journal.Begin(
            "skinChanceToggle", enabled ? "启用战损立绘" : "禁用战损立绘", game,
            includeMods: true, includeLoader: false, includeProfiles: false,
            modFileNames: [installed.FileName]);
        try
        {
            _mods.ToggleMod(game, installed.FileName, enabled);
            operation.Commit();
        }
        catch
        {
            operation.Discard();
            throw;
        }
        return GetState(game);
    }

    public string FolderPath(string game, string? folder)
    {
        var installed = FindInstalled(game) ?? throw new InvalidOperationException("还没有安装战损立绘模组。");
        var root = SkinsDirectory(game, installed);
        if (string.IsNullOrWhiteSpace(folder)) return Directory.Exists(root) ? root : ModDirectory(game, installed);
        return Path.Combine(root, ValidateFolder(folder));
    }

    // ============================== 图片 ==============================

    /// <summary>任意常见图片 → 模组能稳定读取的 PNG：EXIF 摆正、最长边不超过 2048、BGRA32、不隔行。</summary>
    internal static byte[] ConvertToModPng(byte[] source, out int width, out int height)
    {
        BitmapSource bitmap;
        using (var stream = new MemoryStream(source))
        {
            var decoder = BitmapDecoder.Create(stream, BitmapCreateOptions.PreservePixelFormat, BitmapCacheOption.OnLoad);
            bitmap = ApplyOrientation(decoder.Frames[0], ReadOrientation(decoder.Frames[0]));
        }

        var longEdge = Math.Max(bitmap.PixelWidth, bitmap.PixelHeight);
        if (longEdge > MaxLongEdge)
        {
            var scale = MaxLongEdge / (double)longEdge;
            bitmap = new TransformedBitmap(bitmap, new ScaleTransform(scale, scale));
        }

        var converted = new FormatConvertedBitmap(bitmap, PixelFormats.Bgra32, null, 0);
        converted.Freeze();
        width = converted.PixelWidth;
        height = converted.PixelHeight;

        var encoder = new PngBitmapEncoder { Interlace = PngInterlaceOption.Off };
        encoder.Frames.Add(BitmapFrame.Create(converted));
        using var output = new MemoryStream();
        encoder.Save(output);
        return output.ToArray();
    }

    private static (int Width, int Height, string Preview) ReadPreview(string path)
    {
        using var stream = File.OpenRead(path);
        var decoder = BitmapDecoder.Create(stream, BitmapCreateOptions.None, BitmapCacheOption.OnLoad);
        BitmapSource frame = decoder.Frames[0];
        var width = frame.PixelWidth;
        var height = frame.PixelHeight;
        var scale = Math.Min(1.0, PreviewLongEdge / (double)Math.Max(width, height));
        var thumb = scale < 1 ? new TransformedBitmap(frame, new ScaleTransform(scale, scale)) : frame;
        var encoder = new JpegBitmapEncoder { QualityLevel = 82 };
        encoder.Frames.Add(BitmapFrame.Create(thumb));
        using var output = new MemoryStream();
        encoder.Save(output);
        return (width, height, "data:image/jpeg;base64," + Convert.ToBase64String(output.ToArray()));
    }

    private static int ReadOrientation(BitmapFrame frame)
    {
        try
        {
            if (frame.Metadata is BitmapMetadata metadata && metadata.GetQuery("System.Photo.Orientation") is ushort value)
                return value;
        }
        catch
        {
        }
        return 1;
    }

    private static BitmapSource ApplyOrientation(BitmapSource bitmap, int orientation)
    {
        Transform? transform = orientation switch
        {
            2 => new ScaleTransform(-1, 1),
            3 => new RotateTransform(180),
            4 => new ScaleTransform(1, -1),
            5 => new TransformGroup { Children = { new RotateTransform(90), new ScaleTransform(-1, 1) } },
            6 => new RotateTransform(90),
            7 => new TransformGroup { Children = { new RotateTransform(270), new ScaleTransform(-1, 1) } },
            8 => new RotateTransform(270),
            _ => null
        };
        return transform is null ? bitmap : new TransformedBitmap(bitmap, transform);
    }

    // ============================== 工具 ==============================

    internal static string BuildFolderName(CharacterSkinDetail entry)
    {
        var name = entry.Name ?? "";
        var invalid = Path.GetInvalidFileNameChars();
        var safe = new string(name.Select(ch => invalid.Contains(ch) ? '_' : ch).ToArray()).Trim().Trim('.');
        if (safe.Length > 64) safe = safe[..64].Trim();
        return safe.Length == 0 ? entry.ItemId.ToString() : $"{entry.ItemId}_{safe}";
    }

    internal static string ValidateFolder(string folder)
    {
        var value = (folder ?? "").Trim();
        if (value.Length == 0 || value is "." or ".."
            || value.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0
            || value.Contains(Path.DirectorySeparatorChar) || value.Contains(Path.AltDirectorySeparatorChar))
            throw new InvalidOperationException("皮肤文件夹名无效。");
        return value;
    }

    internal static long SkinIdFromFolder(string folder)
    {
        var digits = new string((folder ?? "").TakeWhile(char.IsAsciiDigit).ToArray());
        return long.TryParse(digits, out var id) ? id : 0;
    }

    private static bool TryResolveInside(string root, string relative, out string path)
    {
        path = "";
        var value = (relative ?? "").Trim().Replace('\\', '/');
        if (value.Length == 0 || Path.IsPathRooted(value) || value.Split('/').Any(part => part is ".." or "."))
            return false;
        var full = Path.GetFullPath(Path.Combine(root, value.Replace('/', Path.DirectorySeparatorChar)));
        var prefix = Path.GetFullPath(root).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar) + Path.DirectorySeparatorChar;
        if (!full.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) return false;
        path = full;
        return true;
    }

    private static JsonObject ParseObject(string text)
    {
        var node = JsonNode.Parse(text, null, new JsonDocumentOptions { CommentHandling = JsonCommentHandling.Skip })
                   as JsonObject ?? throw new InvalidDataException("配置必须是一个 JSON 对象");
        return node;
    }

    private static void ValidateStages(JsonObject root)
    {
        if (root["stages"] is not JsonArray stages)
            throw new InvalidOperationException("配置里必须有 stages 数组。");
        var seen = new HashSet<int>();
        for (var i = 0; i < stages.Count; i++)
        {
            if (stages[i] is not JsonObject stage)
                throw new InvalidOperationException($"stages[{i}] 必须是对象。");
            var hp = IntOf(stage, "hpPercent", 0);
            if (hp is < 1 or > 100)
                throw new InvalidOperationException($"stages[{i}] 的 hpPercent 必须在 1 ~ 100 之间。");
            if (!seen.Add(hp))
                throw new InvalidOperationException($"血量上限 {hp}% 重复了，请改成不同的值。");
            var image = StringOf(stage, "image") ?? "0";
            if (image.Length == 0) throw new InvalidOperationException($"stages[{i}] 的 image 不能为空（写 \"0\" 表示原图）。");
        }
    }

    private static string DisplayName(string folder)
    {
        var value = folder ?? "";
        var index = value.IndexOf('_');
        return index > 0 && index < value.Length - 1 ? value[(index + 1)..] : value;
    }

    private static int IntOf(JsonObject obj, string key, int fallback)
    {
        try
        {
            return obj[key] is JsonValue value && value.TryGetValue<int>(out var result) ? result : fallback;
        }
        catch
        {
            return fallback;
        }
    }

    private static long LongOf(JsonObject obj, string key, long fallback)
    {
        try
        {
            return obj[key] is JsonValue value && value.TryGetValue<long>(out var result) ? result : fallback;
        }
        catch
        {
            return fallback;
        }
    }

    private static double DoubleOf(JsonObject obj, string key, double fallback)
    {
        try
        {
            return obj[key] is JsonValue value && value.TryGetValue<double>(out var result) ? result : fallback;
        }
        catch
        {
            return fallback;
        }
    }

    private static bool BoolOf(JsonObject obj, string key, bool fallback)
    {
        try
        {
            return obj[key] is JsonValue value && value.TryGetValue<bool>(out var result) ? result : fallback;
        }
        catch
        {
            return fallback;
        }
    }

    private static string? StringOf(JsonObject obj, string key)
    {
        try
        {
            return obj[key] is JsonValue value && value.TryGetValue<string>(out var result) ? result : null;
        }
        catch
        {
            return null;
        }
    }
}

internal static class SkinChanceCatalogEntryExtensions
{
    /// <summary>皮肤名；空名时用 ItemID，避免生成 <c>100101001_</c> 这种尾巴。</summary>
    public static string SkinNameFallback(this CharacterSkinDetail entry, string fallback)
        => !string.IsNullOrWhiteSpace(entry.Name) ? entry.Name : fallback.Length > 0 ? fallback : entry.ItemId.ToString();
}
