namespace AstralParty.Toys.AssetEngine.Engine;

/// <summary>只限制同一批次的同时在途工作量。估算不设文件大小上限，单个大包始终能独占执行。</summary>
internal static class BundleBudget
{
    private const long MiB = 1024 * 1024;
    private const long Maximum = 1024 * MiB;

    internal static long ForRead(long bytes) => Math.Clamp(bytes, 4 * MiB, Maximum) * 2;
    internal static long ForMerge(long bytes) => Math.Clamp(bytes, 8 * MiB, Maximum) * 4;

    internal static long Available(long heapLimit, long heapUsed, long highThreshold, long load)
    {
        // 给 UI、游戏和并发任务的临时分配保留余量。内存压力接近系统阈值时退回串行。
        var remaining = heapLimit > 0 ? Math.Max(0, heapLimit - heapUsed) : Maximum;
        if (highThreshold > 0 && load > 0)
            remaining = Math.Min(remaining, Math.Max(0, highThreshold - load));
        return remaining < 256 * MiB ? 0 : Math.Min(Maximum, remaining / 4);
    }

    private static long CurrentBudget()
    {
        var info = GC.GetGCMemoryInfo();
        return Available(info.TotalAvailableMemoryBytes, info.HeapSizeBytes,
            info.HighMemoryLoadThresholdBytes, info.MemoryLoadBytes);
    }

    internal static long FileBytes(string path)
    {
        // 不在估算阶段改变原来的错误处理和单包失败隔离。
        try { return Math.Min(new FileInfo(path).Length, Maximum); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException)
        {
            return Maximum;
        }
    }

    internal static void ForEach<T>(IReadOnlyList<T> jobs, CancellationToken cancellationToken,
        Func<T, long> estimate, Action<T> run, Func<long>? budget = null)
    {
        var options = new ParallelOptions
        {
            CancellationToken = cancellationToken,
            MaxDegreeOfParallelism = Math.Clamp(Environment.ProcessorCount, 1, 4)
        };
        budget ??= CurrentBudget;
        var gate = new object();
        long reserved = 0;
        Parallel.ForEach(jobs, options, job =>
        {
            var cost = estimate(job);
            lock (gate)
            {
                while (reserved > 0 && reserved + cost > budget())
                {
                    cancellationToken.ThrowIfCancellationRequested();
                    Monitor.Wait(gate, 50);
                }
                cancellationToken.ThrowIfCancellationRequested();
                reserved += cost;
            }
            try { run(job); }
            finally
            {
                lock (gate)
                {
                    reserved -= cost;
                    Monitor.PulseAll(gate);
                }
            }
        });
    }
}
