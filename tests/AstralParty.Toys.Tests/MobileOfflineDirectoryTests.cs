using System.IO.Compression;
using System.Text;
using AstralParty.Toys.Mobile;
using AstralParty.Toys.Mobile.Channels;
using AstralParty.Toys.Mobile.Models;
using AstralParty.Toys.Mobile.Payload;
using AstralParty.Toys.Mobile.Services;
using AstralParty.Toys.Mobile.Targets;
using AstralParty.Toys.Services.Mobile;
using AstralParty.Toys.Tests.Support;
using Xunit;

namespace AstralParty.Toys.Tests;

public sealed class MobileOfflineDirectoryTests
{
    [Fact]
    public void ResolveLayout_SupportsAllCommonFolderShapes()
    {
        using var sandbox = new TestSandbox("ap-offline-layout");

        // 1. 直接选 files 目录
        var shapeA = sandbox.Combine("shapeA", "com.feimo.astralparty", "files");
        Directory.CreateDirectory(Path.Combine(shapeA, MobilePaths.AddressablesRelative));
        var layoutA = LocalDirectoryChannel.ResolveLayout(shapeA);
        Assert.True(layoutA.HasAddressables);
        Assert.Equal(Path.GetFullPath(shapeA), layoutA.ContainerRoot);
        Assert.Equal("com.feimo.astralparty", layoutA.DetectedAppId);

        // 2. 选 <pkg> 目录（下含 files/com.unity.addressables）
        var shapeB = sandbox.Combine("shapeB", "com.feimo.astralparty.haoyou");
        Directory.CreateDirectory(Path.Combine(shapeB, "files", MobilePaths.AddressablesRelative));
        var layoutB = LocalDirectoryChannel.ResolveLayout(shapeB);
        Assert.True(layoutB.HasAddressables);
        Assert.Equal(Path.GetFullPath(Path.Combine(shapeB, "files")), layoutB.ContainerRoot);
        Assert.Equal("com.feimo.astralparty.haoyou", layoutB.DetectedAppId);

        // 3. 直接选 com.unity.addressables 本身
        var shapeCAddr = sandbox.Combine("shapeC", "my_huawei", MobilePaths.AddressablesRelative);
        Directory.CreateDirectory(shapeCAddr);
        var layoutC = LocalDirectoryChannel.ResolveLayout(shapeCAddr);
        Assert.True(layoutC.HasAddressables);
        Assert.Equal(Path.GetFullPath(sandbox.Combine("shapeC", "my_huawei")), layoutC.ContainerRoot);

        // 4. 选包含 Android/data/<pkg>/files/com.unity.addressables 的整棵拷贝目录
        var shapeDRoot = sandbox.Combine("shapeD");
        var shapeDFiles = Path.Combine(shapeDRoot, "Android", "data", "com.jxpd.feimo.m4399", "files");
        Directory.CreateDirectory(Path.Combine(shapeDFiles, MobilePaths.AddressablesRelative));
        var layoutD = LocalDirectoryChannel.ResolveLayout(shapeDRoot);
        Assert.True(layoutD.HasAddressables);
        Assert.Equal(Path.GetFullPath(shapeDFiles), layoutD.ContainerRoot);
        Assert.Equal("com.jxpd.feimo.m4399", layoutD.DetectedAppId);

        // 5. 空目录兜底
        var shapeE = sandbox.Combine("shapeE");
        Directory.CreateDirectory(shapeE);
        var layoutE = LocalDirectoryChannel.ResolveLayout(shapeE);
        Assert.False(layoutE.HasAddressables);
        Assert.Equal(Path.GetFullPath(shapeE), layoutE.ContainerRoot);
    }

    [Fact]
    public void InstallService_OfflineTargetUsesAndroidBootstrapAndDeviceFallbackRoot()
    {
        var target = new MobileTarget
        {
            Id = "android-offline:C:\\tmp\\huawei",
            Kind = LocalDirectoryChannel.ChannelKind,
            Serial = @"C:\tmp\huawei",
            AppId = "com.feimo.astralparty",
        };

        Assert.Equal("bootstrap/CesiumLoader.Mobile.Bootstrap.dll", MobileInstallService.ResolveBootstrapPath(target.Kind));
        var fallback = MobileInstallService.ResolveFallbackLoaderRoot(target, LocalDirectoryChannel.VirtualRoot);
        Assert.Equal("/sdcard/Android/data/com.feimo.astralparty/files/CesiumLoader", fallback);
        Assert.DoesNotContain(":\\", fallback!);

        // 自定义渠道包名也应正确写入手机路径
        target.AppId = "com.jxpd.feimo.m4399";
        Assert.Equal(
            "/sdcard/Android/data/com.jxpd.feimo.m4399/files/CesiumLoader",
            MobileInstallService.ResolveFallbackLoaderRoot(target, LocalDirectoryChannel.VirtualRoot));
    }

    [Fact]
    public async Task LocalDirectoryFileSystem_RoundTripsAndBlocksPathTraversal()
    {
        using var sandbox = new TestSandbox("ap-offline-fs");
        var container = sandbox.Combine("files");
        Directory.CreateDirectory(container);

        var target = LocalDirectoryChannel.CreateTarget(container, out _);
        var channel = new LocalDirectoryChannel();

        await using var fs = await channel.OpenAsync(target);
        var root = channel.BuildRoot(target);
        Assert.Equal("files/", root);

        await fs.MakeDirectoriesAsync(root + "CesiumLoader/mods/DemoMod");
        await fs.WriteAllBytesAsync(root + "CesiumLoader/mods/DemoMod/config.json", "{\"ok\":true}"u8.ToArray());

        Assert.True(await fs.ExistsAsync(root + "CesiumLoader/mods/DemoMod/config.json"));
        Assert.Equal("{\"ok\":true}", await fs.ReadAllTextAsync(root + "CesiumLoader/mods/DemoMod/config.json"));

        var stat = await fs.StatAsync(root + "CesiumLoader/mods/DemoMod/config.json");
        Assert.NotNull(stat);
        Assert.False(stat!.IsDirectory);
        Assert.Equal(11, stat.Size);

        await fs.RenameAsync(root + "CesiumLoader/mods/DemoMod", root + "CesiumLoader/disabled_mods/DemoMod");
        Assert.False(await fs.ExistsAsync(root + "CesiumLoader/mods/DemoMod"));
        Assert.True(await fs.ExistsAsync(root + "CesiumLoader/disabled_mods/DemoMod/config.json"));

        var entries = await fs.ListDetailedAsync(root + "CesiumLoader");
        Assert.Contains(entries, e => e.Name == "disabled_mods" && e.IsDirectory);

        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            fs.ExistsAsync(root + "../../outside.txt"));
        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            fs.DeleteAsync(root));
    }

    [Fact]
    public async Task DeviceService_AddDiscoverAndRemoveOfflineDirectory_NoDuplicatesAndNonDestructive()
    {
        using var sandbox = new TestSandbox("ap-offline-service");
        var stateDir = sandbox.Combine("state");
        var phoneDir = sandbox.Combine("huawei_files");
        Directory.CreateDirectory(Path.Combine(phoneDir, MobilePaths.AddressablesRelative));

        MobileDeviceService? service = null;
        var channel = new LocalDirectoryChannel(() => service!.GetTargets());
        service = new MobileDeviceService(stateDir, [channel]);

        var (added, layout) = service.AddOfflineDirectory(phoneDir);
        Assert.True(layout.HasAddressables);
        Assert.Equal(LocalDirectoryChannel.ChannelKind, added.Kind);
        Assert.Equal(LocalDirectoryChannel.BuildTargetId(phoneDir), added.Id);

        // 刷新发现：保持在线且绝不产生重复条目
        await service.DiscoverAsync();
        var single = Assert.Single(service.GetTargets());
        Assert.Equal(added.Id, single.Id);
        Assert.True(single.Online);

        // 重复添加同一目录仍幂等
        service.AddOfflineDirectory(phoneDir);
        Assert.Single(service.GetTargets());

        // 移除目录记录不删除磁盘上的实际文件
        Assert.True(service.RemoveTarget(added.Id));
        Assert.Empty(service.GetTargets());
        Assert.True(Directory.Exists(phoneDir));

        // 再加回来并删掉磁盘目录 -> DiscoverAsync 自动标离线
        var (reAdded, _) = service.AddOfflineDirectory(phoneDir);
        Directory.Delete(phoneDir, recursive: true);
        await service.DiscoverAsync();
        var afterDelete = Assert.Single(service.GetTargets());
        Assert.Equal(reAdded.Id, afterDelete.Id);
        Assert.False(afterDelete.Online);
    }

    [Fact]
    public async Task OfflineExportService_PacksPatchedBundleAndLoaderFilesWithoutLogsOrUnrelatedBundles()
    {
        using var sandbox = new TestSandbox("ap-offline-export");
        var container = sandbox.Combine("huawei_files");
        var loaderDir = Path.Combine(container, MobilePaths.LoaderRelative);
        var bootDir = Path.Combine(loaderDir, "bootstrap");
        var modDir = Path.Combine(loaderDir, "mods", "DemoMod");
        var logsDir = Path.Combine(loaderDir, "logs");
        Directory.CreateDirectory(bootDir);
        Directory.CreateDirectory(modDir);
        Directory.CreateDirectory(logsDir);

        File.WriteAllBytes(Path.Combine(bootDir, MobileInstallService.BootDll), "fake-boot"u8.ToArray());
        File.WriteAllText(Path.Combine(modDir, "config.json"), "{\"enabled\":true}");
        File.WriteAllText(Path.Combine(logsDir, "bootstrap.log"), "should-not-pack");
        File.WriteAllText(Path.Combine(loaderDir, ".aspatoys-write-probe"), "");

        // 模拟两个 bundle：只把目标记录的那个打进去，无关的 bundle 不打入
        var targetBundleDir = Path.Combine(container, "com.unity.addressables", "AssetBundles", "outer-code", "inner-code");
        var otherBundleDir = Path.Combine(container, "com.unity.addressables", "AssetBundles", "outer-tex", "inner-tex");
        Directory.CreateDirectory(targetBundleDir);
        Directory.CreateDirectory(otherBundleDir);
        File.WriteAllBytes(Path.Combine(targetBundleDir, "__data"), "patched-bundle-bytes"u8.ToArray());
        File.WriteAllBytes(Path.Combine(otherBundleDir, "__data"), new byte[1024]);

        var target = LocalDirectoryChannel.CreateTarget(container, out _, "HuaweiMate", "com.feimo.astralparty");
        target.BundleOuter = "outer-code";
        target.InstalledInner = "inner-code";

        var outZip = sandbox.Combine("out", "HuaweiMate_files_patch.zip");
        var result = await MobileOfflineExportService.ExportAsync(target, outZip);

        Assert.True(result.Ok, result.Message);
        Assert.True(File.Exists(outZip));
        Assert.Equal("outer-code", result.BundleOuter);
        Assert.Equal("inner-code", result.BundleInner);

        using var zip = ZipFile.OpenRead(outZip);
        var entries = zip.Entries.Select(e => e.FullName).ToHashSet(StringComparer.Ordinal);
        Assert.Contains("files/com.unity.addressables/AssetBundles/outer-code/inner-code/__data", entries);
        Assert.Contains("files/CesiumLoader/bootstrap/CesiumLoader.Mobile.Bootstrap.dll", entries);
        Assert.Contains("files/CesiumLoader/mods/DemoMod/config.json", entries);
        Assert.DoesNotContain("files/com.unity.addressables/AssetBundles/outer-tex/inner-tex/__data", entries);
        Assert.DoesNotContain("files/CesiumLoader/logs/bootstrap.log", entries);
        Assert.DoesNotContain("files/CesiumLoader/.aspatoys-write-probe", entries);
    }

    [Fact]
    public async Task DeployPayload_OnOfflineDirectory_WritesAndroidBootstrapLayout()
    {
        using var sandbox = new TestSandbox("ap-offline-deploy");
        var container = sandbox.Combine("offline_root");
        Directory.CreateDirectory(Path.Combine(container, MobilePaths.AddressablesRelative));

        var payloadDir = sandbox.Combine("payload");
        Directory.CreateDirectory(Path.Combine(payloadDir, "bootstrap"));
        Directory.CreateDirectory(Path.Combine(payloadDir, "sdk"));
        File.WriteAllBytes(Path.Combine(payloadDir, "bootstrap", MobilePayload.BootstrapFile), "boot-bytes"u8.ToArray());
        File.WriteAllBytes(
            Path.Combine(payloadDir, "sdk", "CesiumLoader.SDK.dll"),
            Encoding.ASCII.GetBytes("stub-" + MobilePayload.MobileCapableMarker));
        File.WriteAllText(Path.Combine(payloadDir, "loader.json"), "{\"version\":\"4.2.5\"}");

        var target = LocalDirectoryChannel.CreateTarget(container, out _);
        var channel = new LocalDirectoryChannel(() => [target]);
        var installStore = new MobileInstallStore(sandbox.Combine("mobile"));
        var targetStore = new MobileTargetStore(sandbox.Combine("state"));
        targetStore.Upsert(target);
        var install = new MobileInstallService(channel, installStore, targetStore);

        var res = await install.DeployPayloadAsync(target, payloadDir);
        Assert.True(res.Ok, res.Message);
        Assert.True(File.Exists(Path.Combine(container, "CesiumLoader", "bootstrap", MobilePayload.BootstrapFile)));
        Assert.True(File.Exists(Path.Combine(container, "CesiumLoader", "sdk", "CesiumLoader.SDK.dll")));
    }
}
