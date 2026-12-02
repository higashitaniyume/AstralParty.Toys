using AstralParty.Toys.Services;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

/// <summary>多开实例外壳：不同 exe 路径 + 同一份数据目录。</summary>
public sealed class GameInstanceServiceTests
{
    [Fact]
    public void EnsureInstance_LinksExecutableAndSharesDataDirectories()
    {
        using var sandbox = new TestSandbox("ap-instance");
        var game = sandbox.EnsureDirectory("game");
        sandbox.WriteFile("game/AstralParty_CN.exe", "exe");
        sandbox.WriteFile("game/GameAssembly.dll", "dll");
        sandbox.WriteFile("game/AstralParty_CN_Data/marker.txt", "data");
        sandbox.WriteFile("game/AstralParty_ModLoader/doorstop_config.json", "{}");

        var shellExe = GameInstanceService.EnsureInstance(game, "P2");
        var shell = Path.GetDirectoryName(shellExe)!;

        try
        {
            Assert.True(File.Exists(shellExe));
            Assert.EndsWith("AstralParty_CN.exe", shellExe, StringComparison.OrdinalIgnoreCase);
            Assert.True(File.Exists(Path.Combine(shell, "GameAssembly.dll")));

            // 数据目录与加载器目录是 junction：读到的就是原目录内容。
            Assert.Equal("data", File.ReadAllText(Path.Combine(shell, "AstralParty_CN_Data", "marker.txt")));
            Assert.Equal("{}", File.ReadAllText(Path.Combine(shell, "AstralParty_ModLoader", "doorstop_config.json")));

            // 同一 profile 重复调用返回同一个外壳。
            Assert.Equal(shellExe, GameInstanceService.EnsureInstance(game, "P2"));
        }
        finally
        {
            DeleteShell(shell);
        }
    }

    [Theory]
    [InlineData(" P2 ", "bypassSteam", "P2", "1", "0")]
    [InlineData("P3", "bypassTapTap", "P3", "0", "1")]
    [InlineData("P4", "steam", "P4", "0", "0")]
    public void BuildInstanceEnvironment_SetsPerProcessProfileAndBypassFlags(
        string profile, string mode, string expectedProfile, string expectedSteam, string expectedTapTap)
    {
        var env = GameInstanceService.BuildInstanceEnvironment(profile, mode);

        Assert.Equal(expectedProfile, env["CESIUM_PROFILE"]);
        Assert.Equal(expectedSteam, env["CESIUM_STEAM_BYPASS"]);
        Assert.Equal(expectedTapTap, env["CESIUM_TAPTAP_BYPASS"]);
    }

    [Theory]
    [InlineData("4.1.14", true)]
    [InlineData("4.2.0", true)]
    [InlineData("4.1.13", false)]
    [InlineData("", false)]
    [InlineData(null, false)]
    public void SupportsPerProcessBypass_ChecksMinimumLoaderVersion(string? version, bool expected)
    {
        Assert.Equal(expected, ModManager.SupportsPerProcessBypass(version));
    }

    [Fact]
    public void FindMatchingCandidateIndex_DoesNotFallBackToTitle_WhenExePathIsKnownDifferent()
    {
        var defaultExe = @"C:\Games\AstralParty\AstralParty_CN.exe";
        var instance2Exe = @"C:\Users\Demo\AppData\Local\AstralParty.Toys\instances\5293993e\2\AstralParty_CN.exe";

        // 即使多开进程的 MainWindowTitle 没有 " · " 后缀（例如控制台窗口标题），
        // 只要已知它的 exe 路径是另一个外壳，就绝不能误判成默认档实例。
        var candidates = new (string? ExePath, string? WindowTitle)[]
        {
            (instance2Exe, instance2Exe)
        };

        Assert.Equal(-1, GameInstanceService.FindMatchingCandidateIndex(candidates, defaultExe, ""));
        Assert.Equal(0, GameInstanceService.FindMatchingCandidateIndex(candidates, instance2Exe, "2"));
    }

    [Fact]
    public void FindMatchingCandidateIndex_UsesTitleFallback_OnlyWhenExePathUnavailable()
    {
        var defaultExe = @"C:\Games\AstralParty\AstralParty_CN.exe";
        var candidates = new (string? ExePath, string? WindowTitle)[]
        {
            (null, @"C:\Users\Demo\AppData\Local\AstralParty.Toys\instances\5293993e\2\AstralParty_CN.exe"),
            (null, "AstralParty_CN · 2"),
            (null, "AstralParty_CN")
        };

        Assert.Equal(2, GameInstanceService.FindMatchingCandidateIndex(candidates, defaultExe, ""));
        Assert.Equal(1, GameInstanceService.FindMatchingCandidateIndex(candidates, defaultExe, "2"));
    }

    private static void DeleteShell(string shell)
    {
        foreach (var name in new[] { "AstralParty_CN_Data", "AstralParty_ModLoader", "AstralParty_ResourceMods", "_generated" })
        {
            var path = Path.Combine(shell, name);
            try
            {
                if (Directory.Exists(path)) Directory.Delete(path, recursive: false);
            }
            catch
            {
                // 清理失败不影响测试结论
            }
        }

        try
        {
            if (Directory.Exists(shell)) Directory.Delete(shell, recursive: true);
            var parent = Path.GetDirectoryName(shell);
            if (parent is not null && Directory.Exists(parent)) Directory.Delete(parent, recursive: false);
        }
        catch
        {
            // 忽略清理失败
        }
    }
}
