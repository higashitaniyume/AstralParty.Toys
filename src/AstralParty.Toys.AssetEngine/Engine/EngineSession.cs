using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

namespace AstralParty.Toys.AssetEngine.Engine;

/// <summary>
/// 单次规划/应用运行的无状态上下文。
/// 彻底替代 RML 的全局静态 Log/Report/EngineControl。
/// </summary>
public sealed class EngineSession
{
    private readonly List<EngineDiagnostic> _diagnostics = new();
    private readonly object _diagLock = new();
    private int _nextSyntheticPathId = 172_000;

    public EngineSession(
        string workDirectory,
        IProgress<EngineProgress>? progress = null,
        PauseGate? pauseGate = null,
        IImageDecoder? imageDecoder = null,
        ILogger? logger = null,
        CancellationToken cancellationToken = default)
    {
        WorkDirectory = workDirectory;
        Progress = progress;
        PauseGate = pauseGate ?? new PauseGate();
        ImageDecoder = imageDecoder;
        Logger = logger ?? NullLogger.Instance;
        CancellationToken = cancellationToken;
    }

    public string WorkDirectory { get; }
    public IProgress<EngineProgress>? Progress { get; }
    public PauseGate PauseGate { get; }
    public IImageDecoder? ImageDecoder { get; }
    public ILogger Logger { get; }
    public CancellationToken CancellationToken { get; }

    public long NextSyntheticPathId() => Interlocked.Increment(ref _nextSyntheticPathId);

    public void Checkpoint(string? detail = null)
    {
        PauseGate.WaitIfPaused(CancellationToken);
    }

    public string OperationPhase { get; init; } = "apply";

    public void Report(
        EngineStage stage,
        int percent,
        string task,
        string detail = "",
        string? phase = null,
        bool canPause = true,
        bool canCancel = true,
        string? logMessage = null)
    {
        var effectivePhase = phase ?? OperationPhase;
        var pct = Math.Clamp(percent, 0, 100);
        if (!string.IsNullOrWhiteSpace(logMessage))
            Logger.LogInformation("[{Phase} {Percent}%] {LogMessage}", effectivePhase, pct, logMessage);

        Progress?.Report(new EngineProgress
        {
            Stage = stage,
            Phase = effectivePhase,
            Percent = pct,
            Task = task,
            Detail = detail,
            LogMessage = logMessage,
            Paused = PauseGate.IsPaused,
            CanPause = canPause,
            CanCancel = canCancel
        });
    }

    public void AddDiagnostic(
        DiagnosticSeverity severity,
        string message,
        string code = "",
        string? modId = null,
        string? sourceFile = null,
        string? target = null)
    {
        var item = new EngineDiagnostic
        {
            Severity = severity,
            Code = code,
            Message = message,
            ModId = modId,
            SourceFile = sourceFile,
            Target = target
        };
        lock (_diagLock)
        {
            _diagnostics.Add(item);
        }

        switch (severity)
        {
            case DiagnosticSeverity.Error:
                Logger.LogError("[{Code}] {Message} (mod={ModId}, target={Target})", code, message, modId, target);
                break;
            case DiagnosticSeverity.Warning:
                Logger.LogWarning("[{Code}] {Message} (mod={ModId}, target={Target})", code, message, modId, target);
                break;
            default:
                Logger.LogInformation("[{Code}] {Message}", code, message);
                break;
        }
    }

    public IReadOnlyList<EngineDiagnostic> SnapshotDiagnostics()
    {
        lock (_diagLock)
        {
            return _diagnostics.ToArray();
        }
    }
}
