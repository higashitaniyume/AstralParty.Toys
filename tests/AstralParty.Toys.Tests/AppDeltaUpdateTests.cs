using System.Diagnostics;
using System.IO;
using System.Text;
using AstralParty.Toys.Delta;
using AstralParty.Toys.Services.App;
using AstralParty.Toys.Tests.Support;
using Microsoft.Win32;

namespace AstralParty.Toys.Tests;

/// <summary>
/// 全形态（安装版 / 便携版 / 单文件版）增量更新编解码、规划、降级与事务回滚测试。
/// </summary>
public sealed class AppDeltaUpdateTests
{
    private static byte[] MakePseudoBinary(int size, int seed)
    {
        var rng = new Random(seed);
        var buf = new byte[size];
        rng.NextBytes(buf);
        return buf;
    }

    // ============================== ZstdPatchCodec ==============================

    [Fact]
    public void ZstdPatchCodec_RoundTripsBinaryWithSmallMutations_AndShrinksDramatically()
    {
        var oldData = MakePseudoBinary(2 * 1024 * 1024, seed: 42);
        var newData = (byte[])oldData.Clone();
        // 仅改中间 4 KB 字节，模拟高熵 PE/内嵌 zip 文件的小幅版本迭代
        var mutation = MakePseudoBinary(4096, seed: 99);
        Array.Copy(mutation, 0, newData, 900_000, mutation.Length);

        var (patch, windowLog) = ZstdPatchCodec.CreatePatch(oldData, newData, compressionLevel: 5);
        Assert.True(patch.Length < 32 * 1024, $"期望 patch 远小于原文件，实际 {patch.Length} 字节");

        var restored = ZstdPatchCodec.ApplyPatch(oldData, patch, newData.Length, windowLog);
        Assert.Equal(ZstdPatchCodec.Sha256Hex(newData), ZstdPatchCodec.Sha256Hex(restored));
    }

    [Fact]
    public void ZstdPatchCodec_HandlesEmptyInputs_AndRejectsSizeMismatch()
    {
        var (patchEmpty, wlEmpty) = ZstdPatchCodec.CreatePatch(ReadOnlySpan<byte>.Empty, ReadOnlySpan<byte>.Empty);
        var restoredEmpty = ZstdPatchCodec.ApplyPatch(ReadOnlySpan<byte>.Empty, patchEmpty, 0, wlEmpty);
        Assert.Empty(restoredEmpty);

        var oldData = Encoding.UTF8.GetBytes("hello old");
        var newData = Encoding.UTF8.GetBytes("hello new world");
        var (patch, wl) = ZstdPatchCodec.CreatePatch(oldData, newData);
        Assert.Throws<InvalidOperationException>(() =>
            ZstdPatchCodec.ApplyPatch(oldData, patch, newData.Length + 1, wl));
    }

    // ============================== 目录增量 & 单文件增量 ==============================

    [Fact]
    public void DirectoryDelta_BuildAndApply_HandlesUnchangedPatchReplaceDeleteAndProtectsUninstaller()
    {
        using var sandbox = new TestSandbox("delta-dir-roundtrip");
        var oldDir = sandbox.EnsureDirectory("v1");
        var newDir = sandbox.EnsureDirectory("v2");
        var liveApp = sandbox.EnsureDirectory("live");

        var unchangedData = MakePseudoBinary(256 * 1024, seed: 1);
        var bigOld = MakePseudoBinary(1024 * 1024, seed: 2);
        var bigNew = (byte[])bigOld.Clone();
        Array.Copy(MakePseudoBinary(2048, seed: 3), 0, bigNew, 500_000, 2048);

        // v1 文件（含安装器 unins000.exe 与待废弃的 old-only.dll）
        File.WriteAllBytes(Path.Combine(oldDir, "runtime.dll"), unchangedData);
        File.WriteAllBytes(Path.Combine(oldDir, "AstralParty.Toys.dll"), bigOld);
        File.WriteAllText(Path.Combine(oldDir, "old-only.dll"), "obsolete");
        File.WriteAllText(Path.Combine(oldDir, "unins000.exe"), "inno uninstaller");

        // live 目录模拟已安装目录（拷贝自 v1）
        File.WriteAllBytes(Path.Combine(liveApp, "runtime.dll"), unchangedData);
        File.WriteAllBytes(Path.Combine(liveApp, "AstralParty.Toys.dll"), bigOld);
        File.WriteAllText(Path.Combine(liveApp, "old-only.dll"), "obsolete");
        File.WriteAllText(Path.Combine(liveApp, "unins000.exe"), "inno uninstaller");

        // v2 文件（无 old-only.dll，新增 sub/added.bin，修改 AstralParty.Toys.dll）
        File.WriteAllBytes(Path.Combine(newDir, "runtime.dll"), unchangedData);
        File.WriteAllBytes(Path.Combine(newDir, "AstralParty.Toys.dll"), bigNew);
        Directory.CreateDirectory(Path.Combine(newDir, "sub"));
        File.WriteAllText(Path.Combine(newDir, "sub", "added.bin"), "brand new");

        var deltaZip = sandbox.Combine("delta.zip");
        var summary = DeltaPackageBuilder.BuildDirectoryDelta(
            oldDir, newDir, deltaZip, "2.6.3", "2.6.4", DeltaConstants.RuntimeSelfContained);

        Assert.Equal(1, summary.UnchangedFiles);
        Assert.Equal(1, summary.PatchedFiles);
        Assert.Equal(1, summary.ReplacedFiles);
        Assert.Equal(1, summary.DeletedFiles); // unins000.exe 被自动排除，不进删除列表
        Assert.True(summary.OutputSizeBytes < 64 * 1024);

        var staging = sandbox.Combine("staging");
        var applyResult = DeltaPackageApplier.ApplyDirectoryDelta(deltaZip, liveApp, staging, expectedToVersion: "2.6.4");

        Assert.Equal(1, applyResult.PatchedFiles);
        Assert.Equal(1, applyResult.ReplacedFiles);
        Assert.Equal(new[] { "old-only.dll" }, applyResult.DeleteRelativePaths);

        // staging 只含变更和新增文件，不含未变 runtime.dll
        Assert.False(File.Exists(Path.Combine(staging, "runtime.dll")));
        Assert.Equal(ZstdPatchCodec.Sha256Hex(bigNew), ZstdPatchCodec.Sha256File(Path.Combine(staging, "AstralParty.Toys.dll")));
        Assert.Equal("brand new", File.ReadAllText(Path.Combine(staging, "sub", "added.bin")));
    }

    [Fact]
    public void DirectoryDelta_Apply_ThrowsBaseMismatch_AndCleansStagingWhenLocalFileModified()
    {
        using var sandbox = new TestSandbox("delta-dir-mismatch");
        var oldDir = sandbox.EnsureDirectory("v1");
        var newDir = sandbox.EnsureDirectory("v2");
        var liveApp = sandbox.EnsureDirectory("live");

        var bigOld = MakePseudoBinary(512 * 1024, seed: 10);
        var bigNew = (byte[])bigOld.Clone();
        bigNew[12345] ^= 0xFF;

        File.WriteAllBytes(Path.Combine(oldDir, "AstralParty.Toys.dll"), bigOld);
        File.WriteAllBytes(Path.Combine(newDir, "AstralParty.Toys.dll"), bigNew);

        var tampered = (byte[])bigOld.Clone();
        tampered[999] ^= 0x55;
        File.WriteAllBytes(Path.Combine(liveApp, "AstralParty.Toys.dll"), tampered);

        var deltaZip = sandbox.Combine("delta.zip");
        DeltaPackageBuilder.BuildDirectoryDelta(oldDir, newDir, deltaZip, "2.6.3", "2.6.4", DeltaConstants.RuntimeFrameworkDependent);

        var staging = sandbox.Combine("staging");
        Assert.Throws<DeltaBaseMismatchException>(() =>
            DeltaPackageApplier.ApplyDirectoryDelta(deltaZip, liveApp, staging, expectedToVersion: "2.6.4"));
        Assert.False(Directory.Exists(staging));
    }

    [Fact]
    public void SingleFileDelta_BuildAndApply_RoundTripsAndRejectsTamperedExe()
    {
        using var sandbox = new TestSandbox("delta-sf-roundtrip");
        var oldExe = sandbox.Combine("old.exe");
        var newExe = sandbox.Combine("new.exe");
        var oldBytes = MakePseudoBinary(1024 * 1024, seed: 21);
        var newBytes = (byte[])oldBytes.Clone();
        Array.Copy(MakePseudoBinary(1024, seed: 22), 0, newBytes, 400_000, 1024);

        File.WriteAllBytes(oldExe, oldBytes);
        File.WriteAllBytes(newExe, newBytes);

        var deltaZip = sandbox.Combine("sf-delta.zip");
        var summary = DeltaPackageBuilder.BuildSingleFileDelta(oldExe, newExe, deltaZip, "2.6.3", "2.6.4", DeltaConstants.RuntimeSelfContained);
        Assert.Equal(1, summary.PatchedFiles);
        Assert.True(summary.OutputSizeBytes < 32 * 1024);

        var patchedExe = sandbox.Combine("patched.exe");
        DeltaPackageApplier.ApplySingleFileDelta(deltaZip, oldExe, patchedExe, expectedToVersion: "2.6.4");
        Assert.Equal(ZstdPatchCodec.Sha256Hex(newBytes), ZstdPatchCodec.Sha256File(patchedExe));

        // 篡改旧 exe 后应抛出 DeltaBaseMismatchException
        var tamperedExe = sandbox.Combine("tampered.exe");
        var badBytes = (byte[])oldBytes.Clone();
        badBytes[0] ^= 0xAA;
        File.WriteAllBytes(tamperedExe, badBytes);
        Assert.Throws<DeltaBaseMismatchException>(() =>
            DeltaPackageApplier.ApplySingleFileDelta(deltaZip, tamperedExe, sandbox.Combine("out2.exe"), expectedToVersion: "2.6.4"));
    }

    // ============================== 更新规划与自动回退 ==============================

    private static AppVersionManifest ManifestWithDeltas(int minInstallerSchema = 1, long deltaDirSize = 3_000_000, long deltaSfSize = 4_000_000) => new()
    {
        Version = "2.6.4",
        ReleaseTag = "v2.6.4",
        MinInstallerSchemaVersion = minInstallerSchema,
        Packages = new AppPackageAssets
        {
            FrameworkDependentInstaller = new() { FileName = "fd-installer.exe", Url = "https://github.com/x/y/releases/download/v2.6.4/fd-installer.exe", Sha256 = "aa", Size = 36_000_000 },
            SelfContainedInstaller = new() { FileName = "sc-installer.exe", Url = "https://github.com/x/y/releases/download/v2.6.4/sc-installer.exe", Sha256 = "bb", Size = 82_000_000 },
            FrameworkDependentSingleFile = new() { FileName = "fd-sf.exe", Url = "https://github.com/x/y/releases/download/v2.6.4/fd-sf.exe", Sha256 = "cc", Size = 61_000_000 },
            SelfContainedSingleFile = new() { FileName = "sc-sf.exe", Url = "https://github.com/x/y/releases/download/v2.6.4/sc-sf.exe", Sha256 = "dd", Size = 111_000_000 },
            FrameworkDependentPortable = new() { FileName = "fd-portable.zip", Url = "https://github.com/x/y/releases/download/v2.6.4/fd-portable.zip", Sha256 = "ee", Size = 38_000_000 },
            SelfContainedPortable = new() { FileName = "sc-portable.zip", Url = "https://github.com/x/y/releases/download/v2.6.4/sc-portable.zip", Sha256 = "ff", Size = 106_000_000 }
        },
        Deltas = new List<AppDeltaPackageInfo>
        {
            new()
            {
                FromVersion = "2.6.3",
                Kind = DeltaConstants.KindDirectory,
                RuntimeKind = DeltaConstants.RuntimeSelfContained,
                FileName = "delta-sc-dir.zip",
                Url = "https://github.com/x/y/releases/download/v2.6.4/delta-sc-dir.zip",
                Sha256 = "111",
                Size = deltaDirSize,
                FullSize = 82_000_000
            },
            new()
            {
                FromVersion = "2.6.3",
                Kind = DeltaConstants.KindSingleFile,
                RuntimeKind = DeltaConstants.RuntimeSelfContained,
                FileName = "delta-sc-sf.zip",
                Url = "https://github.com/x/y/releases/download/v2.6.4/delta-sc-sf.zip",
                Sha256 = "222",
                Size = deltaSfSize,
                FullSize = 111_000_000
            }
        }
    };

    private static AppEnvironmentInfo Env(AppPackageForm form, AppRuntimeKind runtime = AppRuntimeKind.SelfContained) => new()
    {
        PackageForm = form,
        RuntimeKind = runtime,
        IsInstaller = form == AppPackageForm.Installer,
        ExePath = @"C:\Users\Demo\AppData\Local\Programs\AstralParty.Toys\AstralParty.Toys.exe"
    };

    [Fact]
    public void PlanUpdate_SelectsDeltaAcrossAllForms_AndPreservesFullFallback()
    {
        var manifest = ManifestWithDeltas();

        // 1. 安装版命中目录增量 -> 原地替换 + 保留完整安装器兜底
        var instPlan = AppUpdateService.PlanUpdate(manifest, Env(AppPackageForm.Installer), switchToInstaller: false, canWrite: _ => true, currentVersion: "2.6.3");
        Assert.True(instPlan.IsDelta);
        Assert.True(instPlan.IsInstallerInPlace);
        Assert.Equal(AppUpdateMode.ReplaceFolder, instPlan.Mode);
        Assert.Equal("delta-sc-dir.zip", instPlan.Package?.FileName);
        Assert.Equal(AppUpdateMode.Installer, instPlan.FullFallbackMode);
        Assert.Equal("sc-installer.exe", instPlan.FullFallbackPackage?.FileName);

        // 2. 便携版命中目录增量
        var portPlan = AppUpdateService.PlanUpdate(manifest, Env(AppPackageForm.Portable), switchToInstaller: false, canWrite: _ => true, currentVersion: "2.6.3");
        Assert.True(portPlan.IsDelta);
        Assert.False(portPlan.IsInstallerInPlace);
        Assert.Equal(AppUpdateMode.ReplaceFolder, portPlan.Mode);
        Assert.Equal("delta-sc-dir.zip", portPlan.Package?.FileName);
        Assert.Equal("sc-portable.zip", portPlan.FullFallbackPackage?.FileName);

        // 3. 单文件版命中单文件增量
        var sfPlan = AppUpdateService.PlanUpdate(manifest, Env(AppPackageForm.SingleFile), switchToInstaller: false, canWrite: _ => true, currentVersion: "2.6.3");
        Assert.True(sfPlan.IsDelta);
        Assert.Equal(AppUpdateMode.ReplaceExe, sfPlan.Mode);
        Assert.Equal("delta-sc-sf.zip", sfPlan.Package?.FileName);
        Assert.Equal("sc-sf.exe", sfPlan.FullFallbackPackage?.FileName);
    }

    [Fact]
    public void PlanUpdate_FallsBackToFull_WhenSchemaBumpedOrReadOnlyOrOlderBaseOrOversizedDelta()
    {
        // 安装器架构版本高于客户端常量 -> 强制走完整安装器
        var schemaBump = AppUpdateService.PlanUpdate(
            ManifestWithDeltas(minInstallerSchema: AppUpdateService.CurrentInstallerSchemaVersion + 1),
            Env(AppPackageForm.Installer), switchToInstaller: false, canWrite: _ => true, currentVersion: "2.6.3");
        Assert.False(schemaBump.IsDelta);
        Assert.Equal(AppUpdateMode.Installer, schemaBump.Mode);
        Assert.Equal("sc-installer.exe", schemaBump.Package?.FileName);

        // 安装目录无写权限 -> 回退完整安装器
        var readOnly = AppUpdateService.PlanUpdate(
            ManifestWithDeltas(), Env(AppPackageForm.Installer), switchToInstaller: false, canWrite: _ => false, currentVersion: "2.6.3");
        Assert.False(readOnly.IsDelta);
        Assert.Equal(AppUpdateMode.Installer, readOnly.Mode);

        // 跨越超过历史窗口的版本（2.5.0 不在 deltas 中） -> 自动走全量
        var oldBase = AppUpdateService.PlanUpdate(
            ManifestWithDeltas(), Env(AppPackageForm.SingleFile), switchToInstaller: false, canWrite: _ => true, currentVersion: "2.5.0");
        Assert.False(oldBase.IsDelta);
        Assert.Equal(AppUpdateMode.ReplaceExe, oldBase.Mode);
        Assert.Equal("sc-sf.exe", oldBase.Package?.FileName);

        // 增量包体积 >= 全量包 -> 不划算，自动走全量
        var oversized = AppUpdateService.PlanUpdate(
            ManifestWithDeltas(deltaDirSize: 90_000_000), Env(AppPackageForm.Installer), switchToInstaller: false, canWrite: _ => true, currentVersion: "2.6.3");
        Assert.False(oversized.IsDelta);
        Assert.Equal(AppUpdateMode.Installer, oversized.Mode);
    }

    // ============================== 脚本：删除旧文件、同步注册表与失败回滚 ==============================

    [Fact]
    public void Script_DeletesObsoleteFiles_AndSyncsInstallerRegistryVersion()
    {
        using var sandbox = new TestSandbox("delta-script-ok");
        var app = sandbox.EnsureDirectory("app");
        File.WriteAllText(Path.Combine(app, "AstralParty.Toys.exe"), "old exe");
        File.WriteAllText(Path.Combine(app, "AstralParty.Toys.dll"), "old dll");
        File.WriteAllText(Path.Combine(app, "obsolete.dll"), "remove me");
        File.WriteAllText(Path.Combine(app, "user-note.txt"), "keep me");

        var staging = sandbox.EnsureDirectory("staging");
        File.WriteAllText(Path.Combine(staging, "AstralParty.Toys.dll"), "new dll");
        var backup = sandbox.Combine("backup");
        var deleteList = new[] { "obsolete.dll" };
        AppSelfUpdater.BackupOverwrittenFiles(staging, app, backup, deleteList);

        var testRegSubKey = $@"Software\AstralPartyToysTest\{Guid.NewGuid():N}";
        var testRegFullPath = $@"HKCU\{testRegSubKey}";
        using (var k = Registry.CurrentUser.CreateSubKey(testRegSubKey))
            k.SetValue("DisplayVersion", "2.6.3");

        try
        {
            var result = sandbox.Combine("result.txt");
            using var script = AppSelfUpdater.Launch(new AppReplacePlan
            {
                ProcessId = ExitedProcessId(),
                Mode = AppUpdateMode.ReplaceFolder,
                CurrentExe = Path.Combine(app, "AstralParty.Toys.exe"),
                StagingDirectory = staging,
                AppDirectory = app,
                BackupDirectory = backup,
                DeleteRelativePaths = deleteList,
                UpdateInstallerRegistry = true,
                InstallerUninstallRegistryPath = testRegFullPath,
                ResultFile = result,
                NewVersion = "2.6.4",
                Restart = false
            }, sandbox.Root);

            Assert.True(script.WaitForExit(30000));
            Assert.Equal(new SelfUpdateOutcome("ok", "2.6.4"), AppSelfUpdater.TakeLastResult(result));
            Assert.Equal("new dll", File.ReadAllText(Path.Combine(app, "AstralParty.Toys.dll")));
            Assert.Equal("old exe", File.ReadAllText(Path.Combine(app, "AstralParty.Toys.exe"))); // 未变文件保持原样
            Assert.False(File.Exists(Path.Combine(app, "obsolete.dll"))); // 废弃旧文件已清理
            Assert.Equal("keep me", File.ReadAllText(Path.Combine(app, "user-note.txt"))); // 用户文件保留

            using var verifyKey = Registry.CurrentUser.OpenSubKey(testRegSubKey);
            Assert.Equal("2.6.4", verifyKey?.GetValue("DisplayVersion") as string);
        }
        finally
        {
            Registry.CurrentUser.DeleteSubKeyTree(testRegSubKey, throwOnMissingSubKey: false);
        }
    }

    [Fact]
    public void Script_RestoresDeletedAndOverwrittenFiles_WhenDeleteFails()
    {
        using var sandbox = new TestSandbox("delta-script-rollback");
        var app = sandbox.EnsureDirectory("app");
        var lockedPath = Path.Combine(app, "locked-obsolete.dll");
        File.WriteAllText(Path.Combine(app, "AstralParty.Toys.exe"), "old exe");
        File.WriteAllText(Path.Combine(app, "AstralParty.Toys.dll"), "old dll");
        File.WriteAllText(lockedPath, "locked old");

        var staging = sandbox.EnsureDirectory("staging");
        File.WriteAllText(Path.Combine(staging, "AstralParty.Toys.dll"), "new dll");
        File.WriteAllText(Path.Combine(staging, "newly-added.dll"), "brand new");
        var backup = sandbox.Combine("backup");
        var deleteList = new[] { "locked-obsolete.dll" };
        AppSelfUpdater.BackupOverwrittenFiles(staging, app, backup, deleteList);

        var result = sandbox.Combine("result.txt");
        // 独占锁住待删旧文件，迫使删除步骤失败并触发完整回滚
        using (var _ = new FileStream(lockedPath, FileMode.Open, FileAccess.ReadWrite, FileShare.None))
        {
            using var script = AppSelfUpdater.Launch(new AppReplacePlan
            {
                ProcessId = ExitedProcessId(),
                Mode = AppUpdateMode.ReplaceFolder,
                CurrentExe = Path.Combine(app, "AstralParty.Toys.exe"),
                StagingDirectory = staging,
                AppDirectory = app,
                BackupDirectory = backup,
                DeleteRelativePaths = deleteList,
                ResultFile = result,
                NewVersion = "2.6.4",
                Restart = false
            }, sandbox.Root);

            Assert.True(script.WaitForExit(30000));
        }

        Assert.Equal(new SelfUpdateOutcome("restored", "2.6.4"), AppSelfUpdater.TakeLastResult(result));
        Assert.Equal("old dll", File.ReadAllText(Path.Combine(app, "AstralParty.Toys.dll")));
        Assert.False(File.Exists(Path.Combine(app, "newly-added.dll")));
        Assert.Equal("locked old", File.ReadAllText(lockedPath));
    }

    private static int ExitedProcessId()
    {
        using var p = Process.Start(new ProcessStartInfo("cmd.exe", "/c exit 0") { UseShellExecute = false, CreateNoWindow = true })!;
        p.WaitForExit();
        return p.Id;
    }
}
