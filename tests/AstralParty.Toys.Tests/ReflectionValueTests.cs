using AstralParty.Toys.Services.Common;

namespace AstralParty.Toys.Tests;

public sealed class ReflectionValueTests
{
    private enum SampleEnum
    {
        None = 0,
        Active = 7,
        True = 9
    }

    private sealed class SampleClass
    {
        public int IntProp { get; init; }
        public long LongProp { get; init; }
        public uint UIntProp { get; init; }
        public short ShortProp { get; init; }
        public byte ByteProp { get; init; }
        public bool BoolProp { get; init; }
        public SampleEnum EnumProp { get; init; }
        public string? TextProp { get; init; }
        public int FieldValue;
        public string? NullableProp { get; init; }
    }

    private readonly struct SampleStruct(int id, long big, bool active)
    {
        public int Id { get; } = id;
        public long Big { get; } = big;
        public bool Active { get; } = active;
    }

    private sealed class ByteHolder(byte[]? data)
    {
        public byte[]? ToByteArray() => data;
    }

    private sealed class VoidByteHolder
    {
        public void ToByteArray() { }
    }

    [Fact]
    public void PrimitiveAndEnumAccessors_MatchExpectedSemantics()
    {
        var sample = new SampleClass
        {
            IntProp = -42,
            LongProp = (long)int.MaxValue + 100,
            UIntProp = (uint)int.MaxValue + 5,
            ShortProp = -12,
            ByteProp = 200,
            BoolProp = true,
            EnumProp = SampleEnum.Active,
            TextProp = "12345",
            FieldValue = 99
        };

        Assert.Equal(-42, ReflectionValue.Int(sample, nameof(SampleClass.IntProp)));
        Assert.Equal(-42L, ReflectionValue.Long(sample, nameof(SampleClass.IntProp)));
        Assert.False(ReflectionValue.Bool(sample, nameof(SampleClass.IntProp)));

        Assert.Equal(0, ReflectionValue.Int(sample, nameof(SampleClass.LongProp)));
        Assert.Equal((long)int.MaxValue + 100, ReflectionValue.Long(sample, nameof(SampleClass.LongProp)));

        Assert.Equal(0, ReflectionValue.Int(sample, nameof(SampleClass.UIntProp)));
        Assert.Equal((long)int.MaxValue + 5, ReflectionValue.Long(sample, nameof(SampleClass.UIntProp)));

        Assert.Equal(-12, ReflectionValue.Int(sample, nameof(SampleClass.ShortProp)));
        Assert.Equal(200L, ReflectionValue.Long(sample, nameof(SampleClass.ByteProp)));
        Assert.True(ReflectionValue.Bool(sample, nameof(SampleClass.BoolProp)));
        Assert.Equal(0, ReflectionValue.Int(sample, nameof(SampleClass.BoolProp)));

        Assert.Equal(7, ReflectionValue.Int(sample, nameof(SampleClass.EnumProp)));
        Assert.Equal(0L, ReflectionValue.Long(sample, nameof(SampleClass.EnumProp)));

        var unmappedEnum = new SampleClass { EnumProp = (SampleEnum)123 };
        Assert.Equal(123, ReflectionValue.Int(unmappedEnum, nameof(SampleClass.EnumProp)));
        Assert.Equal(123L, ReflectionValue.Long(unmappedEnum, nameof(SampleClass.EnumProp)));

        var trueEnum = new SampleClass { EnumProp = SampleEnum.True };
        Assert.True(ReflectionValue.Bool(trueEnum, nameof(SampleClass.EnumProp)));

        Assert.Equal(12345, ReflectionValue.Int(sample, nameof(SampleClass.TextProp)));
        Assert.Equal(12345L, ReflectionValue.Long(sample, nameof(SampleClass.TextProp)));
        Assert.Equal("12345", ReflectionValue.Text(sample, nameof(SampleClass.TextProp)));

        Assert.Equal(99, ReflectionValue.Int(sample, nameof(SampleClass.FieldValue)));
        Assert.Null(ReflectionValue.Get(sample, nameof(SampleClass.NullableProp)));
        Assert.Null(ReflectionValue.Get(sample, "NonExistentMember"));
        Assert.Equal(0, ReflectionValue.Int(sample, "NonExistentMember"));
        Assert.Equal(0, ReflectionValue.Int(null, nameof(SampleClass.IntProp)));
    }

    [Fact]
    public void StructAndBytesAccessors_WorkSafely()
    {
        object boxed = new SampleStruct(7, 9876543210L, true);
        Assert.Equal(7, ReflectionValue.Int(boxed, nameof(SampleStruct.Id)));
        Assert.Equal(9876543210L, ReflectionValue.Long(boxed, nameof(SampleStruct.Big)));
        Assert.True(ReflectionValue.Bool(boxed, nameof(SampleStruct.Active)));

        Assert.Equal(new byte[] { 1, 2, 3 }, ReflectionValue.Bytes(new ByteHolder([1, 2, 3])));
        Assert.Empty(ReflectionValue.Bytes(new ByteHolder(null)));
        Assert.Empty(ReflectionValue.Bytes(new VoidByteHolder()));
        Assert.Empty(ReflectionValue.Bytes("no-method"));
        Assert.Empty(ReflectionValue.Bytes(null));
    }

    [Fact]
    public void HotTypedReads_DoNotAllocateAfterWarmup()
    {
        var sample = new SampleClass
        {
            IntProp = 123,
            LongProp = 456789012345L,
            BoolProp = true,
            EnumProp = SampleEnum.Active
        };

        // Warm up caches
        _ = ReflectionValue.Int(sample, nameof(SampleClass.IntProp));
        _ = ReflectionValue.Long(sample, nameof(SampleClass.LongProp));
        _ = ReflectionValue.Bool(sample, nameof(SampleClass.BoolProp));
        _ = ReflectionValue.Int(sample, nameof(SampleClass.EnumProp));

        var before = GC.GetAllocatedBytesForCurrentThread();
        int sum = 0;
        long total = 0;
        int flags = 0;
        for (int i = 0; i < 10_000; i++)
        {
            sum += ReflectionValue.Int(sample, nameof(SampleClass.IntProp));
            sum += ReflectionValue.Int(sample, nameof(SampleClass.EnumProp));
            total += ReflectionValue.Long(sample, nameof(SampleClass.LongProp));
            if (ReflectionValue.Bool(sample, nameof(SampleClass.BoolProp))) flags++;
        }
        var allocated = GC.GetAllocatedBytesForCurrentThread() - before;

        Assert.Equal(1_300_000, sum);
        Assert.Equal(4567890123450000L, total);
        Assert.Equal(10_000, flags);
        Assert.Equal(0, allocated);
    }
}
