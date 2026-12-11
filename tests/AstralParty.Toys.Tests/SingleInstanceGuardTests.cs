using System.IO.Pipes;
using AstralParty.Toys.Services.App;

namespace AstralParty.Toys.Tests;

public sealed class SingleInstanceGuardTests
{
    [Fact]
    public void TryAcquire_AllowsOnlyOnePrimaryInstance_AndReleasesOnDispose()
    {
        var key = $"AstralParty.Toys.Test.{Guid.NewGuid():N}";

        using var primary = SingleInstanceGuard.TryAcquire(key);
        Assert.True(primary.IsPrimary);

        using (var duplicate = SingleInstanceGuard.TryAcquire(key))
        {
            Assert.False(duplicate.IsPrimary);
        }

        primary.Dispose();

        using var nextPrimary = SingleInstanceGuard.TryAcquire(key);
        Assert.True(nextPrimary.IsPrimary);
    }

    [Fact]
    public async Task TryNotifyPrimary_ForwardsArgumentsToListeningPrimaryInstance()
    {
        var key = $"AstralParty.Toys.Test.{Guid.NewGuid():N}";
        var received = new TaskCompletionSource<string[]>(TaskCreationOptions.RunContinuationsAsynchronously);

        using var primary = SingleInstanceGuard.TryAcquire(key);
        Assert.True(primary.IsPrimary);
        primary.StartListening(args => received.TrySetResult(args));

        using var duplicate = SingleInstanceGuard.TryAcquire(key);
        Assert.False(duplicate.IsPrimary);

        var expected = new[] { "aspatoys://install-mod?id=demo-mod&version=1.2.3" };
        Assert.True(duplicate.TryNotifyPrimary(expected, timeoutMs: 2000));

        var actual = await received.Task.WaitAsync(TimeSpan.FromSeconds(3));
        Assert.Equal(expected, actual);
    }

    [Fact]
    public async Task Listener_RecoversWhenStalledClientNeverClosesPipe()
    {
        var key = $"AstralParty.Toys.Test.{Guid.NewGuid():N}";
        var received = new TaskCompletionSource<string[]>(TaskCreationOptions.RunContinuationsAsynchronously);

        using var primary = SingleInstanceGuard.TryAcquire(key);
        primary.ReadTimeoutMs = 150;
        primary.StartListening(args => received.TrySetResult(args));

        using var stalled = new NamedPipeClientStream(".", key, PipeDirection.Out, PipeOptions.CurrentUserOnly);
        stalled.Connect(2000);

        using var duplicate = SingleInstanceGuard.TryAcquire(key);
        var expected = new[] { "aspatoys://install-mod?id=after-timeout" };
        Assert.True(duplicate.TryNotifyPrimary(expected, timeoutMs: 2000));

        var actual = await received.Task.WaitAsync(TimeSpan.FromSeconds(3));
        Assert.Equal(expected, actual);
    }
}
