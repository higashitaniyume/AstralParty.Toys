namespace AstralParty.Toys.AssetEngine.Engine;

/// <summary>
/// 实例级暂停闸门。长循环在安全检查点调用 <see cref="WaitIfPaused"/>，
/// 暂停时阻塞并在恢复或取消时立刻响应。
/// </summary>
public sealed class PauseGate
{
    private readonly ManualResetEventSlim _resumeGate = new(true);
    private volatile bool _paused;

    public bool IsPaused => _paused;

    public void SetPaused(bool paused)
    {
        _paused = paused;
        if (paused) _resumeGate.Reset();
        else _resumeGate.Set();
    }

    public void Reset() => SetPaused(false);

    public void WaitIfPaused(CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        if (!_paused) return;
        _resumeGate.Wait(cancellationToken);
        cancellationToken.ThrowIfCancellationRequested();
    }
}
