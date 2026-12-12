using Microsoft.Win32.SafeHandles;

namespace AstralParty.Toys.Services.Replay;

/// <summary>
/// 一份回放最多使用一个私有临时文件。只将需要外存的帧顺序写入，跳过帧头和已驻留内存的载荷。
/// 写完后按独立偏移读取，查看帧与多个导出任务不会互相改变文件位置。
/// </summary>
internal sealed class ReplayPayloadStore(string? directory = null) : IDisposable
{
    private FileStream? _file;
    private SafeFileHandle? _handle;
    private int _references = 1; // 分析器持有初始引用，异常退出时也会释放。

    public bool HasData => _handle is not null;
    public int Position { get; private set; }

    // 只在解析失败且尚未发布帧时调用，立即移除未写完的快照。
    internal void Discard()
    {
        try { _file?.Dispose(); }
        catch (IOException) { /* 磁盘写满时，关闭过程中再次刷盘也可能失败。 */ }
        _file = null;
        _handle = null;
        Position = 0;
    }

    public void Write(ReadOnlySpan<byte> payload)
    {
        try
        {
            _file ??= new FileStream(Path.Combine(directory ?? Path.GetTempPath(), Path.GetRandomFileName()),
                FileMode.CreateNew, FileAccess.ReadWrite, FileShare.None, 64 * 1024, FileOptions.DeleteOnClose);
            _file.Write(payload);
            Position += payload.Length;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or NotSupportedException)
        {
            // 仅将临时文件写入错误交给读取器回退；原始回放的读错误必须直接报告。
            throw new SnapshotWriteException(ex);
        }
    }

    public void Complete()
    {
        if (_file is null) return;
        try
        {
            _file.Flush();
            _handle = _file.SafeFileHandle;
        }
        catch (IOException ex)
        {
            throw new SnapshotWriteException(ex);
        }
    }

    public void Read(long offset, Span<byte> destination)
    {
        var handle = _handle ?? throw new ObjectDisposedException(nameof(ReplayPayloadStore));
        while (!destination.IsEmpty)
        {
            var read = RandomAccess.Read(handle, destination, offset);
            if (read == 0) throw new EndOfStreamException("回放快照载荷被截断。");
            destination = destination[read..];
            offset += read;
        }
    }

    public IDisposable? Acquire()
    {
        if (!HasData) return null;
        int n;
        do
        {
            n = Volatile.Read(ref _references);
            ObjectDisposedException.ThrowIf(n <= 0, this);
        } while (Interlocked.CompareExchange(ref _references, n + 1, n) != n);
        return new Lease(this);
    }

    private sealed class Lease(ReplayPayloadStore store) : IDisposable
    {
        private ReplayPayloadStore? _store = store;
        public void Dispose() => Interlocked.Exchange(ref _store, null)?.Dispose();
    }

    public void Dispose()
    {
        int n;
        do
        {
            n = Volatile.Read(ref _references);
            if (n <= 0) return;
        } while (Interlocked.CompareExchange(ref _references, n - 1, n) != n);
        if (n == 1) Discard();
    }

    internal sealed class SnapshotWriteException(Exception cause)
        : IOException("无法创建回放快照。", cause) { }
}
