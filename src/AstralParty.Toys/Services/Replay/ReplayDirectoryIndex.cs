namespace AstralParty.Toys.Services.Replay;

/// <summary>
/// 大库复用一层子目录的路径。监听器只负责提示成员变化，不能代替对回放文件本身的检查。
/// 调用方串行使用，文件系统的回调仅更新一个标记。
/// </summary>
internal sealed class ReplayDirectoryIndex(TimeProvider? clock = null) : IDisposable
{
    private const int WatchThreshold = 64;
    private const int MaxIndexedDirectories = 16_384;
    private static readonly TimeSpan RescanInterval = TimeSpan.FromSeconds(10);

    private readonly TimeProvider _clock = clock ?? TimeProvider.System;
    private FileSystemWatcher? _watcher;
    private FileInfo[] _files = [];
    private DateTime _lastWriteUtc;
    private long _lastScan;
    private volatile bool _changed;

    public IEnumerable<FileInfo> Enumerate(string root)
    {
        var files = Candidates(root);
        foreach (var file in files)
        {
            // 同一个 FileInfo.Refresh 同时得到 Exists、Length 和 LastWriteTimeUtc。
            // 即使文件在已有目录中写入、删除或替换，也能在下次刷新直接看到。
            file.Refresh();
            if (file.Exists) yield return file;
        }
    }

    private FileInfo[] Candidates(string root)
    {
        try
        {
            if (_watcher is not null && !string.Equals(_watcher.Path, root, StringComparison.Ordinal))
                Dispose();

            var directory = new DirectoryInfo(root);
            if (!directory.Exists)
            {
                Dispose();
                return [];
            }

            var now = _clock.GetTimestamp();
            if (_watcher is not null && !_changed && _lastWriteUtc == directory.LastWriteTimeUtc &&
                _clock.GetElapsedTime(_lastScan, now) < RescanInterval)
                return _files;

            _changed = false;
            var paths = Directory.GetDirectories(root);
            var files = new FileInfo[paths.Length];
            for (int i = 0; i < paths.Length; i++)
                files[i] = new FileInfo(Path.Combine(paths[i], Path.GetFileName(paths[i])));

            if (files.Length is >= WatchThreshold and <= MaxIndexedDirectories)
            {
                if (_watcher is null) StartWatching(root);
                if (_watcher is not null)
                {
                    _files = files;
                    _lastWriteUtc = directory.LastWriteTimeUtc;
                    _lastScan = now;
                }
            }
            else Dispose();
            return files;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            Dispose();
            return [];
        }
    }

    private void StartWatching(string root)
    {
        try
        {
            _watcher = new FileSystemWatcher(root) { NotifyFilter = NotifyFilters.DirectoryName };
            _watcher.Created += Changed;
            _watcher.Deleted += Changed;
            _watcher.Renamed += Changed;
            _watcher.Error += (_, _) => _changed = true;
            _watcher.EnableRaisingEvents = true;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException)
        {
            // 网络盘、权限受限或目录在扫描期间消失时，每次刷新重新枚举。
            Dispose();
        }
    }

    private void Changed(object sender, FileSystemEventArgs args) => _changed = true;

    public void Invalidate() => _changed = true;

    public void Dispose()
    {
        _watcher?.Dispose();
        _watcher = null;
        _files = [];
    }
}
