using System.Diagnostics;
using System.Runtime.InteropServices;
using AstralParty.Toys.Services.Common;
using AstralParty.Toys.Services.Game;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

public sealed class ToysStorageServiceTests
{
    [DllImport("kernel32.dll", EntryPoint = "CreateHardLinkW", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool CreateHardLinkW(string lpFileName, string lpExistingFileName, IntPtr lpSecurityAttributes);

    [Fact]
    public void Inspect_CoversWebView2InstancesDocDirsAndLegacyRoots()
    {
        using var sb = new TestSandbox("toys-storage-inspect");
        var dataRoot = sb.EnsureDirectory("docs", "AstralParty.Toys");
        var localRoot = sb.EnsureDirectory("local", "AstralParty.Toys");
        var legacyDocs = sb.EnsureDirectory("docs", "AstralPartyReplays");
        var legacyRoaming = sb.EnsureDirectory("roaming", "AstralParty.Toys");
        var tempRoot = sb.EnsureDirectory("temp");
        var currentBase = sb.EnsureDirectory("temp", ".net", "AstralParty.Toys", "v255");

        sb.WriteFile("local/AstralParty.Toys/WebView2/EBWebView/Default/Cache/c1.bin", new byte[1200]);
        sb.WriteFile("local/AstralParty.Toys/workshop-covers/old.webp", new byte[300]);
        sb.WriteFile("temp/.net/AstralParty.Toys/v240/old.dll", new byte[500]);
        sb.WriteFile("temp/.net/AstralParty.Toys/v255/current.dll", new byte[900]);

        sb.WriteFile("docs/AstralParty.Toys/cache/workshop/mod1.webp", new byte[400]);
        sb.WriteFile("docs/AstralParty.Toys/cache/hub-avatars/u1.png", new byte[250]);
        sb.WriteFile("docs/AstralParty.Toys/logs/toys-2026.log", new byte[150]);
        sb.WriteFile("docs/AstralParty.Toys/replays/1001/1001", new byte[800]);
        sb.WriteFile("docs/AstralParty.Toys/backgrounds/bg.png", new byte[600]);
        sb.WriteFile("docs/AstralParty.Toys/install-history/hist.json", new byte[100]);
        sb.WriteFile("docs/AstralParty.Toys/tools/ffmpeg.exe", new byte[700]);
        sb.WriteFile("docs/AstralParty.Toys/mobile/payload.zip", new byte[350]);
        sb.WriteFile("docs/AstralParty.Toys/speedhack/speedhack_config.json", new byte[80]);
        sb.WriteFile("docs/AstralParty.Toys/state/game-profiles.json", new byte[90]);
        sb.WriteFile("docs/AstralParty.Toys/AstralParty.Toys.Config.json", new byte[60]);
        sb.WriteFile("docs/AstralPartyReplays/old-replay.dat", new byte[200]);
        sb.WriteFile("roaming/AstralParty.Toys/old-cfg.json", new byte[50]);

        var status = ToysStorageService.Inspect(
            gameDirectory: null,
            dataRoot: dataRoot,
            localDataRoot: localRoot,
            legacyDocumentsRoot: legacyDocs,
            legacyRoamingRoot: legacyRoaming,
            tempRoot: tempRoot,
            currentBaseDir: currentBase,
            isGameRunning: () => false);

        Assert.True(status.Available);
        Assert.Contains(status.Items, i => i.Id == ToysStorageService.ItemWebView2 && i.Bytes == 1200 && i.SafeToClean);
        Assert.Contains(status.Items, i => i.Id == ToysStorageService.ItemInstances);
        Assert.Contains(status.Items, i => i.Id == ToysStorageService.ItemLocalLegacy && i.Bytes == 300);
        Assert.Contains(status.Items, i => i.Id == ToysStorageService.ItemTempExtract && i.Bytes == 500);
        Assert.Contains(status.Items, i => i.Id == ToysStorageService.ItemCacheWorkshop && i.Bytes == 400);
        Assert.Contains(status.Items, i => i.Id == ToysStorageService.ItemCacheHubAvatars && i.Bytes == 250);
        Assert.Contains(status.Items, i => i.Id == ToysStorageService.ItemLogs && i.Bytes == 150);
        Assert.Contains(status.Items, i => i.Id == ToysStorageService.ItemReplays && i.Bytes == 800 && i.Risk == "caution");
        Assert.Contains(status.Items, i => i.Id == ToysStorageService.ItemBackgrounds && i.Bytes == 600);
        Assert.Contains(status.Items, i => i.Id == ToysStorageService.ItemInstallHistory && i.Bytes == 100 && i.Risk == "warning");
        Assert.Contains(status.Items, i => i.Id == ToysStorageService.ItemTools && i.Bytes == 700);
        Assert.Contains(status.Items, i => i.Id == ToysStorageService.ItemMobile && i.Bytes == 350);
        Assert.Contains(status.Items, i => i.Id == ToysStorageService.ItemSpeedhack && i.Bytes == 80 && i.Risk == "warning");
        Assert.Contains(status.Items, i => i.Id == ToysStorageService.ItemStateConfig && i.Bytes == 150 && !i.SafeToClean && i.Risk == "protected");
        Assert.Contains(status.Items, i => i.Id == ToysStorageService.ItemLegacyDocs && i.Bytes == 200);
        Assert.Contains(status.Items, i => i.Id == ToysStorageService.ItemLegacyRoaming && i.Bytes == 50);
    }

    [Fact]
    public async Task InspectAndClean_InstancesHardLinkAndJunction_PreservesMainGameFiles()
    {
        using var sb = new TestSandbox("toys-storage-instances");
        var gameDir = sb.EnsureDirectory("game");
        var gameDataDir = sb.EnsureDirectory("game", "AstralParty_CN_Data");
        var gameExe = sb.WriteFile("game/AstralParty_CN.exe", new byte[2048]);
        var gameAsset = sb.WriteFile("game/AstralParty_CN_Data/sharedassets0.assets", new byte[1024]);

        var dataRoot = sb.EnsureDirectory("docs", "AstralParty.Toys");
        var localRoot = sb.EnsureDirectory("local", "AstralParty.Toys");
        var shellDir = sb.EnsureDirectory("local", "AstralParty.Toys", "instances", "hash1", "p2");
        var shellExe = Path.Combine(shellDir, "AstralParty_CN.exe");
        var shellJunction = Path.Combine(shellDir, "AstralParty_CN_Data");

        try
        {
            Assert.True(CreateHardLinkW(shellExe, gameExe, IntPtr.Zero));
            using (var proc = Process.Start(new ProcessStartInfo("cmd.exe", $"/c mklink /J \"{shellJunction}\" \"{gameDataDir}\"")
            {
                CreateNoWindow = true,
                UseShellExecute = false
            }))
            {
                proc!.WaitForExit();
                Assert.Equal(0, proc.ExitCode);
            }

            var status = ToysStorageService.Inspect(
                gameDirectory: gameDir,
                dataRoot: dataRoot,
                localDataRoot: localRoot,
                legacyDocumentsRoot: sb.Combine("docs", "Old"),
                legacyRoamingRoot: sb.Combine("roaming", "Old"),
                tempRoot: sb.Combine("temp"),
                currentBaseDir: sb.Combine("temp", "cur"),
                isGameRunning: () => false);

            var inst = Assert.Single(status.Items, i => i.Id == ToysStorageService.ItemInstances);
            Assert.True(inst.Exists);
            Assert.True(inst.SafeToClean);
            Assert.True(inst.IsHardLinked);
            Assert.Equal(1, inst.HardLinkFileCount);
            Assert.Equal(2048, inst.HardLinkBytes);
            Assert.Equal(1, inst.JunctionCount);
            Assert.Equal(0, inst.Bytes);
            Assert.Equal(2048, inst.ApparentBytes);

            var cleanRes = await ToysStorageService.CleanAsync(
                new[] { ToysStorageService.ItemInstances },
                toRecycleBin: false,
                gameDirectory: gameDir,
                dataRoot: dataRoot,
                localDataRoot: localRoot,
                legacyDocumentsRoot: sb.Combine("docs", "Old"),
                legacyRoamingRoot: sb.Combine("roaming", "Old"),
                tempRoot: sb.Combine("temp"),
                currentBaseDir: sb.Combine("temp", "cur"),
                isGameRunning: () => false);

            Assert.True(cleanRes.Ok, cleanRes.Message);
            Assert.False(File.Exists(shellExe));
            Assert.False(Directory.Exists(shellJunction));
            Assert.True(File.Exists(gameExe));
            Assert.True(File.Exists(gameAsset));
        }
        finally
        {
            try
            {
                if (Directory.Exists(shellJunction) && GameDataMigrationService.IsDirectoryReparsePoint(shellJunction))
                    Directory.Delete(shellJunction, false);
            }
            catch { }
        }
    }

    [Fact]
    public async Task Clean_WhenCancelledMidway_StopsRemainingFiles()
    {
        using var sb = new TestSandbox("toys-storage-cancel");
        var dataRoot = sb.EnsureDirectory("docs", "AstralParty.Toys");
        var localRoot = sb.EnsureDirectory("local", "AstralParty.Toys");

        var files = Enumerable.Range(0, 8)
            .Select(i => sb.WriteFile($"docs/AstralParty.Toys/cache/workshop/img-{i}.webp", new byte[512]))
            .ToList();

        using var cts = new CancellationTokenSource();
        var progress = new Progress<GameDataMigrationProgress>(p =>
        {
            if (p.CopiedFiles >= 1 && !cts.IsCancellationRequested)
                cts.Cancel();
        });

        var result = await ToysStorageService.CleanAsync(
            new[] { ToysStorageService.ItemCacheWorkshop },
            toRecycleBin: false,
            progress: progress,
            cancellationToken: cts.Token,
            dataRoot: dataRoot,
            localDataRoot: localRoot,
            legacyDocumentsRoot: sb.Combine("docs", "Old"),
            legacyRoamingRoot: sb.Combine("roaming", "Old"),
            tempRoot: sb.Combine("temp"),
            currentBaseDir: sb.Combine("temp", "cur"),
            isGameRunning: () => false);

        Assert.True(result.Cancelled);
        Assert.False(result.Ok);
        Assert.True(result.DeletedFiles >= 1);
        Assert.Contains(files, File.Exists);
    }

    [Fact]
    public async Task InspectAndClean_ModLoaderBreakdown_ExcludesFromToysTotalAndPreservesProtected()
    {
        using var sb = new TestSandbox("toys-storage-modloader");
        var dataRoot = sb.EnsureDirectory("docs", "AstralParty.Toys");
        var localRoot = sb.EnsureDirectory("local", "AstralParty.Toys");
        var gameDir = sb.EnsureDirectory("game");

        sb.WriteFile("docs/AstralParty.Toys/cache/workshop/w1.webp", new byte[300]);
        sb.WriteFile("game/version.dll", new byte[120]);
        sb.WriteFile("game/CesiumLoader.dll", new byte[280]);
        sb.WriteFile("game/AstralParty_ModLoader/sdk/CesiumLoader.SDK.dll", new byte[200]);
        sb.WriteFile("game/AstralParty_ModLoader/mods/DemoMod/DemoMod.dll", new byte[500]);
        sb.WriteFile("game/AstralParty_ModLoader/skins/default/card.png", new byte[600]);
        sb.WriteFile("game/AstralParty_ModLoader/audio-cache/101.ogg", new byte[700]);
        sb.WriteFile("game/AstralParty_ModLoader/logs/bootstrap.log", new byte[150]);
        sb.WriteFile("game/AstralParty_ModLoader/dumps/crash.dmp", new byte[900]);
        sb.WriteFile("game/AstralParty_ModLoader/custom-note.txt", new byte[80]);

        var status = ToysStorageService.Inspect(
            gameDirectory: gameDir,
            dataRoot: dataRoot,
            localDataRoot: localRoot,
            legacyDocumentsRoot: sb.Combine("docs", "Old"),
            legacyRoamingRoot: sb.Combine("roaming", "Old"),
            tempRoot: sb.Combine("temp"),
            currentBaseDir: sb.Combine("temp", "cur"),
            isGameRunning: () => false);

        // 工具自身占用与 ModLoader 占用分开统计，不重复计入工具数据总计
        Assert.Equal(300, status.TotalBytes);
        Assert.NotNull(status.ModLoader);
        var ml = status.ModLoader!;
        Assert.True(ml.Available);
        Assert.True(ml.Installed);
        Assert.Equal(Path.Combine(gameDir, "AstralParty_ModLoader"), ml.LoaderRoot);
        Assert.Equal(120 + 280 + 200 + 500 + 600 + 700 + 150 + 900 + 80, ml.TotalBytes);
        Assert.Equal(700 + 150 + 900, ml.ReclaimableBytes);

        var mods = Assert.Single(ml.Items, i => i.Id == ToysStorageService.ItemModLoaderMods);
        Assert.False(mods.SafeToClean);
        Assert.Equal("protected", mods.Risk);

        var runtime = Assert.Single(ml.Items, i => i.Id == ToysStorageService.ItemModLoaderRuntime);
        Assert.Equal(120 + 280 + 200, runtime.Bytes);
        Assert.False(runtime.SafeToClean);

        var audioCache = Assert.Single(ml.Items, i => i.Id == ToysStorageService.ItemModLoaderAudioCache);
        Assert.Equal(700, audioCache.Bytes);
        Assert.True(audioCache.SafeToClean);
        Assert.False(audioCache.DefaultSelected);

        var dumps = Assert.Single(ml.Items, i => i.Id == ToysStorageService.ItemModLoaderDumps);
        Assert.Equal(900, dumps.Bytes);
        Assert.True(dumps.SafeToClean);
        Assert.True(dumps.DefaultSelected);

        var cleanRes = await ToysStorageService.CleanAsync(
            new[] { ToysStorageService.ItemModLoaderAudioCache, ToysStorageService.ItemModLoaderDumps },
            toRecycleBin: false,
            gameDirectory: gameDir,
            dataRoot: dataRoot,
            localDataRoot: localRoot,
            legacyDocumentsRoot: sb.Combine("docs", "Old"),
            legacyRoamingRoot: sb.Combine("roaming", "Old"),
            tempRoot: sb.Combine("temp"),
            currentBaseDir: sb.Combine("temp", "cur"),
            isGameRunning: () => false);

        Assert.True(cleanRes.Ok, cleanRes.Message);
        Assert.False(File.Exists(sb.Combine("game", "AstralParty_ModLoader", "audio-cache", "101.ogg")));
        Assert.True(Directory.Exists(sb.Combine("game", "AstralParty_ModLoader", "audio-cache")));
        Assert.False(Directory.Exists(sb.Combine("game", "AstralParty_ModLoader", "dumps")));
        Assert.True(File.Exists(sb.Combine("game", "AstralParty_ModLoader", "mods", "DemoMod", "DemoMod.dll")));
        Assert.True(File.Exists(sb.Combine("game", "version.dll")));
        Assert.NotNull(cleanRes.Status?.ModLoader);
        Assert.Equal(120 + 280 + 200 + 500 + 600 + 150 + 80, cleanRes.Status!.ModLoader!.TotalBytes);
    }

    [Fact]
    public void Inspect_ModLoaderContentPacks_CountsPackSizesAndExcludesFromOther()
    {
        using var sb = new TestSandbox("toys-storage-content-packs");
        var dataRoot = sb.EnsureDirectory("docs", "AstralParty.Toys");
        var localRoot = sb.EnsureDirectory("local", "AstralParty.Toys");
        var gameDir = sb.EnsureDirectory("game");

        var manifestAlpha = System.Text.Encoding.UTF8.GetBytes("{\"id\":\"pack.alpha\",\"name\":\"星趴主题包\"}");
        var manifestBeta = System.Text.Encoding.UTF8.GetBytes("{\"id\":\"pack.beta\",\"name\":\"角色立绘包\"}");
        sb.WriteFile("game/AstralParty_ModLoader/content-packs/pack.alpha/manifest.json", manifestAlpha);
        sb.WriteFile("game/AstralParty_ModLoader/content-packs/pack.alpha/assets/card.png", new byte[2048]);
        sb.WriteFile("game/AstralParty_ModLoader/content-packs/pack.beta/manifest.json", manifestBeta);
        sb.WriteFile("game/AstralParty_ModLoader/content-packs/pack.beta/assets/hero.usm", new byte[4096]);
        sb.WriteFile("game/AstralParty_ModLoader/custom-note.txt", new byte[64]);

        var expectedContentPackBytes = manifestAlpha.Length + 2048 + manifestBeta.Length + 4096;

        var status = ToysStorageService.Inspect(
            gameDirectory: gameDir,
            dataRoot: dataRoot,
            localDataRoot: localRoot,
            legacyDocumentsRoot: sb.Combine("docs", "Old"),
            legacyRoamingRoot: sb.Combine("roaming", "Old"),
            tempRoot: sb.Combine("temp"),
            currentBaseDir: sb.Combine("temp", "cur"),
            isGameRunning: () => false);

        var ml = Assert.IsType<ModLoaderStorageStatus>(status.ModLoader);
        Assert.True(ml.Installed);
        Assert.Equal(expectedContentPackBytes + 64, ml.TotalBytes);

        var cp = Assert.Single(ml.Items, i => i.Id == ToysStorageService.ItemModLoaderContentPacks);
        Assert.Equal(expectedContentPackBytes, cp.Bytes);
        Assert.Equal(4, cp.FileCount);
        Assert.False(cp.SafeToClean);
        Assert.Equal("protected", cp.Risk);
        Assert.NotNull(cp.Notice);
        Assert.Contains("共 2 个内容包", cp.Notice);
        Assert.Contains("角色立绘包", cp.Notice);
        Assert.Contains("星趴主题包", cp.Notice);
        // 体积大的包排在前面
        Assert.True(cp.Notice!.IndexOf("角色立绘包", StringComparison.Ordinal) <
                    cp.Notice!.IndexOf("星趴主题包", StringComparison.Ordinal));

        var other = Assert.Single(ml.Items, i => i.Id == ToysStorageService.ItemModLoaderOther);
        Assert.Equal(64, other.Bytes);
    }
}
