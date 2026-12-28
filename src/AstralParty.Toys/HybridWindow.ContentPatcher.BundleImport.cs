#nullable enable
using System.Diagnostics;
using System.IO;
using System.Text.Json;
using AstralParty.Toys.Services.Skins;
using AstralParty.Toys.Services.Skins.ContentPatcher;
using Microsoft.Win32;

namespace AstralParty.Toys;

public partial class HybridWindow
{
    private readonly object _cpBundleGate = new();
    private BundleScanSession? _cpBundleSession;
    private CancellationTokenSource? _cpBundleCts;
    private bool _cpBundleBusy;

    private void DisposeCpBundleImportSession()
    {
        lock (_cpBundleGate)
        {
            try { _cpBundleCts?.Cancel(); } catch { }
            _cpBundleCts?.Dispose();
            _cpBundleCts = null;
            _cpBundleSession?.Dispose();
            _cpBundleSession = null;
            _cpBundleBusy = false;
        }
    }

    private async Task<bool> HandleContentPatcherBundleMessageAsync(string type, JsonElement root)
    {
        switch (type)
        {
            case "cpBundleListResourceMods":
            {
                var game = _modManager.GetStatus().GameDirectory ?? "";
                var status = string.IsNullOrWhiteSpace(game) ? null : _resourceModManager.GetStatus(game);
                var mods = (status?.Mods ?? [])
                    .Select(m => new
                    {
                        id = m.Id,
                        name = m.Name,
                        enabled = m.Enabled,
                        size = m.Size,
                        bundleCount = m.BundleCount,
                        author = m.Author ?? "",
                        version = m.Version ?? "",
                        summary = m.Summary ?? "",
                        license = m.License ?? ""
                    })
                    .ToList();
                Post(new { type = "cpBundleResourceMods", payload = new { mods } });
                return true;
            }
            case "cpBundlePickFiles":
            {
                var game = RequireModGameDirectory();
                var dialog = new OpenFileDialog
                {
                    Title = "选择 Unity Bundle 或包含 Bundle 的压缩包",
                    Filter = "Bundle 资源或压缩包 (*.bundle;*.zip;__data)|*.bundle;*.zip;__data|Unity Bundle (*.bundle;__data)|*.bundle;__data|压缩包 (*.zip)|*.zip|所有文件 (*.*)|*.*",
                    Multiselect = true,
                    CheckFileExists = true
                };
                if (dialog.ShowDialog(this) != true || dialog.FileNames.Length == 0)
                    return true;

                var files = dialog.FileNames;
                bool isSingleZip = files.Length == 1 && files[0].EndsWith(".zip", StringComparison.OrdinalIgnoreCase);
                string label = files.Length == 1
                    ? Path.GetFileNameWithoutExtension(files[0])
                    : $"{Path.GetFileName(files[0])} 等 {files.Length} 个文件";
                if (string.IsNullOrWhiteSpace(label))
                    label = Path.GetFileName(files[0]);

                await StartCpBundleScanAsync(game, new BundleScanSource
                {
                    Kind = isSingleZip ? "zip" : "files",
                    FilePaths = files,
                    DisplayLabel = label
                });
                return true;
            }
            case "cpBundleScanResourceMod":
            {
                var game = RequireModGameDirectory();
                var modId = GetStr(root, "modId");
                if (!_resourceModManager.TryResolvePackageDirectory(game, modId, out var dir, out var info) || info is null)
                    throw new InvalidOperationException("找不到指定的已安装 Bundle 包，请刷新后重试。");

                await StartCpBundleScanAsync(game, new BundleScanSource
                {
                    Kind = "resource_mod",
                    DirectoryPath = dir,
                    ResourceModId = info.Id,
                    ResourceModName = info.Name,
                    ResourceModEnabled = info.Enabled,
                    DisplayLabel = info.Name
                });
                return true;
            }
            case "cpBundleExecuteImport":
            {
                var game = RequireModGameDirectory();
                if (!root.TryGetProperty("request", out var reqEl) || reqEl.ValueKind != JsonValueKind.Object)
                    throw new InvalidOperationException("缺少导入配置参数。");

                var request = JsonSerializer.Deserialize<BundleImportRequest>(
                                  reqEl.GetRawText(),
                                  new JsonSerializerOptions { PropertyNameCaseInsensitive = true })
                              ?? throw new InvalidOperationException("导入配置格式无效。");

                await ExecuteCpBundleImportAsync(game, request);
                return true;
            }
            case "cpBundleCancel":
            {
                bool keepSession = root.TryGetProperty("keepSession", out var ksEl) && ksEl.ValueKind == JsonValueKind.True;
                lock (_cpBundleGate)
                {
                    try { _cpBundleCts?.Cancel(); } catch { }
                    if (!keepSession)
                    {
                        _cpBundleSession?.Dispose();
                        _cpBundleSession = null;
                    }
                }
                return true;
            }
            default:
                return false;
        }
    }

    private async Task StartCpBundleScanAsync(string gameDirectory, BundleScanSource source)
    {
        CancellationTokenSource cts;
        lock (_cpBundleGate)
        {
            if (_cpBundleBusy)
            {
                Post(new { type = "toast", message = "正在解析或导入其它 Bundle 包，请稍候或先取消。" });
                return;
            }
            _cpBundleBusy = true;
            try { _cpBundleCts?.Cancel(); } catch { }
            _cpBundleCts?.Dispose();
            _cpBundleSession?.Dispose();
            _cpBundleSession = null;
            cts = new CancellationTokenSource();
            _cpBundleCts = cts;
        }

        string scanToken = Guid.NewGuid().ToString("N");
        Post(new
        {
            type = "cpBundleProgress",
            payload = new
            {
                token = scanToken,
                phase = "scanning",
                percent = 2,
                current = 0,
                total = 1,
                stage = $"正在准备扫描「{source.DisplayLabel}」…",
                sourceLabel = source.DisplayLabel,
                sourceKind = source.Kind
            }
        });

        try
        {
            var sw = Stopwatch.StartNew();
            long lastSentMs = -1000;
            var scanner = _contentPacks.CreateBundleScanner();

            var session = await Task.Run(() => scanner.Scan(
                gameDirectory,
                source,
                p =>
                {
                    long now = sw.ElapsedMilliseconds;
                    if (p.Percent < 100 && (now - lastSentMs) < 60) return;
                    lastSentMs = now;
                    Post(new
                    {
                        type = "cpBundleProgress",
                        payload = new
                        {
                            token = scanToken,
                            phase = p.Phase,
                            percent = p.Percent,
                            current = p.Current,
                            total = p.Total,
                            stage = p.Stage,
                            sourceLabel = source.DisplayLabel,
                            sourceKind = source.Kind
                        }
                    });
                },
                cts.Token), cts.Token);

            lock (_cpBundleGate)
            {
                if (cts.IsCancellationRequested)
                {
                    session.Dispose();
                    return;
                }
                _cpBundleSession = session;
            }

            Post(new
            {
                type = "cpBundleScanned",
                payload = new
                {
                    ok = true,
                    preview = session.Preview
                }
            });
        }
        catch (OperationCanceledException)
        {
            Post(new
            {
                type = "cpBundleScanned",
                payload = new { ok = false, cancelled = true, error = "已取消扫描。" }
            });
        }
        catch (Exception ex)
        {
            _skinsLogger.LogWarning(ex, "Content Patcher 扫描 Bundle 包失败：{Message}", ex.Message);
            Post(new
            {
                type = "cpBundleScanned",
                payload = new { ok = false, cancelled = false, error = ex.Message }
            });
        }
        finally
        {
            lock (_cpBundleGate)
            {
                if (ReferenceEquals(_cpBundleCts, cts))
                {
                    _cpBundleCts = null;
                    _cpBundleBusy = false;
                }
                cts.Dispose();
            }
        }
    }

    private async Task ExecuteCpBundleImportAsync(string gameDirectory, BundleImportRequest request)
    {
        BundleScanSession? session;
        CancellationTokenSource cts;

        lock (_cpBundleGate)
        {
            if (_cpBundleBusy)
            {
                Post(new { type = "toast", message = "当前已有正在执行的 Bundle 转换任务。" });
                return;
            }
            if (_cpBundleSession == null || !string.Equals(_cpBundleSession.Token, request.Token, StringComparison.Ordinal))
            {
                Post(new
                {
                    type = "cpBundleImported",
                    payload = new { ok = false, error = "扫描会话已失效，请重新选择 Bundle 包。" }
                });
                return;
            }
            session = _cpBundleSession;
            _cpBundleBusy = true;
            cts = new CancellationTokenSource();
            _cpBundleCts = cts;
        }

        Post(new
        {
            type = "cpBundleProgress",
            payload = new
            {
                token = session.Token,
                phase = "importing",
                percent = 1,
                current = 0,
                total = 1,
                stage = "准备转换并写入内容包…",
                sourceLabel = session.Preview.SourceLabel,
                sourceKind = session.Preview.SourceKind
            }
        });

        try
        {
            var sw = Stopwatch.StartNew();
            long lastSentMs = -1000;
            var importer = _contentPacks.CreateBundleImporter();

            var result = await Task.Run(() => importer.Execute(
                gameDirectory,
                session,
                request,
                p =>
                {
                    long now = sw.ElapsedMilliseconds;
                    if (p.Percent < 100 && (now - lastSentMs) < 60) return;
                    lastSentMs = now;
                    Post(new
                    {
                        type = "cpBundleProgress",
                        payload = new
                        {
                            token = session.Token,
                            phase = p.Phase,
                            percent = p.Percent,
                            current = p.Current,
                            total = p.Total,
                            stage = p.Stage,
                            sourceLabel = session.Preview.SourceLabel,
                            sourceKind = session.Preview.SourceKind
                        }
                    });
                },
                cts.Token), cts.Token);

            lock (_cpBundleGate)
            {
                if (ReferenceEquals(_cpBundleSession, session))
                {
                    _cpBundleSession.Dispose();
                    _cpBundleSession = null;
                }
            }

            PushCpOverview(gameDirectory);
            if (result.SourceModEnabled && !string.IsNullOrEmpty(result.SourceModId))
                await PushResourceModStatusAsync();
            Post(new
            {
                type = "cpBundleImported",
                payload = new { ok = true, result }
            });
            Post(new
            {
                type = "toast",
                message = result.IsMerged
                    ? $"已向内容包「{result.PackName}」追加 {result.CreatedRules} 条规则。"
                    : $"已从 Bundle 解析生成内容包「{result.PackName}」（{result.CreatedRules} 条规则）。"
            });
        }
        catch (OperationCanceledException)
        {
            Post(new
            {
                type = "cpBundleImported",
                payload = new { ok = false, cancelled = true, error = "已取消导入，未写入目标内容包。" }
            });
        }
        catch (Exception ex)
        {
            _skinsLogger.LogError(ex, "Bundle 转换为 Content Patcher 内容包失败：{Message}", ex.Message);
            Post(new
            {
                type = "cpBundleImported",
                payload = new { ok = false, cancelled = false, error = ex.Message }
            });
        }
        finally
        {
            lock (_cpBundleGate)
            {
                if (ReferenceEquals(_cpBundleCts, cts))
                {
                    _cpBundleCts = null;
                    _cpBundleBusy = false;
                }
                cts.Dispose();
            }
        }
    }
}
