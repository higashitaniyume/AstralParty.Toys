using AstralParty.Toys.Services.Common;
using Xunit;

namespace AstralParty.Toys.Tests;

public sealed class NickSanitizerTests
{
    [Theory]
    [InlineData("[b]小明[/b]", "小明")]
    [InlineData("[color=#9B5CFF]笨蛋知之[/color]", "笨蛋知之")]
    [InlineData("[size=36]大号[/size]", "大号")]
    [InlineData("[b][i][color=#9B5CFF]炫彩[/color][/i][/b]", "炫彩")]
    [InlineData("[#FF00A8]粉[/#]", "粉")]
    [InlineData("[-]还原", "还原")]
    [InlineData("<color=#ff0000>红字</color>", "红字")]
    [InlineData("  多余   空格  ", "多余 空格")]
    [InlineData("[GG]玩家", "[GG]玩家")]
    [InlineData("玩家[1]", "玩家[1]")]
    [InlineData("a[b", "a[b")]
    [InlineData("", "")]
    public void Clean_StripsUbbTagsAndKeepsRealBrackets(string raw, string expected)
    {
        Assert.Equal(expected, NickSanitizer.Clean(raw));
    }

    [Fact]
    public void Clean_DropsTruncatedTagAtStart()
    {
        Assert.Equal("", NickSanitizer.Clean("[b][i][color=#9B5CFF"));
        // 带参数的残缺标签按"被截断的标签"处理，尾部一起丢弃（与 inmatchchat 服务端同一口径）。
        Assert.Equal("", NickSanitizer.Clean("[color=#9B5CFF名字"));
    }

    [Fact]
    public void Clean_NullBecomesEmpty()
    {
        Assert.Equal("", NickSanitizer.Clean(null));
    }
}
