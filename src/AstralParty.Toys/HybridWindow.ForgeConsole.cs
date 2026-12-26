using System.Text.Json;

namespace AstralParty.Toys;

/// <summary>
/// Forge 作者控制台桥接：总览、我的模组与资源包详情/编辑/版本说明/下架/封面画廊/文档同步、
/// 下载趋势统计、存储配额与访客私密留言。
/// </summary>
public partial class HybridWindow
{
    private async Task<bool> HandleForgeConsoleMessageAsync(string type, JsonElement root, string baseUrl, string requestId)
    {
        switch (type)
        {
            case "forgeConsoleOverview":
            {
                var token = RequireActiveForgeToken();
                var days = GetForgeInt(root, "days", 30);
                var modsTask = _forgeApi.ListAuthorModsAsync(baseUrl, token);
                var resTask = _forgeApi.ListAuthorResourcesAsync(baseUrl, token);
                var statsTask = _forgeApi.GetAuthorOverviewStatsAsync(baseUrl, token, days);
                var storageTask = _forgeApi.GetAuthorStorageAsync(baseUrl, token);
                var modSubsTask = _forgeApi.ListMyModSubmissionsAsync(baseUrl, token);
                var resSubsTask = _forgeApi.ListMyResourceSubmissionsAsync(baseUrl, token);

                await Task.WhenAll(modsTask, resTask, statsTask, storageTask, modSubsTask, resSubsTask);
                var mediaCache = BuildAndQueueForgeMediaCache(
                    baseUrl,
                    modCovers: ExtractForgeItemCovers(modsTask.Result),
                    resourceCovers: ExtractForgeItemCovers(resTask.Result));
                Post(new
                {
                    type = "forgeConsoleOverview",
                    payload = new
                    {
                        requestId,
                        baseUrl,
                        mods = modsTask.Result,
                        resources = resTask.Result,
                        stats = statsTask.Result,
                        storage = storageTask.Result,
                        modSubmissions = modSubsTask.Result,
                        resourceSubmissions = resSubsTask.Result,
                        mediaCache
                    }
                });
                return true;
            }

            case "forgeConsoleOverviewStats":
            {
                var token = RequireActiveForgeToken();
                var days = GetForgeInt(root, "days", 30);
                var data = await _forgeApi.GetAuthorOverviewStatsAsync(baseUrl, token, days);
                Post(new { type = "forgeConsoleOverviewStats", payload = new { requestId, days, data } });
                return true;
            }

            // ---------------- 模组管理 ----------------

            case "forgeConsoleModDetail":
            {
                var token = RequireActiveForgeToken();
                var id = GetForgeString(root, "id");
                var data = await _forgeApi.GetAuthorModAsync(baseUrl, token, id);
                var mediaCache = BuildAndQueueForgeMediaCache(baseUrl, modCovers: [(GetForgeString(data, "id", id), GetForgeString(data, "coverUrl"))]);
                Post(new { type = "forgeConsoleModDetail", payload = new { requestId, baseUrl, data, mediaCache } });
                return true;
            }

            case "forgeConsoleModUpdate":
            {
                var token = RequireActiveForgeToken();
                var id = GetForgeString(root, "id");
                var body = root.GetProperty("payload");
                var data = await _forgeApi.UpdateAuthorModAsync(baseUrl, token, id, body);
                var mediaCache = BuildAndQueueForgeMediaCache(baseUrl, modCovers: [(GetForgeString(data, "id", id), GetForgeString(data, "coverUrl"))]);
                Post(new { type = "forgeConsoleModDetail", payload = new { requestId, baseUrl, data, mediaCache } });
                Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = true, data } });
                Post(new { type = "toast", message = $"已保存模组「{id}」的资料。" });
                return true;
            }

            case "forgeConsoleModVersionUpdate":
            {
                var token = RequireActiveForgeToken();
                var id = GetForgeString(root, "id");
                var version = GetForgeString(root, "version");
                var body = root.GetProperty("payload");
                var data = await _forgeApi.UpdateAuthorModVersionAsync(baseUrl, token, id, version, body);
                var mediaCache = BuildAndQueueForgeMediaCache(baseUrl, modCovers: [(GetForgeString(data, "id", id), GetForgeString(data, "coverUrl"))]);
                Post(new { type = "forgeConsoleModDetail", payload = new { requestId, baseUrl, data, mediaCache } });
                Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = true, data } });
                Post(new { type = "toast", message = $"已更新 {id} v{version}。" });
                return true;
            }

            case "forgeConsoleModPickCover":
            {
                var token = RequireActiveForgeToken();
                var id = GetForgeString(root, "id");
                var picked = PickSingleFile("选择模组封面（<= 8 MB）", "图片文件 (*.png;*.jpg;*.jpeg;*.webp)|*.png;*.jpg;*.jpeg;*.webp");
                if (string.IsNullOrEmpty(picked))
                {
                    Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = false, cancelled = true } });
                    return true;
                }
                var data = await _forgeApi.UploadAuthorModCoverAsync(baseUrl, token, id, picked);
                var mediaCache = BuildAndQueueForgeMediaCache(baseUrl, modCovers: [(GetForgeString(data, "id", id), GetForgeString(data, "coverUrl"))]);
                Post(new { type = "forgeConsoleModDetail", payload = new { requestId, baseUrl, data, mediaCache } });
                Post(new { type = "toast", message = "已更换模组封面。" });
                return true;
            }

            case "forgeConsoleModDeleteCover":
            {
                var token = RequireActiveForgeToken();
                var id = GetForgeString(root, "id");
                var data = await _forgeApi.DeleteAuthorModCoverAsync(baseUrl, token, id);
                Post(new { type = "forgeConsoleModDetail", payload = new { requestId, baseUrl, data } });
                Post(new { type = "toast", message = "已移除模组封面。" });
                return true;
            }

            case "forgeConsoleModSyncDocs":
            {
                var token = RequireActiveForgeToken();
                var id = GetForgeString(root, "id");
                var version = GetForgeString(root, "version");
                var overwrite = GetForgeBool(root, "overwrite");
                var data = await _forgeApi.SyncAuthorModDocsAsync(baseUrl, token, id, version, overwrite);
                var mediaCache = BuildAndQueueForgeMediaCache(baseUrl, modCovers: [(GetForgeString(data, "id", id), GetForgeString(data, "coverUrl"))]);
                Post(new { type = "forgeConsoleModDetail", payload = new { requestId, baseUrl, data, mediaCache } });
                Post(new { type = "toast", message = "已从包内重新同步 README 与许可证。" });
                return true;
            }

            case "forgeConsoleModStats":
            {
                var token = RequireActiveForgeToken();
                var id = GetForgeString(root, "id");
                var days = GetForgeInt(root, "days", 30);
                var data = await _forgeApi.GetAuthorModStatsAsync(baseUrl, token, id, days);
                Post(new { type = "forgeConsoleWorkStats", payload = new { requestId, kind = "mod", id, days, data } });
                return true;
            }

            case "forgeConsoleModComments":
            {
                var token = RequireActiveForgeToken();
                var id = GetForgeString(root, "id");
                var data = await _forgeApi.ListAuthorModCommentsAsync(baseUrl, token, id);
                Post(new { type = "forgeConsoleWorkComments", payload = new { requestId, kind = "mod", id, data } });
                return true;
            }

            // ---------------- 资源包管理 ----------------

            case "forgeConsoleResDetail":
            {
                var token = RequireActiveForgeToken();
                var id = GetForgeString(root, "id");
                var data = await _forgeApi.GetAuthorResourceAsync(baseUrl, token, id);
                var mediaCache = BuildAndQueueForgeMediaCache(
                    baseUrl,
                    resourceCovers: [(GetForgeString(data, "id", id), GetForgeString(data, "coverUrl"))],
                    resourcePreviews: ExtractForgeResourcePreviews(data));
                Post(new { type = "forgeConsoleResDetail", payload = new { requestId, baseUrl, data, mediaCache } });
                return true;
            }

            case "forgeConsoleResUpdate":
            {
                var token = RequireActiveForgeToken();
                var id = GetForgeString(root, "id");
                var body = root.GetProperty("payload");
                var data = await _forgeApi.UpdateAuthorResourceAsync(baseUrl, token, id, body);
                var mediaCache = BuildAndQueueForgeMediaCache(
                    baseUrl,
                    resourceCovers: [(GetForgeString(data, "id", id), GetForgeString(data, "coverUrl"))],
                    resourcePreviews: ExtractForgeResourcePreviews(data));
                Post(new { type = "forgeConsoleResDetail", payload = new { requestId, baseUrl, data, mediaCache } });
                Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = true, data } });
                Post(new { type = "toast", message = $"已保存资源包「{id}」的资料。" });
                return true;
            }

            case "forgeConsoleResVersionUpdate":
            {
                var token = RequireActiveForgeToken();
                var id = GetForgeString(root, "id");
                var version = GetForgeString(root, "version");
                var body = root.GetProperty("payload");
                var data = await _forgeApi.UpdateAuthorResourceVersionAsync(baseUrl, token, id, version, body);
                var mediaCache = BuildAndQueueForgeMediaCache(
                    baseUrl,
                    resourceCovers: [(GetForgeString(data, "id", id), GetForgeString(data, "coverUrl"))],
                    resourcePreviews: ExtractForgeResourcePreviews(data));
                Post(new { type = "forgeConsoleResDetail", payload = new { requestId, baseUrl, data, mediaCache } });
                Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = true, data } });
                Post(new { type = "toast", message = $"已更新 {id} v{version}。" });
                return true;
            }

            case "forgeConsoleResPickPreview":
            {
                var token = RequireActiveForgeToken();
                var id = GetForgeString(root, "id");
                var caption = GetForgeString(root, "caption");
                var setAsCover = GetForgeBool(root, "setAsCover");
                var picked = PickSingleFile("选择预览图片（<= 8 MB）", "图片文件 (*.png;*.jpg;*.jpeg;*.webp)|*.png;*.jpg;*.jpeg;*.webp");
                if (string.IsNullOrEmpty(picked))
                {
                    Post(new { type = "forgeActionResult", payload = new { requestId, action = type, ok = false, cancelled = true } });
                    return true;
                }
                var data = await _forgeApi.UploadAuthorResourcePreviewAsync(baseUrl, token, id, picked, caption, setAsCover);
                var mediaCache = BuildAndQueueForgeMediaCache(
                    baseUrl,
                    resourceCovers: [(GetForgeString(data, "id", id), GetForgeString(data, "coverUrl"))],
                    resourcePreviews: ExtractForgeResourcePreviews(data));
                Post(new { type = "forgeConsoleResDetail", payload = new { requestId, baseUrl, data, mediaCache } });
                Post(new { type = "toast", message = "已上传资源预览图。" });
                return true;
            }

            case "forgeConsoleResSetCover":
            {
                var token = RequireActiveForgeToken();
                var id = GetForgeString(root, "id");
                var sha = GetForgeString(root, "sha");
                var data = await _forgeApi.SetAuthorResourceCoverAsync(baseUrl, token, id, sha);
                var mediaCache = BuildAndQueueForgeMediaCache(
                    baseUrl,
                    resourceCovers: [(GetForgeString(data, "id", id), GetForgeString(data, "coverUrl"))],
                    resourcePreviews: ExtractForgeResourcePreviews(data));
                Post(new { type = "forgeConsoleResDetail", payload = new { requestId, baseUrl, data, mediaCache } });
                Post(new { type = "toast", message = "已将该预览图设为封面。" });
                return true;
            }

            case "forgeConsoleResDeletePreview":
            {
                var token = RequireActiveForgeToken();
                var id = GetForgeString(root, "id");
                var sha = GetForgeString(root, "sha");
                var data = await _forgeApi.DeleteAuthorResourcePreviewAsync(baseUrl, token, id, sha);
                var mediaCache = BuildAndQueueForgeMediaCache(
                    baseUrl,
                    resourceCovers: [(GetForgeString(data, "id", id), GetForgeString(data, "coverUrl"))],
                    resourcePreviews: ExtractForgeResourcePreviews(data));
                Post(new { type = "forgeConsoleResDetail", payload = new { requestId, baseUrl, data, mediaCache } });
                Post(new { type = "toast", message = "已删除该预览图。" });
                return true;
            }

            case "forgeConsoleResStats":
            {
                var token = RequireActiveForgeToken();
                var id = GetForgeString(root, "id");
                var days = GetForgeInt(root, "days", 30);
                var data = await _forgeApi.GetAuthorResourceStatsAsync(baseUrl, token, id, days);
                Post(new { type = "forgeConsoleWorkStats", payload = new { requestId, kind = "resource", id, days, data } });
                return true;
            }

            case "forgeConsoleResComments":
            {
                var token = RequireActiveForgeToken();
                var id = GetForgeString(root, "id");
                var data = await _forgeApi.ListAuthorResourceCommentsAsync(baseUrl, token, id);
                Post(new { type = "forgeConsoleWorkComments", payload = new { requestId, kind = "resource", id, data } });
                return true;
            }
        }

        return false;
    }
}
