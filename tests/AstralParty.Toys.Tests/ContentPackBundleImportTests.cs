#nullable enable
using System.IO;
using System.IO.Compression;
using System.Text.Json;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using AstralParty.Toys.AssetEngine.Layout;
using AstralParty.Toys.Services.ResourceMods;
using AstralParty.Toys.Services.Skins;
using AstralParty.Toys.Services.Skins.ContentPatcher;
using Xunit;

namespace AstralParty.Toys.Tests;

public sealed class ContentPackBundleImportTests : IDisposable
{
    private readonly string _root;

    public ContentPackBundleImportTests()
    {
        _root = Path.Combine(Path.GetTempPath(), "ap-cp-bundle-tests-" + Guid.NewGuid().ToString("N")[..8]);
        Directory.CreateDirectory(_root);
    }

    public void Dispose()
    {
        try { if (Directory.Exists(_root)) Directory.Delete(_root, true); } catch { }
    }

    private ContentPackManager CreatePackManager()
    {
        return new ContentPackManager(
            _root,
            new SkinManager(),
            new CharacterSkinManager(),
            new AudioSkinSchemeManager());
    }

    private static void CreateTestPng(string path, byte r, byte g, byte b, int w = 32, int h = 32)
    {
        var pixels = new byte[w * h * 4];
        for (int i = 0; i < pixels.Length; i += 4)
        {
            pixels[i + 0] = b;
            pixels[i + 1] = g;
            pixels[i + 2] = r;
            pixels[i + 3] = 255;
        }
        var bmp = BitmapSource.Create(w, h, 96, 96, PixelFormats.Bgra32, null, pixels, w * 4);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var enc = new PngBitmapEncoder();
        enc.Frames.Add(BitmapFrame.Create(bmp));
        using var fs = File.Create(path);
        enc.Save(fs);
    }

    private static byte[] CreateTestPcmWav(short sampleValue, int sampleCount = 128)
    {
        var pcm = new byte[sampleCount * 2];
        for (int i = 0; i < sampleCount; i++)
        {
            pcm[i * 2] = (byte)(sampleValue & 0xFF);
            pcm[i * 2 + 1] = (byte)((sampleValue >> 8) & 0xFF);
        }
        return ContentPackBundleImporter.BuildPcm16Wav(pcm, channels: 1, sampleRate: 22050);
    }

    [Fact]
    public void ScanAndExecute_RmlZipWithMetadataLooseImagesPatchBnkAndUnsupported_ProducesCleanPack()
    {
        string gameDir = Path.Combine(_root, "game");
        Directory.CreateDirectory(gameDir);

        string srcDir = Path.Combine(_root, "src-rml");
        Directory.CreateDirectory(srcDir);
        CreateTestPng(Path.Combine(srcDir, "custom_ui.png"), 220, 40, 120);
        CreateTestPng(Path.Combine(srcDir, "UT_HandCard_10001.png"), 40, 180, 220);
        File.WriteAllBytes(Path.Combine(srcDir, "Hero@Bank@0@BGM_Lobby.patch.bnk"), CreateTestPcmWav(1200));
        File.WriteAllText(Path.Combine(srcDir, "Text@STRCard.patch.proto"), "1.1=test");
        File.WriteAllText(Path.Combine(srcDir, "mod.json"), """
            {
              "name": "测试 RML 混合包",
              "version": "2.1.0",
              "redirect": [
                { "name": "UT_Custom_Banner", "file": "custom_ui.png", "wrapType": "image" }
              ]
            }
            """);
        File.WriteAllText(Path.Combine(srcDir, "resource.json"), """
            {
              "id": "Author.RmlSample",
              "type": "rml_bundle",
              "name": "示例 RML 资源包",
              "author": "ModAuthor",
              "version": "2.1.0",
              "summary": "用于验证 bundle 解析与元信息继承",
              "license": "MIT"
            }
            """);
        File.WriteAllText(Path.Combine(srcDir, "LICENSE"), "MIT License - Copyright (c) ModAuthor");

        string zipPath = Path.Combine(_root, "sample-rml.zip");
        ZipFile.CreateFromDirectory(srcDir, zipPath);

        var mgr = CreatePackManager();
        var scanner = mgr.CreateBundleScanner();
        var importer = mgr.CreateBundleImporter();

        using var session = scanner.Scan(gameDir, new BundleScanSource
        {
            Kind = "zip",
            FilePaths = [zipPath],
            DisplayLabel = "sample-rml"
        });

        Assert.Equal("Author.RmlSample", session.Preview.Metadata.SuggestedId);
        Assert.Equal("示例 RML 资源包", session.Preview.Metadata.Name);
        Assert.Equal("ModAuthor", session.Preview.Metadata.Author);
        Assert.Equal("2.1.0", session.Preview.Metadata.Version);
        Assert.Equal("MIT", session.Preview.Metadata.License);
        Assert.Contains("MIT License", session.Preview.Metadata.LicenseText);
        Assert.Equal(2, session.Preview.Textures.Count);
        Assert.Single(session.Preview.AudioItems);
        Assert.Equal("Bgm", session.Preview.AudioItems[0].Channel);
        Assert.Contains(session.Preview.Skipped, s => s.Category.Contains("补丁", StringComparison.Ordinal));

        var result = importer.Execute(gameDir, session, new BundleImportRequest
        {
            Token = session.Token,
            TargetMode = "new",
            PackId = session.Preview.Metadata.SuggestedId,
            Name = session.Preview.Metadata.Name,
            Author = session.Preview.Metadata.Author,
            Version = session.Preview.Metadata.Version,
            Description = session.Preview.Metadata.Description,
            License = session.Preview.Metadata.License,
            IncludeTextures = true,
            IncludeAudio = true,
            IncludeAnimations = true,
            IncludeVideos = true
        });

        Assert.False(result.IsMerged);
        Assert.Equal(2, result.TextureRules);
        Assert.Equal(1, result.AudioRules);
        Assert.Equal(3, result.CreatedRules);

        var (packDir, manifest, doc) = mgr.LoadPack(gameDir, "Author.RmlSample");
        Assert.Equal("ModAuthor", manifest.Author);
        Assert.Equal("MIT", manifest.License);
        Assert.Contains(doc.Changes, c => c.Target == "Texture:UT_Custom_Banner");
        Assert.Contains(doc.Changes, c => c.Target == "Texture:UT_HandCard_10001");
        Assert.Contains(doc.Changes, c => c.Target == "Audio:BGM_Lobby" && c.Channel == "Bgm" && c.Loop == true);

        // 确认内容包是干净的：不含原始 .patch.proto 或 .patch.bnk 或 .bundle，且继承了 LICENSE.txt 与 resource.json
        Assert.True(File.Exists(Path.Combine(packDir, "resource.json")));
        Assert.True(File.Exists(Path.Combine(packDir, "LICENSE.txt")));
        Assert.Contains("MIT License", File.ReadAllText(Path.Combine(packDir, "LICENSE.txt")));
        Assert.Empty(Directory.EnumerateFiles(packDir, "*.patch.*", SearchOption.AllDirectories));
        Assert.Empty(Directory.EnumerateFiles(packDir, "*.bundle", SearchOption.AllDirectories));

        // 新建包默认启用
        var summary = mgr.ListPacks(gameDir).Single(p => p.Id == "Author.RmlSample");
        Assert.True(summary.Enabled);
    }

    [Fact]
    public void Execute_MergeMode_RespectsOverwriteExistingFlag()
    {
        string gameDir = Path.Combine(_root, "game-merge");
        var mgr = CreatePackManager();
        mgr.CreatePack(gameDir, "Existing.Pack", "已有内容包");

        string existingImg = Path.Combine(_root, "orig.png");
        CreateTestPng(existingImg, 10, 20, 30);
        mgr.SetCardImageFile(gameDir, "Existing.Pack", "UT_HandCard_10001", existingImg);

        string newCard1 = Path.Combine(_root, "card1_new.png");
        string newCard2 = Path.Combine(_root, "card2_new.png");
        CreateTestPng(newCard1, 250, 10, 10);
        CreateTestPng(newCard2, 10, 250, 10);

        using var session = new BundleScanSession
        {
            Preview = new BundleScanPreview
            {
                SourceKind = "files",
                SourceLabel = "merge-test",
                Textures =
                [
                    new BundleScannedTexture { AssetKey = "UT_HandCard_10001", Width = 32, Height = 32, IsCard = true, IsLooseImage = true, LooseImagePath = newCard1 },
                    new BundleScannedTexture { AssetKey = "UT_HandCard_10002", Width = 32, Height = 32, IsCard = true, IsLooseImage = true, LooseImagePath = newCard2 }
                ]
            }
        };
        session.Preview.Token = session.Token;

        var importer = mgr.CreateBundleImporter();

        // 默认不覆盖：跳过 10001，仅新增 10002
        var first = importer.Execute(gameDir, session, new BundleImportRequest
        {
            Token = session.Token,
            TargetMode = "merge",
            TargetPackId = "Existing.Pack",
            OverwriteExisting = false,
            IncludeTextures = true
        });
        Assert.True(first.IsMerged);
        Assert.Equal(1, first.TextureRules);
        Assert.Equal(1, first.SkippedExistingRules);

        // 勾选覆盖：两条全部写入
        var second = importer.Execute(gameDir, session, new BundleImportRequest
        {
            Token = session.Token,
            TargetMode = "merge",
            TargetPackId = "Existing.Pack",
            OverwriteExisting = true,
            IncludeTextures = true
        });
        Assert.Equal(2, second.TextureRules);
        Assert.Equal(0, second.SkippedExistingRules);

        var (_, _, doc) = mgr.LoadPack(gameDir, "Existing.Pack");
        Assert.Equal(2, doc.Changes.Count(c => c.Target.StartsWith("Texture:", StringComparison.Ordinal)));
    }

    [Fact]
    public void Execute_MultiLanguageAudio_SupportsAutoAndConfigSchemaModes()
    {
        string gameDir = Path.Combine(_root, "game-multilang");
        Directory.CreateDirectory(gameDir);
        string wavCn = Path.Combine(_root, "cn.wav");
        string wavJp = Path.Combine(_root, "jp.wav");
        byte[] cnBytes = CreateTestPcmWav(1000);
        byte[] jpBytes = CreateTestPcmWav(2500);
        File.WriteAllBytes(wavCn, cnBytes);
        File.WriteAllBytes(wavJp, jpBytes);

        BundleScanSession MakeSession()
        {
            var s = new BundleScanSession
            {
                Preview = new BundleScanPreview
                {
                    SourceKind = "files",
                    SourceLabel = "voice-pack",
                    AudioLanguages = ["Simplified Chinese", "Japanese"],
                    MultiLanguageConflictCount = 1,
                    AudioItems =
                    [
                        new BundleScannedAudio
                        {
                            ItemId = "a1",
                            BankName = "Hero_101",
                            Language = "Simplified Chinese",
                            EventName = "Voice_101_Skill",
                            ConfigId = 10101,
                            Label = "技能语音",
                            Category = "Voice",
                            Channel = "Voice",
                            IsPatchBnk = true,
                            PatchFilePath = wavCn,
                            SizeBytes = cnBytes.Length,
                            ContentHash = ContentPackBundleScanner.ComputeSha256(cnBytes)
                        },
                        new BundleScannedAudio
                        {
                            ItemId = "a2",
                            BankName = "Hero_101",
                            Language = "Japanese",
                            EventName = "Voice_101_Skill",
                            ConfigId = 10101,
                            Label = "技能语音",
                            Category = "Voice",
                            Channel = "Voice",
                            IsPatchBnk = true,
                            PatchFilePath = wavJp,
                            SizeBytes = jpBytes.Length,
                            ContentHash = ContentPackBundleScanner.ComputeSha256(jpBytes)
                        }
                    ]
                }
            };
            s.Preview.Token = s.Token;
            return s;
        }

        var mgr = CreatePackManager();
        var importer = mgr.CreateBundleImporter();

        // 模式 1：auto（优先简体中文，不建 ConfigSchema）
        using (var s1 = MakeSession())
        {
            var r1 = importer.Execute(gameDir, s1, new BundleImportRequest
            {
                Token = s1.Token,
                TargetMode = "new",
                PackId = "Voice.Auto",
                Name = "Voice Auto",
                IncludeAudio = true,
                AudioLanguageMode = "auto"
            });
            Assert.False(r1.GeneratedVoiceLanguageOption);
            var (_, m1, d1) = mgr.LoadPack(gameDir, "Voice.Auto");
            Assert.Empty(m1.ConfigSchema);
            Assert.All(d1.Changes, c => Assert.Null(c.When));
        }

        // 模式 2：config_schema（生成 VoiceLanguage 切换选项 + 带 When 条件规则）
        using (var s2 = MakeSession())
        {
            var r2 = importer.Execute(gameDir, s2, new BundleImportRequest
            {
                Token = s2.Token,
                TargetMode = "new",
                PackId = "Voice.Multi",
                Name = "Voice Multi",
                IncludeAudio = true,
                AudioLanguageMode = "config_schema"
            });
            Assert.True(r2.GeneratedVoiceLanguageOption);
            var (_, m2, d2) = mgr.LoadPack(gameDir, "Voice.Multi");
            Assert.True(m2.ConfigSchema.TryGetValue("VoiceLanguage", out var schema));
            Assert.Equal("Simplified Chinese", schema!.Default);
            Assert.Contains("Japanese", schema.AllowValues);
            Assert.Contains(d2.Changes, c => c.Target == "Audio:Voice_101_Skill" && c.When?["VoiceLanguage"] == "Simplified Chinese");
            Assert.Contains(d2.Changes, c => c.Target == "Audio:Voice_101_Skill" && c.When?["VoiceLanguage"] == "Japanese");
        }
    }

    [Fact]
    public void Execute_IncludeUnchangedToggle_FiltersOrRetainsVanillaMatchedItems()
    {
        string gameDir = Path.Combine(_root, "game-unchanged");
        Directory.CreateDirectory(gameDir);
        string imgMod = Path.Combine(_root, "mod.png");
        string imgSame = Path.Combine(_root, "same.png");
        CreateTestPng(imgMod, 255, 0, 0);
        CreateTestPng(imgSame, 0, 255, 0);

        BundleScanSession MakeSession()
        {
            var s = new BundleScanSession
            {
                Preview = new BundleScanPreview
                {
                    SourceKind = "files",
                    SourceLabel = "diff-test",
                    VanillaCompareAvailable = true,
                    Textures =
                    [
                        new BundleScannedTexture { AssetKey = "UT_HandCard_10001", Width = 32, Height = 32, IsCard = true, IsLooseImage = true, LooseImagePath = imgMod, IsUnchanged = false, VanillaStatus = "modified" },
                        new BundleScannedTexture { AssetKey = "UT_HandCard_10002", Width = 32, Height = 32, IsCard = true, IsLooseImage = true, LooseImagePath = imgSame, IsUnchanged = true, VanillaStatus = "unchanged" }
                    ]
                }
            };
            s.Preview.Token = s.Token;
            return s;
        }

        var mgr = CreatePackManager();
        var importer = mgr.CreateBundleImporter();

        using (var s1 = MakeSession())
        {
            var r1 = importer.Execute(gameDir, s1, new BundleImportRequest
            {
                Token = s1.Token,
                TargetMode = "new",
                PackId = "Diff.Filtered",
                IncludeTextures = true,
                IncludeUnchanged = false
            });
            Assert.Equal(1, r1.TextureRules);
            Assert.Equal(1, r1.SkippedUnchanged);
        }

        using (var s2 = MakeSession())
        {
            var r2 = importer.Execute(gameDir, s2, new BundleImportRequest
            {
                Token = s2.Token,
                TargetMode = "new",
                PackId = "Diff.All",
                IncludeTextures = true,
                IncludeUnchanged = true
            });
            Assert.Equal(2, r2.TextureRules);
            Assert.Equal(0, r2.SkippedUnchanged);
        }
    }

    [Fact]
    public void TryResolvePackageDirectory_AndDisposeSession_WorkCleanly()
    {
        string gameDir = Path.Combine(_root, "fake-game");
        string dataDir = Path.Combine(gameDir, "AstralParty_Data");
        Directory.CreateDirectory(Path.Combine(dataDir, "StreamingAssets", "aa"));
        File.WriteAllText(Path.Combine(dataDir, "app.info"), "feimo\nTestProduct");
        File.WriteAllText(Path.Combine(dataDir, "StreamingAssets", "aa", "settings.json"), "{\"m_CatalogLocations\":[]}");

        string prismRoot = Path.Combine(gameDir, "AstralParty_ModLoader", "prism");
        string pkgDir = Path.Combine(prismRoot, "packages", "rm-test1");
        Directory.CreateDirectory(pkgDir);
        CreateTestPng(Path.Combine(pkgDir, "UT_HandCard_10001.png"), 90, 140, 210);
        File.WriteAllText(
            Path.Combine(prismRoot, "installed.json"),
            """{"schema":1,"mods":[{"id":"rm-test1","name":"已装测试包","enabled":true,"fileCount":1}]}""");

        var rm = new ResourceModManager();
        bool found = rm.TryResolvePackageDirectory(gameDir, "rm-test1", out string resolvedDir, out var info);
        Assert.True(found);
        Assert.Equal(pkgDir, resolvedDir);
        Assert.NotNull(info);
        Assert.True(info!.Enabled);

        var mgr = CreatePackManager();
        var scanner = mgr.CreateBundleScanner();
        string? tempDir;
        using (var session = scanner.Scan(gameDir, new BundleScanSource
        {
            Kind = "resource_mod",
            DirectoryPath = resolvedDir,
            ResourceModId = info.Id,
            ResourceModName = info.Name,
            ResourceModEnabled = info.Enabled,
            DisplayLabel = info.Name
        }))
        {
            tempDir = session.TempWorkingDirectory;
            Assert.NotNull(tempDir);
            Assert.True(Directory.Exists(tempDir));
            Assert.Equal("resource_mod", session.Preview.SourceKind);
            Assert.True(session.Preview.SourceModEnabled);
            Assert.Single(session.Preview.Textures);
        }
        Assert.False(Directory.Exists(tempDir));
    }

    [Fact]
    public void Helpers_WemPcmWavAndWwiseFnv1Hash_MatchExpectedBehavior()
    {
        byte[] wav = CreateTestPcmWav(512);
        Assert.True(ContentPackBundleImporter.IsStandardPcmWav(wav));
        Assert.Equal(wav, ContentPackBundleImporter.ConvertWemToWavBytes(wav));
        Assert.False(ContentPackBundleImporter.IsStandardPcmWav([1, 2, 3, 4]));

        // FNV-1 32-bit 大小写无关哈希一致性
        uint h1 = ContentPackBundleScanner.ComputeWwiseEventHash("BGM_Lobby");
        uint h2 = ContentPackBundleScanner.ComputeWwiseEventHash("bgm_lobby");
        Assert.NotEqual(0u, h1);
        Assert.Equal(h1, h2);
        Assert.Equal("Bgm", ContentPackBundleScanner.InferAudioChannel("BGM_Battle", null));
        Assert.Equal("Voice", ContentPackBundleScanner.InferAudioChannel("Voice_101_Win", null));
        Assert.Equal("Sfx", ContentPackBundleScanner.InferAudioChannel("SE_Button", null));
    }

    [Fact]
    public void DecodeStreamedSpritePPtrKeyframes_FiltersUnusedOriginalFramesAndHandlesSentinels()
    {
        // 模拟：pptr 共有 24 帧（0..19 为未使用的原皮帧，20..23 为实际播放的自定义帧）
        // 头部写入两个负哨兵帧（后者覆盖前者），结尾写入 +Infinity 哨兵帧与另一曲线干扰项
        static uint F(float v) => BitConverter.SingleToUInt32Bits(v);
        uint[] words =
        [
            F(-float.MaxValue), 1, 0, 0, 0, 0, F(19f),
            F(-1f),             2, 1, 0, 0, 0, F(5f),  0, 0, 0, 0, F(20f),
            F(0.0333f),         1, 0, 0, 0, 0, F(21f),
            F(0.0667f),         1, 0, 0, 0, 0, F(22f),
            F(0.1000f),         1, 0, 0, 0, 0, F(23f),
            F(float.PositiveInfinity), 1, 0, 0, 0, 0, F(0f)
        ];

        var keys = ContentPackBundleScanner.DecodeStreamedSpritePPtrKeyframes(words, targetCurveIndex: 0, pptrCount: 24);
        Assert.Equal([20, 21, 22, 23], keys.Select(k => k.Index).ToArray());
        Assert.Equal(0f, keys[0].Time, 4);
        Assert.Equal(0.0333f, keys[1].Time, 4);
        Assert.Equal(0.1f, keys[3].Time, 4);

        // 截断或异常 numCurves 不崩溃
        uint[] corrupt = [F(0f), 999999u, 0];
        Assert.Empty(ContentPackBundleScanner.DecodeStreamedSpritePPtrKeyframes(corrupt, 0, 10));
    }

    [Fact]
    public void EstimateClipPlaybackFps_HandlesUniformVariableAndLongHoldGap()
    {
        var uniform = new[]
        {
            (0f, 0), (0.0333f, 1), (0.0667f, 2), (0.1000f, 3)
        };
        float uFps = ContentPackBundleScanner.EstimateClipPlaybackFps(uniform, 30f, 0.1333f, out bool uVar, out float uGap);
        Assert.Equal(30f, uFps);
        Assert.False(uVar);
        Assert.InRange(uGap, 0.033f, 0.034f);

        var mixedSpeed = new[]
        {
            (0f, 0), (0.02f, 1), (0.04f, 2), (0.06f, 3), (0.0933f, 4), (0.1267f, 5)
        };
        float mFps = ContentPackBundleScanner.EstimateClipPlaybackFps(mixedSpeed, 30f, 0.16f, out bool mVar, out float mGap);
        Assert.True(mVar);
        Assert.InRange(mGap, 0.033f, 0.034f);
        Assert.Equal(37.5f, mFps, 1);

        var holdGap = new[]
        {
            (0f, 0), (0.0333f, 1), (0.0667f, 2), (2.4667f, 3), (2.5000f, 4)
        };
        float hFps = ContentPackBundleScanner.EstimateClipPlaybackFps(holdGap, 30f, 2.5333f, out bool hVar, out float hGap);
        Assert.True(hVar);
        Assert.Equal(30f, hFps);
        Assert.Equal(2.4f, hGap, 2);
    }

    [Fact]
    public void ResolveAddressablesDirectories_IncludesGameDataAndStreamingAssets()
    {
        string gameDir = Path.Combine(_root, "addr-game");
        string dataDir = Path.Combine(gameDir, "AstralParty_CN_Data");
        string dataAa = Path.Combine(dataDir, "com.unity.addressables");
        string streamAa = Path.Combine(dataDir, "StreamingAssets", "aa");
        Directory.CreateDirectory(dataAa);
        Directory.CreateDirectory(streamAa);

        string product = "NoSuchTestProduct_" + Guid.NewGuid().ToString("N");
        var inner = new AstralGameLayout(gameDir, dataDir, "feimo", product, "3.3.0", "", "", Path.Combine(dataDir, "StreamingAssets", "aa"), []);
        var layout = new ResourceModGameLayout(gameDir, dataDir, "feimo", product, "3.3.0", "", "", inner);
        var dirs = ContentPackBundleScanner.ResolveAddressablesDirectories(gameDir, layout);
        Assert.Contains(dataAa, dirs);
        Assert.Contains(streamAa, dirs);
    }

    [RealLocalGameBundlesFact]
    public void RealLocalGameBundles_ScanVanillaDiffAndConvertAllAssetTypes()
    {
        const string realGame = @"C:\Program Files (x86)\Steam\steamapps\common\Astral Party\8vJXn6CN";
        string cacheDir = CharacterBundleCatalog.DefaultTemplateCacheDirectory(realGame);
        var catalog = new CharacterBundleCatalog(realGame, cacheDir);

        // 选取真实游戏目录中的 1 个卡面贴图 bundle、1 个角色行走动画 bundle、1 个技能视频 bundle、1 个声音库 bundle
        var sampleBundles = new List<string>();
        foreach (var key in new[] { "UT_HandCard_10001", "VSkill_Hero101", "Hero101_Walk_PC" })
        {
            var resolved = catalog.Resolve([key]);
            if (resolved.Count > 0) sampleBundles.Add(resolved[0]);
        }

        // 再定位 1 个真实 Wwise SoundBank bundle（例如 Hero_101 或小型声音库）
        var audioCatalog = new AudioSkinSchemeManager().LoadCatalog();
        var audioIndex = GameAudioIndex.TryLoad(realGame);
        if (audioIndex == null)
        {
            GameAudioIndex.Build(realGame, audioCatalog);
            audioIndex = GameAudioIndex.TryLoad(realGame);
        }
        var sampleBankBundle = audioIndex?.Banks.Values
            .OrderBy(b => b.Size)
            .FirstOrDefault(b => File.Exists(b.Bundle))?.Bundle;
        if (!string.IsNullOrEmpty(sampleBankBundle))
            sampleBundles.Add(sampleBankBundle);

        sampleBundles = sampleBundles.Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        Assert.NotEmpty(sampleBundles);

        // 使用真实游戏的 GameData 与 Protocol 目录初始化 ContentPackManager
        var mgr = new ContentPackManager(
            AppContext.BaseDirectory,
            new SkinManager(),
            new CharacterSkinManager(),
            new AudioSkinSchemeManager());
        var scanner = mgr.CreateBundleScanner();
        var importer = mgr.CreateBundleImporter();

        using var session = scanner.Scan(realGame, new BundleScanSource
        {
            Kind = "files",
            FilePaths = sampleBundles,
            DisplayLabel = "real-game-smoke"
        });

        Assert.True(session.Preview.VanillaCompareAvailable);
        // 来自原版游戏缓存的资产应当被原版比对准确标记为未改动 (IsUnchanged == true)
        if (session.Preview.Textures.Count > 0)
            Assert.Contains(session.Preview.Textures, t => t.IsUnchanged);
        if (session.Preview.Videos.Count > 0)
            Assert.Contains(session.Preview.Videos, v => v.IsUnchanged);
        if (session.Preview.AudioItems.Count > 0)
            Assert.Contains(session.Preview.AudioItems, a => a.IsUnchanged);

        // 写入临时虚拟游戏目录（不污染真实 Steam 游戏目录），开启 IncludeUnchanged 验证真实全链路解码
        string fakeOutGame = Path.Combine(_root, "real-out-game");
        Directory.CreateDirectory(fakeOutGame);

        var animAssign = new Dictionary<string, BundleAnimTargetAssignment>(StringComparer.OrdinalIgnoreCase);
        foreach (var g in session.Preview.AnimationGroups)
        {
            animAssign[g.GroupId] = new BundleAnimTargetAssignment
            {
                Enabled = true,
                HeroId = g.InferredHeroId > 0 ? g.InferredHeroId : 101,
                SkinItemId = g.InferredSkinItemId
            };
        }

        var result = importer.Execute(fakeOutGame, session, new BundleImportRequest
        {
            Token = session.Token,
            TargetMode = "new",
            PackId = "Smoke.RealBundles",
            Name = "Real Bundle Smoke",
            IncludeUnchanged = true,
            IncludeTextures = true,
            IncludeAnimations = true,
            IncludeVideos = true,
            IncludeAudio = true,
            AudioLanguageMode = "auto",
            AnimationTargets = animAssign
        });

        Assert.True(result.CreatedRules > 0);
        var (packDir, _, doc) = mgr.LoadPack(fakeOutGame, "Smoke.RealBundles");
        Assert.NotEmpty(doc.Changes);

        if (session.Preview.Textures.Count > 0)
        {
            Assert.True(result.TextureRules > 0);
            Assert.Contains(Directory.EnumerateFiles(packDir, "*.png", SearchOption.AllDirectories), f => new FileInfo(f).Length > 0);
        }
        if (session.Preview.Videos.Count > 0)
        {
            Assert.True(result.VideoRules > 0);
            var usm = Directory.EnumerateFiles(packDir, "*.usm", SearchOption.AllDirectories).First();
            Assert.Equal("CRID"u8.ToArray(), File.ReadAllBytes(usm)[..4]);
        }
        if (session.Preview.AudioItems.Count > 0)
        {
            Assert.True(result.AudioRules > 0);
            var wav = Directory.EnumerateFiles(packDir, "*.wav", SearchOption.AllDirectories).First();
            Assert.True(ContentPackBundleImporter.IsStandardPcmWav(File.ReadAllBytes(wav)));
        }
    }
}

public sealed class RealLocalGameBundlesFactAttribute : FactAttribute
{
    public RealLocalGameBundlesFactAttribute()
    {
        const string realGame = @"C:\Program Files (x86)\Steam\steamapps\common\Astral Party\8vJXn6CN";
        if (!Directory.Exists(realGame))
            Skip = "未安装本机 Steam 版游戏，跳过真实游戏 Bundle 端到端冒烟测试。";
    }
}
