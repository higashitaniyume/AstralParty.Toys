using System.IO.Pipes;
using System.Text;
using System.Text.Json;

namespace AstralParty.Toys.Services.App;

/// <summary>
/// 应用单实例守卫：通过每用户会话命名互斥体确保同一时刻只运行一个 AstralParty.Toys 进程，
/// 并通过每用户命名管道将重复启动时的命令行参数（如 <c>aspatoys://</c> 协议或回放文件路径）
/// 转发给已运行的实例同时激活主窗口。
/// </summary>
public sealed class SingleInstanceGuard : IDisposable
{
    public const string DefaultInstanceKey = "AstralParty.Toys.SingleInstance.8E9C6C61-5A60-4EF0-AD84-8F59E877A663";
    private const int MaxPayloadBytes = 64 * 1024;
    internal int ReadTimeoutMs { get; set; } = 2000;

    private readonly string _pipeName;
    private Mutex? _mutex;
    private bool _ownsMutex;
    private CancellationTokenSource? _listenerCts;
    private Task? _listenerTask;
    private bool _disposed;

    private SingleInstanceGuard(string pipeName, Mutex? mutex, bool ownsMutex)
    {
        _pipeName = pipeName;
        _mutex = mutex;
        _ownsMutex = ownsMutex;
    }

    /// <summary>当前进程是否成功拿到单实例互斥体（为主实例）。</summary>
    public bool IsPrimary => _ownsMutex;

    /// <summary>
    /// 尝试获取命名互斥体。成功时返回 <see cref="IsPrimary"/> 为 <c>true</c> 的守卫；
    /// 若已有实例运行（包括高权限实例占用导致的访问拒绝），返回 <see cref="IsPrimary"/> 为 <c>false</c> 的守卫以便通知主实例。
    /// </summary>
    public static SingleInstanceGuard TryAcquire(string? instanceKey = null)
    {
        var key = string.IsNullOrWhiteSpace(instanceKey) ? DefaultInstanceKey : instanceKey.Trim();
        var mutexName = @"Local\" + key;
        Mutex? mutex = null;
        try
        {
            mutex = new Mutex(initiallyOwned: true, name: mutexName, out var createdNew);
            if (createdNew)
            {
                return new SingleInstanceGuard(key, mutex, ownsMutex: true);
            }

            mutex.Dispose();
            return new SingleInstanceGuard(key, mutex: null, ownsMutex: false);
        }
        catch (UnauthorizedAccessException)
        {
            mutex?.Dispose();
            return new SingleInstanceGuard(key, mutex: null, ownsMutex: false);
        }
        catch
        {
            mutex?.Dispose();
            throw;
        }
    }

    /// <summary>
    /// 主实例启动命名管道监听，接收后续重复启动进程转发来的命令行参数。
    /// </summary>
    public void StartListening(Action<string[]> onSecondInstanceArgs)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        if (!_ownsMutex) throw new InvalidOperationException("只有主实例可以监听重复启动通知。");
        if (_listenerTask != null) return;

        _listenerCts = new CancellationTokenSource();
        var ct = _listenerCts.Token;
        // 同步创建首个异步命名管道并投递 WaitForConnectionAsync，避免高负载下副实例在管道就绪前超时
        _listenerTask = ListenLoopAsync(onSecondInstanceArgs, ct);
    }

    /// <summary>
    /// 副实例尝试向已运行的主实例发送唤醒信号与命令行参数。失败时静默返回 <c>false</c>。
    /// </summary>
    public bool TryNotifyPrimary(IEnumerable<string>? commandLineArgs, int timeoutMs = 1500)
    {
        try
        {
            var args = commandLineArgs?.Where(a => !string.IsNullOrWhiteSpace(a)).ToArray() ?? Array.Empty<string>();
            var payload = JsonSerializer.SerializeToUtf8Bytes(args);
            if (payload.Length > MaxPayloadBytes)
                payload = JsonSerializer.SerializeToUtf8Bytes(Array.Empty<string>());

            using var client = new NamedPipeClientStream(
                ".",
                _pipeName,
                PipeDirection.Out,
                PipeOptions.CurrentUserOnly);
            client.Connect(Math.Max(100, timeoutMs));
            client.Write(payload, 0, payload.Length);
            client.Flush();
            return true;
        }
        catch
        {
            return false;
        }
    }

    private async Task ListenLoopAsync(Action<string[]> onSecondInstanceArgs, CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try
            {
                using var server = new NamedPipeServerStream(
                    _pipeName,
                    PipeDirection.In,
                    maxNumberOfServerInstances: 1,
                    PipeTransmissionMode.Byte,
                    PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly);

                await server.WaitForConnectionAsync(ct).ConfigureAwait(false);
                using var readCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
                readCts.CancelAfter(Math.Max(50, ReadTimeoutMs));
                var args = await ReadArgsAsync(server, readCts.Token).ConfigureAwait(false);
                try
                {
                    onSecondInstanceArgs(args);
                }
                catch
                {
                    // 回调异常不能中断单实例监听循环
                }
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                break;
            }
            catch (OperationCanceledException)
            {
            }
            catch
            {
                // 短暂退避避免管道异常时忙等
                try { await Task.Delay(100, ct).ConfigureAwait(false); }
                catch (OperationCanceledException) { break; }
            }
        }
    }

    private static async Task<string[]> ReadArgsAsync(Stream stream, CancellationToken ct)
    {
        using var ms = new MemoryStream();
        var buffer = new byte[4096];
        while (ms.Length < MaxPayloadBytes)
        {
            var remaining = (int)Math.Min(buffer.Length, MaxPayloadBytes - ms.Length);
            var read = await stream.ReadAsync(buffer.AsMemory(0, remaining), ct).ConfigureAwait(false);
            if (read <= 0) break;
            ms.Write(buffer, 0, read);
        }

        if (ms.Length == 0) return Array.Empty<string>();
        try
        {
            return JsonSerializer.Deserialize<string[]>(ms.ToArray()) ?? Array.Empty<string>();
        }
        catch
        {
            return Array.Empty<string>();
        }
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;

        try { _listenerCts?.Cancel(); } catch { }
        try { _listenerCts?.Dispose(); } catch { }
        _listenerCts = null;

        if (_mutex != null)
        {
            if (_ownsMutex)
            {
                try { _mutex.ReleaseMutex(); } catch { }
                _ownsMutex = false;
            }
            try { _mutex.Dispose(); } catch { }
            _mutex = null;
        }
    }
}
