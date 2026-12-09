using System.IO.Compression;
using System.Text;
using System.Text.Json;
using AstralParty.Toys.Mobile;
using AstralParty.Toys.Mobile.Channels;
using AstralParty.Toys.Mobile.Models;
using AstralParty.Toys.Mobile.Services;
using AstralParty.Toys.Services.Mobile;
using AstralParty.Toys.Services.Modding;
using AstralParty.Toys.Services.ResourceMods;
using AstralParty.Toys.Services.Skins;
using AstralParty.Toys.Services.Skins.ContentPatcher;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

/// <summary>
/// 移动设备 Content Patcher、资源市场及旧版皮肤兼容/迁移全链路单元测试。
/// </summary>
public sealed class MobileContentPackTests
{
    private const string Root = "Documents/";
    private const string LoaderRoot = Root + MobilePaths.LoaderRelative;

    // 1x1 透明 PNG
    private static readonly byte[] TinyPng = Convert.FromBase64String(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=");

    private static MobileTarget Target() => new()
    {
        Kind = "ios",
        Serial = "test-serial",
        Label = "Test iPad",
        AppId = "com.feimo.astralpartycn",
        Online = true,
    };

    private static MemoryFileSystem CreateSeededDevice(bool withContentPatcherMod = true, bool withLegacyCardMod = false)
    {
        var fs = new MemoryFileSystem();
        fs.AddDirectory(Root + MobilePaths.AddressablesRelative);
        fs.AddDirectory($"{LoaderRoot}/mods");
        fs.AddDirectory($"{LoaderRoot}/disabled_mods");
        fs.AddDirectory($"{LoaderRoot}/{MobilePaths.ContentPacksRelative}");
        fs.AddDirectory($"{LoaderRoot}/{MobilePaths.SkinsRelative}");
        fs.AddDirectory($"{LoaderRoot}/{MobilePaths.DataRelative}");

        if (withContentPatcherMod)
        {
            fs.AddFile($"{LoaderRoot}/mods/ContentPatcherMod/ContentPatcherMod.dll", "cp-dll");
            fs.AddFile($"{LoaderRoot}/mods/ContentPatcherMod/config.json", """
                {
                  "Enabled": true,
                  "FixCharacterFlicker": true,
                  "EnableUsmCardVideos": true,
                  "DebugLogging": false,
                  "DisabledPacks": [],
                  "PackOptions": {},
                  "_comments": {
                    "Enabled": { "zh-Hans": "总开关" }
                  }
                }
                """);
        }

        if (withLegacyCardMod)
        {
            fs.AddFile($"{LoaderRoot}/mods/CardSkinMod/CardSkinMod.dll", "card-dll");
            fs.AddFile($"{LoaderRoot}/mods/CardSkinMod/config.json", """{"Enabled":true,"ActiveSkin":"LegacyPack"}""");
        }

        return fs;
    }

    private static (MobileContentPackService MobilePacks, MobileContentPackCoordinator Coordinator) CreateServices(
        MemoryFileSystem fs, TestSandbox sandbox)
    {
        var channel = new StubChannel(fs);
        var mobilePacks = new MobileContentPackService(channel);

        var modManager = new ModManager(TestPaths.AppDirectory);
        var skinManager = new SkinManager();
        var charSkins = new CharacterSkinManager();
        var audioSkins = new AudioSkinSchemeManager();
        var rml = new ResourceModManager();
        var homeBg = new HomeBackgroundService(modManager);
        var contentPacks = new ContentPackManager(TestPaths.AppDirectory, skinManager, charSkins, audioSkins);
        var installer = new WorkshopResourceInstaller(
            skinManager,
            charSkins,
            () => new CharacterSkinSchemeManager([]),
            audioSkins,
            rml,
            homeBg,
            contentPacks);

        var coordinator = new MobileContentPackCoordinator(contentPacks, installer, mobilePacks);
        return (mobilePacks, coordinator);
    }

    [Fact]
    public async Task GetState_ListsPacksRulesOptionsConflictsAndLegacyCandidates()
    {
        var fs = CreateSeededDevice(withContentPatcherMod: true, withLegacyCardMod: true);
        fs.AddFile($"{LoaderRoot}/content-packs/Demo.Pack/manifest.json", """
            {
              "Format": "1.0",
              "Id": "Demo.Pack",
              "Name": "演示内容包",
              "Author": "Tester",
              "Version": "2.1.0",
              "License": "MIT",
              "ConfigSchema": {
                "Variant": {
                  "AllowValues": "Default, Alt",
                  "Default": "Default",
                  "Description": "立绘风格"
                }
              }
            }
            """);
        fs.AddFile($"{LoaderRoot}/content-packs/Demo.Pack/content.json", """
            {
              "Format": "1.0",
              "Changes": [
                { "Action": "Load", "Target": "Texture:UT_HandCard_1001", "FromFile": "assets/c1.png" },
                { "Action": "Load", "Target": "Video:1001", "FromFile": "assets/v1.usm" },
                { "Action": "Load", "Target": "Audio:BGM_Main", "FromFile": "assets/bgm.ogg" },
                { "Action": "Load", "Target": "CharacterAnim:101/idle", "AtlasFile": "assets/a.png" },
                { "Action": "EditData", "Target": "Data:Strings", "Entries": {} }
              ]
            }
            """);
        // 旧版卡面和音效候选
        fs.AddFile($"{LoaderRoot}/skins/default/UT_HandCard_1.png", "ignored-default");
        fs.AddFile($"{LoaderRoot}/skins/OldCards/UT_HandCard_1.png", "card1");
        fs.AddFile($"{LoaderRoot}/skins/OldCards/skin.json", """{"name":"旧卡面方案"}""");
        fs.AddFile($"{LoaderRoot}/audio-schemes/OldBgm/audio-scheme.json", """
            {"Name":"旧音效方案","Rules":[{"EventName":"BGM_Lobby","Action":"mute"}]}
            """);

        var service = new MobileContentPackService(new StubChannel(fs));
        var state = await service.GetStateAsync(Target());

        Assert.True(state.Settings.ModInstalled);
        Assert.True(state.Settings.ModEnabledInLoader);
        Assert.Contains("CardSkinMod", state.Settings.ActiveLegacyMods);

        var pack = Assert.Single(state.Packs);
        Assert.Equal("Demo.Pack", pack.Id);
        Assert.Equal("演示内容包", pack.Name);
        Assert.Equal("MIT", pack.License);
        Assert.Equal(5, pack.TotalRules);
        Assert.Equal(1, pack.TextureRules);
        Assert.Equal(1, pack.VideoRules);
        Assert.Equal(1, pack.AudioRules);
        Assert.Equal(1, pack.CharacterAnimRules);
        Assert.Equal(1, pack.OtherRules);
        Assert.True(pack.ConfigSchema.ContainsKey("Variant"));

        Assert.Equal(2, state.LegacyCandidates.Count);
        Assert.Contains(state.LegacyCandidates, c => c.Kind == "card_skin" && c.Id == "OldCards" && c.Name == "旧卡面方案");
        Assert.Contains(state.LegacyCandidates, c => c.Kind == "audio_skin" && c.Id == "OldBgm" && c.Name == "旧音效方案");
    }

    [Fact]
    public async Task SettingsPackToggleOptionAndDelete_PreserveCommentsAndTransitionLegacyMods()
    {
        var fs = CreateSeededDevice(withContentPatcherMod: true, withLegacyCardMod: true);
        fs.AddFile($"{LoaderRoot}/content-packs/Demo.Pack/manifest.json", """{"Id":"Demo.Pack","Name":"Demo"}""");
        fs.AddFile($"{LoaderRoot}/content-packs/Demo.Pack/content.json", """{"Format":"1.0","Changes":[]}""");

        var service = new MobileContentPackService(new StubChannel(fs));

        // 1. 保存设置并保留 _comments
        var saveRes = await service.SaveSettingsAsync(Target(), debugLogging: true, enableUsmCardVideos: false);
        Assert.True(saveRes.Ok, saveRes.Message);
        var cfgText = fs.ReadText($"{LoaderRoot}/mods/ContentPatcherMod/config.json");
        Assert.Contains("_comments", cfgText);
        Assert.Contains("\"DebugLogging\": true", cfgText);
        Assert.Contains("\"EnableUsmCardVideos\": false", cfgText);

        // 2. 停用包 → 写进 DisabledPacks
        var disRes = await service.SetPackEnabledAsync(Target(), "Demo.Pack", enabled: false);
        Assert.True(disRes.Ok, disRes.Message);
        var stateAfterDis = await service.GetStateAsync(Target());
        Assert.False(Assert.Single(stateAfterDis.Packs).Enabled);

        // 3. 重新启用包 → 从 DisabledPacks 移除并自动停用 CardSkinMod
        var enRes = await service.SetPackEnabledAsync(Target(), "Demo.Pack", enabled: true);
        Assert.True(enRes.Ok, enRes.Message);
        Assert.False(fs.Exists($"{LoaderRoot}/mods/CardSkinMod"));
        Assert.True(fs.Exists($"{LoaderRoot}/disabled_mods/CardSkinMod/CardSkinMod.dll"));

        // 4. 修改 PackOption
        var optRes = await service.SetPackOptionAsync(Target(), "Demo.Pack", "Variant", "Alt");
        Assert.True(optRes.Ok, optRes.Message);
        var stateAfterOpt = await service.GetStateAsync(Target());
        Assert.Equal("Alt", Assert.Single(stateAfterOpt.Packs).SelectedOptions["Variant"]);

        // 5. 删除内容包并清理 PackOptions
        var delRes = await service.DeletePackAsync(Target(), "Demo.Pack");
        Assert.True(delRes.Ok, delRes.Message);
        Assert.False(fs.Exists($"{LoaderRoot}/content-packs/Demo.Pack"));
        var stateAfterDel = await service.GetStateAsync(Target());
        Assert.Empty(stateAfterDel.Packs);
        Assert.False(stateAfterDel.Settings.PackOptions.ContainsKey("Demo.Pack"));
    }

    [Fact]
    public async Task Coordinator_ImportsStandardContentPackAndConvertsLegacyCardAudioCharacterZips()
    {
        using var sandbox = new TestSandbox("ap-mob-cp-import");
        var fs = CreateSeededDevice(withContentPatcherMod: true, withLegacyCardMod: true);
        var (mobilePacks, coordinator) = CreateServices(fs, sandbox);

        // A. 标准 Content Patcher ZIP
        var cpZip = sandbox.Combine("standard_cp.zip");
        WriteZipBytes(cpZip, new Dictionary<string, byte[]>
        {
            ["StdPack/manifest.json"] = Encoding.UTF8.GetBytes("""{"Format":"1.0","Id":"Std.Pack","Name":"标准包","Version":"1.2.0"}"""),
            ["StdPack/content.json"] = Encoding.UTF8.GetBytes("""{"Format":"1.0","Changes":[{"Action":"Load","Target":"Texture:UT_HandCard_1001","FromFile":"assets/c.png"}]}"""),
            ["StdPack/assets/c.png"] = TinyPng,
        });

        var cpDeploy = await coordinator.ImportZipToDeviceAsync(Target(), cpZip);
        Assert.True(cpDeploy.Ok, cpDeploy.Message);
        Assert.Equal("Std.Pack", cpDeploy.PackId);
        Assert.True(fs.Exists($"{LoaderRoot}/content-packs/Std.Pack/manifest.json"));
        Assert.True(fs.Exists($"{LoaderRoot}/content-packs/Std.Pack/assets/c.png"));
        // 首次部署自动停用旧 CardSkinMod
        Assert.False(fs.Exists($"{LoaderRoot}/mods/CardSkinMod"));
        Assert.True(fs.Exists($"{LoaderRoot}/disabled_mods/CardSkinMod/CardSkinMod.dll"));

        // B. 旧版卡面 ZIP 自动转换为 Content Patcher 包
        var legacyCardZip = sandbox.Combine("old_cards.zip");
        WriteZipBytes(legacyCardZip, new Dictionary<string, byte[]>
        {
            ["OldCardPack/skin.json"] = Encoding.UTF8.GetBytes("""{"name":"旧卡面包","author":"Alice"}"""),
            ["OldCardPack/UT_HandCard_1002.png"] = TinyPng,
        });

        var cardDeploy = await coordinator.ImportZipToDeviceAsync(Target(), legacyCardZip);
        Assert.True(cardDeploy.Ok, cardDeploy.Message);
        Assert.Equal(1, cardDeploy.TotalRules);
        Assert.True(fs.Exists($"{LoaderRoot}/content-packs/{cardDeploy.FolderName}/content.json"));
        Assert.Contains("Texture:UT_HandCard_1002", fs.ReadText($"{LoaderRoot}/content-packs/{cardDeploy.FolderName}/content.json"));

        // C. 旧版音效 ZIP 自动转换为 Content Patcher 包
        var legacyAudioZip = sandbox.Combine("old_audio.zip");
        WriteZipBytes(legacyAudioZip, new Dictionary<string, byte[]>
        {
            ["OldAudio/audio-scheme.json"] = Encoding.UTF8.GetBytes("""
                {"Name":"旧音效","Author":"Bob","Rules":[{"ConfigId":101,"EventName":"BGM_Lobby","Action":"replace","File":"lobby.ogg","Volume":0.8}]}
                """),
            ["OldAudio/lobby.ogg"] = Encoding.UTF8.GetBytes("OggS-fake"),
        });

        var audioDeploy = await coordinator.ImportZipToDeviceAsync(Target(), legacyAudioZip);
        Assert.True(audioDeploy.Ok, audioDeploy.Message);
        Assert.True(audioDeploy.TotalRules >= 1);
        Assert.Contains("Audio:BGM_Lobby", fs.ReadText($"{LoaderRoot}/content-packs/{audioDeploy.FolderName}/content.json"));

        // D. 旧版角色皮肤 ZIP 自动转换为 Content Patcher 包
        var legacyCharZip = sandbox.Combine("old_char.zip");
        WriteZipBytes(legacyCharZip, new Dictionary<string, byte[]>
        {
            ["OldChar/character-skin.json"] = Encoding.UTF8.GetBytes("""
                {"Id":"Hero101Custom","Name":"自定义角色","Author":"Carol","HeroId":101,"SkinItemId":0,"Images":{"asset:UT_Hero_101":"hero.png"}}
                """),
            ["OldChar/hero.png"] = TinyPng,
        });

        var charDeploy = await coordinator.ImportZipToDeviceAsync(Target(), legacyCharZip);
        Assert.True(charDeploy.Ok, charDeploy.Message);
        Assert.Equal(1, charDeploy.TotalRules);
        Assert.Contains("Texture:UT_Hero_101", fs.ReadText($"{LoaderRoot}/content-packs/{charDeploy.FolderName}/content.json"));

        var finalState = await mobilePacks.GetStateAsync(Target());
        Assert.Equal(4, finalState.Packs.Count);
    }

    [Fact]
    public async Task Coordinator_InstallsWorkshopResourcesAndTracksWorkshopRegistry()
    {
        using var sandbox = new TestSandbox("ap-mob-ws");
        var fs = CreateSeededDevice(withContentPatcherMod: true);
        fs.AddFile($"{LoaderRoot}/disabled_mods/HomeBackgroundMod/HomeBackgroundMod.dll", "hb-dll");
        fs.AddFile($"{LoaderRoot}/disabled_mods/HomeBackgroundMod/config.json", """{"enable":false,"image":"","video":""}""");
        var (mobilePacks, coordinator) = CreateServices(fs, sandbox);

        // 1. 市场安装 content_pack
        var cpZip = sandbox.Combine("ws_cp.zip");
        WriteZipBytes(cpZip, new Dictionary<string, byte[]>
        {
            ["manifest.json"] = Encoding.UTF8.GetBytes("""{"Format":"1.0","Id":"Market.Pack","Name":"市场内容包","Version":"1.0.0"}"""),
            ["content.json"] = Encoding.UTF8.GetBytes("""{"Format":"1.0","Changes":[{"Action":"Load","Target":"Texture:UT_HandCard_2001","FromFile":"assets/c.png"}]}"""),
            ["assets/c.png"] = TinyPng,
        });
        var cpDetail = new WorkshopResourceDetail
        {
            Id = "market-pack",
            Type = "content_pack",
            TypeName = "内容包",
            Name = "市场内容包",
            Author = "AuthorA",
        };
        var cpVer = new WorkshopResourceVersion { Version = "1.0.0", Sha256 = "abc" };

        var r1 = await coordinator.InstallWorkshopResourceToDeviceAsync(Target(), cpDetail, cpVer, cpZip);
        Assert.True(r1.Ok, r1.Message);

        // 2. 市场安装 home_background（自动从 disabled_mods 启用 HomeBackgroundMod 并改 config.json）
        var bgZip = sandbox.Combine("ws_bg.zip");
        WriteZipBytes(bgZip, new Dictionary<string, byte[]>
        {
            ["wallpaper.png"] = TinyPng,
        });
        var bgDetail = new WorkshopResourceDetail
        {
            Id = "market-bg",
            Type = "home_background",
            TypeName = "主页背景",
            Name = "星光壁纸",
        };
        var bgVer = new WorkshopResourceVersion { Version = "1.1.0", Sha256 = "def" };

        var r2 = await coordinator.InstallWorkshopResourceToDeviceAsync(Target(), bgDetail, bgVer, bgZip);
        Assert.True(r2.Ok, r2.Message);
        Assert.True(fs.Exists($"{LoaderRoot}/mods/HomeBackgroundMod/bg_image.png"));
        Assert.Contains("\"bg_image.png\"", fs.ReadText($"{LoaderRoot}/mods/HomeBackgroundMod/config.json"));

        // 3. 验证 workshop-resources.json 记录完整且校验存活
        var installed = await mobilePacks.LoadWorkshopResourcesAsync(Target());
        Assert.Equal(2, installed.Count);
        Assert.Equal("1.0.0", installed["market-pack"].Version);
        Assert.Equal("1.1.0", installed["market-bg"].Version);

        // 4. 不支持的类型应明确拒接
        var unsupported = await coordinator.InstallWorkshopResourceToDeviceAsync(
            Target(),
            new WorkshopResourceDetail { Id = "rml-1", Type = "rml_bundle", TypeName = "Bundle 包" },
            new WorkshopResourceVersion { Version = "1.0.0" },
            cpZip);
        Assert.False(unsupported.Ok);
        Assert.Contains("暂不支持", unsupported.Message);
    }

    [Fact]
    public async Task Coordinator_MigratesExistingLegacyDeviceCardSkinToContentPacks()
    {
        using var sandbox = new TestSandbox("ap-mob-mig");
        var fs = CreateSeededDevice(withContentPatcherMod: true, withLegacyCardMod: true);
        fs.AddBytes($"{LoaderRoot}/skins/MyLegacyCards/UT_HandCard_3001.png", TinyPng);
        fs.AddFile($"{LoaderRoot}/skins/MyLegacyCards/skin.json", """{"name":"老手机卡面","author":"Player1"}""");

        var (mobilePacks, coordinator) = CreateServices(fs, sandbox);
        var result = await coordinator.MigrateDeviceLegacySkinAsync(Target(), "card_skin", "MyLegacyCards");

        Assert.True(result.Ok, result.Message);
        Assert.Equal(1, result.TotalRules);
        // 转换产物落到 content-packs/
        Assert.True(fs.Exists($"{LoaderRoot}/content-packs/{result.FolderName}/manifest.json"));
        Assert.Contains("Texture:UT_HandCard_3001", fs.ReadText($"{LoaderRoot}/content-packs/{result.FolderName}/content.json"));
        // 原旧目录保持不动，但冲突旧模组已停用
        Assert.True(fs.Exists($"{LoaderRoot}/skins/MyLegacyCards/UT_HandCard_3001.png"));
        Assert.False(fs.Exists($"{LoaderRoot}/mods/CardSkinMod"));
        Assert.True(fs.Exists($"{LoaderRoot}/disabled_mods/CardSkinMod/CardSkinMod.dll"));

        var state = await mobilePacks.GetStateAsync(Target());
        Assert.Single(state.Packs);
        Assert.Empty(state.Settings.ActiveLegacyMods);
    }

    // ============================== 测试夹具 ==============================

    private static void WriteZipBytes(string path, Dictionary<string, byte[]> entries)
    {
        using var stream = File.Create(path);
        using var archive = new ZipArchive(stream, ZipArchiveMode.Create);
        foreach (var (name, bytes) in entries)
        {
            var entry = archive.CreateEntry(name);
            using var target = entry.Open();
            target.Write(bytes, 0, bytes.Length);
        }
    }

    private sealed class StubChannel(IDeviceFileSystem fileSystem) : IDeviceChannel
    {
        public string Kind => "ios";
        public string BuildRoot(MobileTarget target) => Root;
        public Task<IReadOnlyList<DeviceInfo>> DiscoverAsync(CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<DeviceInfo>>([]);
        public Task<IReadOnlyList<MobilePackageCandidate>> FindGamePackagesAsync(
            string serial, CancellationToken cancellationToken = default) =>
            Task.FromResult<IReadOnlyList<MobilePackageCandidate>>([]);
        public Task<IDeviceFileSystem> OpenAsync(MobileTarget target, CancellationToken cancellationToken = default) =>
            Task.FromResult(fileSystem);
    }

    private sealed class MemoryFileSystem : IDeviceFileSystem
    {
        private readonly Dictionary<string, byte[]> _files = new(StringComparer.Ordinal);
        private readonly HashSet<string> _directories = new(StringComparer.Ordinal);

        public void AddFile(string path, string content) => AddBytes(path, Encoding.UTF8.GetBytes(content));

        public void AddBytes(string path, byte[] bytes)
        {
            _files[path] = bytes;
            var parts = path.Split('/');
            for (var i = 1; i < parts.Length; i++)
                _directories.Add(string.Join('/', parts.Take(i)));
        }

        public void AddDirectory(string path)
        {
            var parts = path.TrimEnd('/').Split('/');
            for (var i = 1; i <= parts.Length; i++)
                _directories.Add(string.Join('/', parts.Take(i)));
        }

        public string ReadText(string path) => Encoding.UTF8.GetString(_files[path]);

        public bool Exists(string path) =>
            _files.ContainsKey(path) || _directories.Contains(path.TrimEnd('/'));

        public Task<bool> ExistsAsync(string path, CancellationToken cancellationToken = default) =>
            Task.FromResult(Exists(path));

        public Task<DeviceFileInfo?> StatAsync(string path, CancellationToken cancellationToken = default)
        {
            if (_files.TryGetValue(path, out var bytes))
                return Task.FromResult<DeviceFileInfo?>(new DeviceFileInfo(bytes.Length, null, IsDirectory: false));
            if (_directories.Contains(path.TrimEnd('/')))
                return Task.FromResult<DeviceFileInfo?>(new DeviceFileInfo(0, null, IsDirectory: true));
            return Task.FromResult<DeviceFileInfo?>(null);
        }

        public Task<IReadOnlyList<string>> ListAsync(string path, CancellationToken cancellationToken = default)
        {
            var prefix = path.TrimEnd('/') + "/";
            var names = new HashSet<string>(StringComparer.Ordinal);
            foreach (var file in _files.Keys.Where(k => k.StartsWith(prefix, StringComparison.Ordinal)))
                names.Add(file[prefix.Length..].Split('/')[0]);
            foreach (var directory in _directories.Where(dir => dir.StartsWith(prefix, StringComparison.Ordinal)))
                names.Add(directory[prefix.Length..].Split('/')[0]);
            return Task.FromResult<IReadOnlyList<string>>(names.ToList());
        }

        public Task<byte[]> ReadAllBytesAsync(string path, CancellationToken cancellationToken = default) =>
            Task.FromResult(_files[path]);

        public Task<string> ReadAllTextAsync(string path, CancellationToken cancellationToken = default) =>
            Task.FromResult(ReadText(path));

        public Task WriteAllBytesAsync(string path, byte[] data, CancellationToken cancellationToken = default)
        {
            AddBytes(path, data);
            return Task.CompletedTask;
        }

        public Task DeleteAsync(string path, CancellationToken cancellationToken = default)
        {
            var trimmed = path.TrimEnd('/');
            var prefix = trimmed + "/";
            foreach (var key in _files.Keys.Where(k => k == trimmed || k.StartsWith(prefix, StringComparison.Ordinal)).ToList())
                _files.Remove(key);
            foreach (var directory in _directories.Where(d => d == trimmed || d.StartsWith(prefix, StringComparison.Ordinal)).ToList())
                _directories.Remove(directory);
            return Task.CompletedTask;
        }

        public Task MakeDirectoriesAsync(string path, CancellationToken cancellationToken = default)
        {
            AddDirectory(path);
            return Task.CompletedTask;
        }

        public Task RenameAsync(string from, string to, CancellationToken cancellationToken = default)
        {
            var fromTrim = from.TrimEnd('/');
            var toTrim = to.TrimEnd('/');
            var prefix = fromTrim + "/";

            foreach (var key in _files.Keys.Where(k => k == fromTrim || k.StartsWith(prefix, StringComparison.Ordinal)).ToList())
            {
                var moved = toTrim + key[fromTrim.Length..];
                _files[moved] = _files[key];
                _files.Remove(key);
            }

            foreach (var dir in _directories.Where(d => d == fromTrim || d.StartsWith(prefix, StringComparison.Ordinal)).ToList())
            {
                var moved = toTrim + dir[fromTrim.Length..];
                _directories.Add(moved);
                _directories.Remove(dir);
            }

            return Task.CompletedTask;
        }

        public ValueTask DisposeAsync() => ValueTask.CompletedTask;
    }
}
