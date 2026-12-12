namespace AstralParty.Toys.Services.Replay;

/// <summary>每个窗口持有一个解析会话。解析和语言切换串行访问可变配表，窗口只展示已完成的报告。</summary>
internal sealed class ReplayAnalysisSession(Func<string, ReplayAnalyzer> createAnalyzer)
{
    private readonly SemaphoreSlim _gate = new(1, 1);
    private ReplayAnalyzer? _analyzer;

    public Task<ReplayReport> AnalyzeAsync(string path, string language, IProgress<string>? progress = null)
        => AnalyzeAsync(path, language, progress, static report => report, CancellationToken.None);

    // 配表、解析和报告准备属于同一次串行操作。排队中的请求在窗口关闭后不再读取文件。
    internal async Task<T> AnalyzeAsync<T>(string path, string language, IProgress<string>? progress,
        Func<ReplayReport, T> prepare, CancellationToken cancellation)
    {
        await _gate.WaitAsync(cancellation).ConfigureAwait(false);
        try
        {
            return await Task.Run(() =>
            {
                if (_analyzer is null) _analyzer = createAnalyzer(language);
                else _analyzer.Reload(language);
                cancellation.ThrowIfCancellationRequested();
                var report = _analyzer.Analyze(path, progress);
                try
                {
                    cancellation.ThrowIfCancellationRequested();
                    return prepare(report);
                }
                catch
                {
                    report.Dispose();
                    throw;
                }
            }, cancellation).ConfigureAwait(false);
        }
        finally
        {
            _gate.Release();
        }
    }

    public async Task ReloadLanguageAsync(string language)
    {
        await _gate.WaitAsync().ConfigureAwait(false);
        try
        {
            if (_analyzer is { } analyzer)
                await Task.Run(() => analyzer.Reload(language)).ConfigureAwait(false);
        }
        finally
        {
            _gate.Release();
        }
    }

    // 帧详情只需要协议解析器与指定帧，不需要读取或修改配表。
    public Task<string> FormatFrameAsync(ProtocolFrame frame)
    {
        var analyzer = _analyzer ?? throw new InvalidOperationException("尚未加载回放。");
        return Task.Run(() => analyzer.FormatFrame(frame));
    }
}
