using System.Reflection;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using AstralParty.Toys.Services.App;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

public sealed class ReleaseWorkflowTests
{
    [Fact]
    public void ProjectVersion_MatchesAssemblyAndHasChangelogEntry()
    {
        var project = XDocument.Load(Path.Combine(TestPaths.AppSourceDirectory, "AstralParty.Toys.csproj"));
        var version = project.Descendants("Version").Single().Value;
        Assert.True(Regex.IsMatch(version, @"^\d+\.\d+\.\d+$"), $"版本号格式不对：{version}");
        Assert.Equal(version + ".0", project.Descendants("AssemblyVersion").Single().Value);
        Assert.Equal(version + ".0", project.Descendants("FileVersion").Single().Value);

        var changelog = File.ReadAllText(Path.GetFullPath(Path.Combine(
            TestPaths.AppSourceDirectory, "..", "..", "CHANGELOG.md")));
        Assert.Contains($"## [v{version}]", changelog);
    }

    [Fact]
    public void Release_DoesNotGenerateNotesOrSpecialCaseVersion220()
    {
        var workflow = ReadWorkflow();
        Assert.Contains("generate_release_notes: false", workflow);
        Assert.Contains("prerelease: ${{ contains(github.ref_name, '-') }}", workflow);
        Assert.DoesNotContain("github.ref_name == 'v2.2.0'", workflow);
    }

    [Fact]
    public void Release_EmbedsTheWholeLatestLoaderPackage()
    {
        var workflow = ReadWorkflow();
        Assert.Contains("releases/latest/download/cesium-loader.zip", workflow);
        Assert.DoesNotContain("cesium-default-skins.zip", workflow);
        // 整包内嵌：拷进 Resources\ModLoader\cesium-loader.zip，并按包内清单校验
        Assert.Contains("Resources/ModLoader", workflow);
        Assert.Contains("cesium-loader.json", workflow);
        // 不再逐文件同步，也不再单独同步加载器版本号 / 更新日志（都在运行时从包里读）
        Assert.DoesNotContain("loader-changelog.md", workflow);
        Assert.DoesNotContain("BuiltInMods.props", workflow);
    }

    [Fact]
    public void Release_ManifestListsEveryPackageForm()
    {
        // 单文件版和便携版的原地更新靠 version.json 里的这几项
        var workflow = ReadWorkflow();
        foreach (var key in new[] { "frameworkDependentInstaller", "selfContainedInstaller", "frameworkDependentSingleFile", "selfContainedSingleFile", "frameworkDependentPortable", "selfContainedPortable" })
            Assert.Contains(key, workflow);
        Assert.Contains("*-self-contained-single-file.exe", workflow);
        Assert.Contains("*-framework-dependent-portable.zip", workflow);
    }

    /// <summary>
    /// version.json 里的字段名必须和客户端读它的属性名一致：写错一个，
    /// 旧客户端会忽略、新客户端拿到空值，所有单文件版/便携版用户就都只能手动下载了。
    /// </summary>
    [Fact]
    public void Release_ManifestKeysMatchTheClientPackageFields()
    {
        var workflow = ReadWorkflow();
        var workflowKeys = Regex.Matches(workflow, @"^\s*([A-Za-z][A-Za-z0-9]*)\s*=\s*""\*-", RegexOptions.Multiline)
            .Select(m => m.Groups[1].Value)
            .ToArray();
        var clientKeys = typeof(AppPackageAssets)
            .GetProperties()
            .Select(p => p.GetCustomAttribute<JsonPropertyNameAttribute>()?.Name)
            .Where(n => !string.IsNullOrEmpty(n))
            .Select(n => n!)
            .ToArray();

        Assert.NotEmpty(workflowKeys);
        Assert.Equal(clientKeys.OrderBy(k => k), workflowKeys.OrderBy(k => k));
    }

    [Fact]
    public void Release_AndInstallerScript_ExtractSingleVersionSafely()
    {
        var workflow = ReadWorkflow();
        var installerScript = File.ReadAllText(Path.GetFullPath(Path.Combine(
            TestPaths.AppSourceDirectory, "..", "..", "installer", "Build-Installer.ps1")));

        Assert.DoesNotContain("PropertyGroup.Version", workflow);
        Assert.DoesNotContain("PropertyGroup.Version", installerScript);
        Assert.Contains("SelectSingleNode('/Project/PropertyGroup/Version')", workflow);
        Assert.Contains("SelectSingleNode('/Project/PropertyGroup/Version')", installerScript);
    }

    [Fact]
    public void Release_GeneratesDeltaPackagesAndPublishesSchemaVersion()
    {
        var workflow = ReadWorkflow();
        Assert.Contains("tools/DeltaBuilder/DeltaBuilder.csproj", workflow);
        Assert.Contains("minInstallerSchemaVersion", workflow);
        Assert.Contains("deltas = [object[]]$deltas.ToArray()", workflow);
        Assert.Contains("*-delta-*.zip", workflow);
        // 安装版与便携版必须出自同一个 directory publish 任务，确保逐字节一致从而命中目录增量补丁
        Assert.Contains("framework-directory", workflow);
        Assert.Contains("self-contained-directory", workflow);
        Assert.DoesNotContain("- framework-installer", workflow);
        Assert.DoesNotContain("- self-contained-installer", workflow);
    }

    private static string ReadWorkflow() => File.ReadAllText(Path.GetFullPath(Path.Combine(
        TestPaths.AppSourceDirectory, "..", "..", ".github", "workflows", "release.yml")));
}
