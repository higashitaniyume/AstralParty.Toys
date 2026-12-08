using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

/// <summary>
/// 安装器（installer/Setup.iss）的接线：安装目录必须为空（已有安装升级除外），
/// 静默安装也拦，协议注册受安装选项控制。编译本身由 CI 的 Inno Setup 完成，这里只守文本接线。
/// </summary>
public sealed class InstallerTests
{
    private static string ReadSetup() => File.ReadAllText(Path.GetFullPath(Path.Combine(
        TestPaths.AppSourceDirectory, "..", "..", "installer", "Setup.iss")));

    [Fact]
    public void Installer_RejectsNonEmptyFolderUnlessItIsExistingInstall()
    {
        var setup = ReadSetup();

        Assert.Contains("function IsDirectoryEmpty", setup);
        Assert.Contains("function IsExistingToysInstall", setup);
        Assert.Contains("unins000.exe", setup);
        Assert.Contains("The selected folder is not empty", setup);

        // 向导选目录页：空目录检查要在写权限探针之前（探针文件本身会让空目录变非空）
        var nextButton = setup.IndexOf("function NextButtonClick", StringComparison.Ordinal);
        var emptyCheck = setup.IndexOf("IsDirectoryEmpty(Directory)", nextButton, StringComparison.Ordinal);
        var probe = setup.IndexOf("ForceDirectories(Directory)", nextButton, StringComparison.Ordinal);
        Assert.True(nextButton >= 0 && emptyCheck > nextButton && probe > emptyCheck,
            "空目录检查应在 ForceDirectories 探针之前");
    }

    [Fact]
    public void Installer_SilentInstallAlsoRejectsNonEmptyFolder()
    {
        var setup = ReadSetup();

        // 静默安装不走选目录页，PrepareToInstall 要再查一次且不得包含阻塞式 MsgBox
        var prepareStart = setup.IndexOf("function PrepareToInstall", StringComparison.Ordinal);
        var prepareEnd = setup.IndexOf("function ClearDirectoryContents", prepareStart, StringComparison.Ordinal);
        Assert.True(prepareStart >= 0 && prepareEnd > prepareStart);

        var prepareBody = setup[prepareStart..prepareEnd];
        Assert.Contains("IsDirectoryEmpty(Directory)", prepareBody);
        Assert.Contains("IsExistingToysInstall(Directory)", prepareBody);
        Assert.Contains("IsProtectedDirectory(Directory)", prepareBody);
        Assert.DoesNotContain("MsgBox(", prepareBody);
        Assert.DoesNotContain("DeleteFile(", prepareBody);
        Assert.DoesNotContain("DelTree(", prepareBody);
    }

    [Fact]
    public void Installer_GuardsProtectedDirectoriesAndClearsInSsInstall()
    {
        var setup = ReadSetup();

        // 高危目录硬拦截与旧安装/便携版身份核验
        Assert.Contains("function NormalizeDir", setup);
        Assert.Contains("function IsProtectedDirectory", setup);
        Assert.Contains("function IsExistingToysPortable", setup);
        Assert.Contains("function IsClearableToysDirectory", setup);
        Assert.Contains("InstallLocation", setup);

        // 交互确认默认选 No，且 Ready 页提示清空目录
        var nextStart = setup.IndexOf("function NextButtonClick", StringComparison.Ordinal);
        var nextEnd = setup.IndexOf("function UpdateReadyMemo", nextStart, StringComparison.Ordinal);
        Assert.True(nextStart >= 0 && nextEnd > nextStart);
        var nextBody = setup[nextStart..nextEnd];
        Assert.Contains("if WizardSilent then Exit;", nextBody);
        Assert.Contains("MB_YESNO or MB_DEFBUTTON2", nextBody);
        Assert.Contains("ShouldClearTargetDir := True", nextBody);
        Assert.Contains("function UpdateReadyMemo", setup);
        Assert.Contains("will be deleted before installing", setup);

        // 清空动作位于 CurStepChanged(ssInstall)（晚于 CloseApplications）
        var stepStart = setup.IndexOf("procedure CurStepChanged", StringComparison.Ordinal);
        Assert.True(stepStart >= 0);
        var stepBody = setup[stepStart..];
        Assert.Contains("CurStep <> ssInstall", stepBody);
        Assert.Contains("ClearDirectoryContents", stepBody);
        Assert.Contains("IsProtectedDirectory(TargetDir)", stepBody);
        Assert.Contains("Abort;", stepBody);
    }
}
