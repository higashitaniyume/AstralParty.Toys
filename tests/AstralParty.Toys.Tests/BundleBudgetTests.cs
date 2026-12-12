using AstralParty.Toys.AssetEngine.Engine;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

public sealed class BundleBudgetTests
{
    private const long MiB = 1024 * 1024;

    [Theory]
    [InlineData(8192, 1024, 15000, 10000, 1024)]
    [InlineData(8192, 1024, 15000, 14900, 0)]
    [InlineData(1024, 800, 15000, 1000, 0)]
    [InlineData(1024, 256, 0, 0, 192)]
    [InlineData(1024, 0, 2000, 1488, 128)]
    public void Available_ReservesSpaceForOtherWork(int limit, int used, int threshold, int load, int expected)
    {
        Assert.Equal(expected * MiB, BundleBudget.Available(limit * MiB, used * MiB, threshold * MiB, load * MiB));
    }

    [Fact]
    public void Cost_IsBoundedAndIncludesMergeOverhead()
    {
        using var sandbox = new TestSandbox("bundle-cost");
        var file = sandbox.WriteFile("sample.bundle", new byte[31]);
        Assert.Equal(31, BundleBudget.FileBytes(file));
        Assert.True(BundleBudget.ForMerge(100 * MiB) > BundleBudget.ForRead(100 * MiB));
        Assert.True(BundleBudget.ForRead(100 * MiB) > BundleBudget.ForRead(10 * MiB));
        Assert.True(BundleBudget.ForMerge(long.MaxValue) > 0);
        Assert.True(BundleBudget.FileBytes(sandbox.Combine("missing.bundle")) >= 1024 * MiB);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(32)]
    [InlineData(100)]
    public void Admission_AllowsOversizedJobAloneAndProcessesEveryInputOnce(int budget)
    {
        int[] costs = [10, 15, 8, 1000, 25, 12, 90, 44, 9, 1, 500, 12];
        var visits = new int[costs.Length];
        int active = 0;
        BundleBudget.ForEach(Enumerable.Range(0, costs.Length).ToArray(), CancellationToken.None,
            index => costs[index], index =>
            {
                var inFlight = Interlocked.Add(ref active, costs[index]);
                Assert.True(inFlight <= budget || inFlight == costs[index]);
                Interlocked.Increment(ref visits[index]);
                Thread.Yield();
                Interlocked.Add(ref active, -costs[index]);
            }, () => budget);
        Assert.All(visits, count => Assert.Equal(1, count));
        Assert.Equal(0, active);
    }

    [Fact]
    public void Admission_CancellationStopsWaitingWorkers()
    {
        using var cancel = new CancellationTokenSource();
        int started = 0;
        Assert.ThrowsAny<OperationCanceledException>(() =>
            BundleBudget.ForEach(new int[32], cancel.Token, _ => 10, _ =>
            {
                Interlocked.Increment(ref started);
                cancel.Cancel();
            }, () => 0));
        Assert.Equal(1, started);
    }
}
