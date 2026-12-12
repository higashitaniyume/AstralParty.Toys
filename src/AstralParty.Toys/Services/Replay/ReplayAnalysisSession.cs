namespace AstralParty.Toys.Services.Replay;

/// <summary>每个窗口持有一个解析会话。解析和语言切换串行访问可变配表，窗口只展示已完成的报告。</summary>
internal sealed class ReplayAnalysisSession(Func<string, ReplayAnalyzer> createAnalyzer)
{
    private readonly SemaphoreSlim _gate = new(1, 1);
    private ReplayAnalyzer? _analyzer;

    public async Task<ReplayReport> AnalyzeAsync(string path, string language, IProgress<string>? progress = null)
    {
        await _gate.WaitAsync().ConfigureAwait(false);
        try
        {
            return await Task.Run(() =>
            {
                // 构造函数已经加载配表。后续打开仍重新读取，保留外部更新配表的行为。
                if (_analyzer is null) _analyzer = createAnalyzer(language);
                else _analyzer.Reload(language);
                return _analyzer.Analyze(path, progress);
            }).ConfigureAwait(false);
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
