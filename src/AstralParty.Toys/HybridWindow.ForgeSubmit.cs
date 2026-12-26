using System.IO;
using System.Text.Json;
using AstralParty.Toys.Models;
using AstralParty.Toys.Services.Modding;

namespace AstralParty.Toys;

/// <summary>
/// Forge 市场投稿与投稿管理桥接：功能模组直链/ZIP/DLL 投稿、大体积资源包增量/分片投稿、
/// 投稿状态追踪与撤回、以及 Content Patcher 一键打包直通市场投稿。
/// </summary>
public partial class HybridWindow
{
    private async Task<bool> HandleForgeSubmitMessageAsync(string type, JsonElement root, string baseUrl, string requestId)
    {
        switch (type)
        {
            // ---------------- 功能模组投稿 ----------------

            case "forgeModSubmitConfig":
            {
                var data = await _forgeApi.GetModSubmissionConfigAsync(baseUrl, TryGetActiveForgeToken());
                Post(new { type = "forgeModSubmitConfig", payload = new { requestId, data } });
                return true;
            }

            case "forgeModSubmitInspectUrl":
            {
                var token = RequireActiveForgeToken();
                var url = GetForgeString(root, "url");
                var data = await _forgeApi.InspectModUrlAsync(baseUrl, token, url);
                Post(new { type = "forgeModSubmitDraft", payload = new { requestId, baseUrl, data } });
                return true;
            }

            case "forgeModSubmitPickAndUpload":
            {
                var token = RequireActiveForgeToken();
                var picked = PickSingleFile("选择模组包 (.zip) 或单文件模组 (.dll)", "模组文件 (*.zip;*.dll)|*.zip;*.dll");
                if (string.IsNullOrEmpty(picked))
                {
                    Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = false, cancelled = true } });
                    return true;
                }
                var fallbackUrl = GetForgeString(root, "url");
                var data = await _forgeApi.UploadModPackageAsync(baseUrl, token, picked, fallbackUrl);
                Post(new { type = "forgeModSubmitDraft", payload = new { requestId, baseUrl, fileName = Path.GetFileName(picked), data } });
                return true;
            }

            case "forgeModSubmitReplacePackage":
            {
                var token = RequireActiveForgeToken();
                var submissionId = GetForgeString(root, "id");
                var url = GetForgeString(root, "url");
                string? picked = null;
                if (string.IsNullOrWhiteSpace(url))
                {
                    picked = PickSingleFile("选择替换的模组包 (.zip / .dll)", "模组文件 (*.zip;*.dll)|*.zip;*.dll");
                    if (string.IsNullOrEmpty(picked))
                    {
                        Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = false, cancelled = true } });
                        return true;
                    }
                }
                var data = await _forgeApi.ReplaceModSubmissionPackageAsync(baseUrl, token, submissionId, picked, url);
                Post(new { type = "forgeModSubmitDraft", payload = new { requestId, baseUrl, data } });
                Post(new { type = "toast", message = "已更新投稿包文件。" });
                return true;
            }

            case "forgeModSubmitUpdate":
            {
                var token = RequireActiveForgeToken();
                var id = GetForgeString(root, "id");
                var body = root.GetProperty("payload");
                var data = await _forgeApi.UpdateModSubmissionAsync(baseUrl, token, id, body);
                Post(new { type = "forgeModSubmitDraft", payload = new { requestId, baseUrl, data } });
                Post(new { type = "toast", message = "已保存投稿修改。" });
                return true;
            }

            case "forgeModSubmitPickCover":
            {
                var token = RequireActiveForgeToken();
                var id = GetForgeString(root, "id");
                var picked = PickSingleFile("选择模组封面图片（建议 16:9，<= 8 MB）", "图片文件 (*.png;*.jpg;*.jpeg;*.webp)|*.png;*.jpg;*.jpeg;*.webp");
                if (string.IsNullOrEmpty(picked))
                {
                    Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = false, cancelled = true } });
                    return true;
                }
                var data = await _forgeApi.UploadModSubmissionCoverAsync(baseUrl, token, id, picked);
                Post(new { type = "forgeModSubmitDraft", payload = new { requestId, baseUrl, data } });
                Post(new { type = "toast", message = "已上传投稿封面。" });
                return true;
            }

            case "forgeModSubmitDeleteCover":
            {
                var token = RequireActiveForgeToken();
                var id = GetForgeString(root, "id");
                var data = await _forgeApi.DeleteModSubmissionCoverAsync(baseUrl, token, id);
                Post(new { type = "forgeModSubmitDraft", payload = new { requestId, baseUrl, data } });
                return true;
            }

            case "forgeModSubmitConfirm":
            {
                var token = RequireActiveForgeToken();
                var body = root.GetProperty("payload");
                var data = await _forgeApi.SubmitModSubmissionAsync(baseUrl, token, body);
                Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = true, data } });
                Post(new { type = "toast", message = "模组投稿已提交至审核队列！" });
                return true;
            }

            // ---------------- 资源包投稿（分片 / 增量上传） ----------------

            case "forgeResSubmitConfig":
            {
                var token = RequireActiveForgeToken();
                var data = await _forgeApi.GetResourceSubmissionConfigAsync(baseUrl, token);
                Post(new { type = "forgeResSubmitConfig", payload = new { requestId, data } });
                return true;
            }

            case "forgeResSubmitPickAndUpload":
            {
                var token = RequireActiveForgeToken();
                var resourceType = GetForgeString(root, "resourceType", "content_pack");
                var targetResourceId = GetForgeString(root, "targetResourceId");
                var useDelta = GetForgeBool(root, "useDelta", fallback: true);
                var existingPath = GetForgeString(root, "filePath");

                var filePath = !string.IsNullOrWhiteSpace(existingPath) && File.Exists(existingPath)
                    ? existingPath
                    : PickSingleFile("选择资源模组包 (.zip)", "资源包 (*.zip)|*.zip");

                if (string.IsNullOrEmpty(filePath))
                {
                    Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = false, cancelled = true } });
                    return true;
                }

                ObserveTask(
                    RunForgeResourceUploadAsync(baseUrl, token, filePath, resourceType, targetResourceId, useDelta, requestId),
                    _workshopLogger,
                    "上传资源包投稿");
                return true;
            }

            case "forgeResSubmitCancelUpload":
                _forgeUploadCts?.Cancel();
                Post(new { type = "forgeResUploadProgress", payload = new { active = false, phase = "cancelled", message = "已取消上传。" } });
                return true;

            case "forgeResSubmitInspectUrl":
            {
                var token = RequireActiveForgeToken();
                var resourceType = GetForgeString(root, "resourceType", "content_pack");
                var url = GetForgeString(root, "url");
                var host = GetForgeBool(root, "host", fallback: true);
                var targetResourceId = GetForgeString(root, "targetResourceId");

                ObserveTask(
                    RunForgeResourceUrlInspectAsync(baseUrl, token, resourceType, url, host, targetResourceId, requestId),
                    _workshopLogger,
                    "校验资源包外链");
                return true;
            }

            case "forgeResSubmitPickPreview":
            {
                var token = RequireActiveForgeToken();
                var id = GetForgeString(root, "id");
                var caption = GetForgeString(root, "caption");
                var picked = PickSingleFile("选择预览图片（最多 8 张，<= 8 MB）", "图片文件 (*.png;*.jpg;*.jpeg;*.webp)|*.png;*.jpg;*.jpeg;*.webp");
                if (string.IsNullOrEmpty(picked))
                {
                    Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = false, cancelled = true } });
                    return true;
                }
                var data = await _forgeApi.UploadResourceSubmissionPreviewAsync(baseUrl, token, id, picked, caption);
                Post(new { type = "forgeResSubmitDraft", payload = new { requestId, baseUrl, data } });
                Post(new { type = "toast", message = "已上传预览图片。" });
                return true;
            }

            case "forgeResSubmitDeletePreview":
            {
                var token = RequireActiveForgeToken();
                var id = GetForgeString(root, "id");
                var sha = GetForgeString(root, "sha");
                var data = await _forgeApi.DeleteResourceSubmissionPreviewAsync(baseUrl, token, id, sha);
                Post(new { type = "forgeResSubmitDraft", payload = new { requestId, baseUrl, data } });
                return true;
            }

            case "forgeResSubmitUpdate":
            {
                var token = RequireActiveForgeToken();
                var id = GetForgeString(root, "id");
                var body = root.GetProperty("payload");
                var data = await _forgeApi.UpdateResourceSubmissionAsync(baseUrl, token, id, body);
                Post(new { type = "forgeResSubmitDraft", payload = new { requestId, baseUrl, data } });
                Post(new { type = "toast", message = "已保存资源投稿修改。" });
                return true;
            }

            case "forgeResSubmitConfirm":
            {
                var token = RequireActiveForgeToken();
                var id = GetForgeString(root, "id");
                var body = root.GetProperty("payload");
                var data = await _forgeApi.SubmitResourceSubmissionAsync(baseUrl, token, id, body);
                Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = true, data } });
                Post(new { type = "toast", message = "资源包投稿已提交至审核队列！" });
                return true;
            }

            // ---------------- 我的投稿列表 / 详情 / 撤回 ----------------

            case "forgeSubmissionsList":
            {
                var token = RequireActiveForgeToken();
                var modTask = _forgeApi.ListMyModSubmissionsAsync(baseUrl, token);
                var resTask = _forgeApi.ListMyResourceSubmissionsAsync(baseUrl, token);
                await Task.WhenAll(modTask, resTask);
                Post(new
                {
                    type = "forgeSubmissionsList",
                    payload = new { requestId, baseUrl, mods = modTask.Result, resources = resTask.Result }
                });
                return true;
            }

            case "forgeSubmissionDetail":
            {
                var token = RequireActiveForgeToken();
                var kind = GetForgeString(root, "kind", "mod");
                var id = GetForgeString(root, "id");
                var data = kind == "resource"
                    ? await _forgeApi.GetResourceSubmissionAsync(baseUrl, token, id)
                    : await _forgeApi.GetModSubmissionAsync(baseUrl, token, id);
                Post(new { type = "forgeSubmissionDetail", payload = new { requestId, baseUrl, kind, data } });
                return true;
            }

            case "forgeSubmissionWithdraw":
            {
                var token = RequireActiveForgeToken();
                var kind = GetForgeString(root, "kind", "mod");
                var id = GetForgeString(root, "id");
                if (kind == "resource")
                    await _forgeApi.WithdrawResourceSubmissionAsync(baseUrl, token, id);
                else
                    await _forgeApi.WithdrawModSubmissionAsync(baseUrl, token, id);

                Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = true, kind, id } });
                Post(new { type = "toast", message = "已撤回该投稿。" });
                return true;
            }

            // ---------------- Content Patcher 一键打包直通市场投稿 ----------------

            case "forgeCpExportAndSubmit":
            {
                var game = RequireModGameDirectory();
                var packId = GetForgeString(root, "packId");
                ResourcePackageMetadata? marketMeta = null;
                if (root.TryGetProperty("metadata", out var metaEl) && metaEl.ValueKind == JsonValueKind.Object)
                {
                    marketMeta = JsonSerializer.Deserialize<ResourcePackageMetadata>(
                        metaEl.GetRawText(),
                        new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
                }

                var stagingDir = Path.Combine(ToysPaths.WorkshopCacheDirectory, "submit-staging");
                Directory.CreateDirectory(stagingDir);
                var safeName = string.IsNullOrWhiteSpace(marketMeta?.Id) ? packId : marketMeta!.Id;
                foreach (var ch in Path.GetInvalidFileNameChars())
                    safeName = safeName.Replace(ch, '_');
                var zipPath = Path.Combine(stagingDir, $"{safeName}-{DateTimeOffset.UtcNow:yyyyMMddHHmmss}.zip");

                await Task.Run(() => _contentPacks.ExportZip(game, packId, zipPath, marketMeta));
                if (marketMeta is not null) PushCpOverview(game);

                Post(new
                {
                    type = "forgeCpStagedForSubmit",
                    payload = new
                    {
                        requestId,
                        filePath = zipPath,
                        fileName = Path.GetFileName(zipPath),
                        fileSize = new FileInfo(zipPath).Length,
                        resourceType = "content_pack",
                        metadata = marketMeta
                    }
                });
                Post(new { type = "toast", message = "已打包内容包，正在跳转到市场投稿页…" });
                return true;
            }
        }

        return false;
    }

    private async Task RunForgeResourceUploadAsync(
        string baseUrl,
        string token,
        string filePath,
        string resourceType,
        string? targetResourceId,
        bool useDelta,
        string requestId)
    {
        _forgeUploadCts?.Cancel();
        _forgeUploadCts?.Dispose();
        _forgeUploadCts = new CancellationTokenSource();
        var ct = _forgeUploadCts.Token;

        var progress = new Progress<ForgeUploadProgress>(p =>
        {
            Post(new
            {
                type = "forgeResUploadProgress",
                payload = new
                {
                    active = true,
                    phase = p.Phase,
                    message = p.Message,
                    percent = Math.Round(p.Percent, 1),
                    completedSteps = p.CompletedSteps,
                    totalSteps = p.TotalSteps,
                    reusedBytes = p.ReusedBytes,
                    uploadBytes = p.UploadBytes
                }
            });
        });

        try
        {
            var result = await _forgeApi.UploadResourcePackageAndInspectAsync(
                baseUrl,
                token,
                filePath,
                resourceType,
                string.IsNullOrWhiteSpace(targetResourceId) ? null : targetResourceId,
                useDelta,
                progress,
                ct);

            Post(new { type = "forgeResUploadProgress", payload = new { active = false, phase = "done", percent = 100, message = "上传并校验完成！" } });
            Post(new { type = "forgeResSubmitDraft", payload = new { requestId, baseUrl, fileName = Path.GetFileName(filePath), data = result.RawJson } });
        }
        catch (OperationCanceledException)
        {
            Post(new { type = "forgeResUploadProgress", payload = new { active = false, phase = "cancelled", message = "上传已取消。" } });
        }
        catch (Exception ex)
        {
            _workshopLogger.LogWarning(ex, "资源包上传或校验失败：{File}", Path.GetFileName(filePath));
            Post(new { type = "forgeResUploadProgress", payload = new { active = false, phase = "error", error = ex.Message, message = ex.Message } });
            Post(new { type = "forgeActionResult", payload = new { requestId, action = "forgeResSubmitPickAndUpload", ok = false, error = ex.Message } });
        }
    }

    private async Task RunForgeResourceUrlInspectAsync(
        string baseUrl,
        string token,
        string resourceType,
        string url,
        bool host,
        string? targetResourceId,
        string requestId)
    {
        _forgeUploadCts?.Cancel();
        _forgeUploadCts?.Dispose();
        _forgeUploadCts = new CancellationTokenSource();
        var ct = _forgeUploadCts.Token;

        var progress = new Progress<ForgeUploadProgress>(p =>
        {
            Post(new
            {
                type = "forgeResUploadProgress",
                payload = new { active = true, phase = p.Phase, message = p.Message, percent = Math.Round(p.Percent, 1) }
            });
        });

        try
        {
            Post(new { type = "forgeResUploadProgress", payload = new { active = true, phase = "inspecting", percent = 20, message = "已提交外链，等待服务端抓取与校验…" } });
            var queued = await _forgeApi.InspectResourceUrlAsync(
                baseUrl, token, resourceType, url, host, string.IsNullOrWhiteSpace(targetResourceId) ? null : targetResourceId, ct);
            var submissionId = queued.TryGetProperty("id", out var idEl) ? idEl.GetString() ?? "" : "";
            var result = await _forgeApi.WaitForResourceInspectionAsync(baseUrl, token, submissionId, progress, ct);

            Post(new { type = "forgeResUploadProgress", payload = new { active = false, phase = "done", percent = 100, message = "外链校验通过！" } });
            Post(new { type = "forgeResSubmitDraft", payload = new { requestId, baseUrl, data = result.RawJson } });
        }
        catch (OperationCanceledException)
        {
            Post(new { type = "forgeResUploadProgress", payload = new { active = false, phase = "cancelled", message = "校验等待已取消。" } });
        }
        catch (Exception ex)
        {
            Post(new { type = "forgeResUploadProgress", payload = new { active = false, phase = "error", error = ex.Message, message = ex.Message } });
            Post(new { type = "forgeActionResult", payload = new { requestId, action = "forgeResSubmitInspectUrl", ok = false, error = ex.Message } });
        }
    }
}
