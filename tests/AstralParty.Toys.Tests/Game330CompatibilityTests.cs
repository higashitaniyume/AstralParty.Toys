using AstralParty.Toys.Services;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

/// <summary>3.3.0 协议与配表必须成套更新，尤其是 Map 新插入的 protobuf 字段。</summary>
public sealed class Game330CompatibilityTests
{
    [Theory]
    [InlineData(21026, "疾行菇")]
    [InlineData(21027, "仙品杨桃")]
    [InlineData(21028, "芳香蜜桃")]
    [InlineData(21029, "招财树")]
    public void BuildingCards_HaveNamesAndBuildType(int id, string name)
    {
        var config = TestPaths.CreateAnalyzer().Config;
        Assert.Equal(name, config.Card(id));

        var protocol = CreateProtocol();
        var cards = protocol.Decode("CardConfigure", File.ReadAllBytes(Path.Combine(TestPaths.GameDataDirectory, "Card.bin")));
        var card = Assert.Single(ReflectionValue.Items(ReflectionValue.Get(cards, "Infos")), value => ReflectionValue.Int(value, "Id") == id);
        Assert.Equal("Build", ReflectionValue.Text(card, "CardType"));
    }

    [Theory]
    [InlineData(10014, "UT_HandCard_10014")]
    [InlineData(21030, "UT_HandCard_21030")]
    [InlineData(21031, "UT_HandCard_21031")]
    [InlineData(21032, "UT_HandCard_21032")]
    [InlineData(21033, "UT_HandCard_21033")]
    [InlineData(21034, "UT_HandCard_21034")]
    [InlineData(30208, "UT_Event_30208")]
    [InlineData(30209, "UT_Event_30209")]
    public void NewCards_AreExposedToCardSkinList(int id, string assetKey)
    {
        var config = TestPaths.CreateAnalyzer().Config;
        Assert.Contains(id, config.CardIds);
        Assert.Contains(assetKey, config.CardAssetKeys, StringComparer.OrdinalIgnoreCase);
    }

    [Fact]
    public void UpdatedCatalog_LoadsNewMapCharactersAndMonster()
    {
        var analyzer = TestPaths.CreateAnalyzer();
        var config = analyzer.Config;
        Assert.Equal("森秋幻境", config.Map(82017));
        Assert.NotEmpty(config.MapAssets(82017));
        Assert.Contains(1001, config.MapIds);
        Assert.Contains(1002, config.MapIds);
        Assert.Equal("二阶堂希罗", config.Character(307));
        Assert.Equal("樱羽艾玛", config.Character(308));
        Assert.Equal("海盗王嘎呜", config.Monster(100401));
        Assert.Equal("潮流巫师", config.Monster(1076));
        Assert.Equal("果冻决斗者", config.Monster(1077));
        Assert.Equal("果冻大法师", config.Monster(1078));
        Assert.Equal("未解的形态", config.Relic(50097));
        Assert.Equal("剑盾挂坠", config.Relic(50103));
        Assert.Equal(100, config.RelicIds.Count());

        var locator = new AssetLocator(TestPaths.AssetsDirectory, [], useEmbedded: true);
        for (int relicId = 50094; relicId <= 50103; relicId++)
            Assert.NotEmpty(locator.Relic(relicId));
        for (int monsterId = 1071; monsterId <= 1078; monsterId++)
            Assert.NotEmpty(locator.Monster(monsterId));
        Assert.NotEmpty(locator.Character(307));
        Assert.NotEmpty(locator.Character(308));
    }

    [Fact]
    public void VersionBin_Targets330Res200()
    {
        var library = new ReplayLibraryService(TestPaths.AppDirectory);
        Assert.Equal("3.3.0-2.0.0", library.SupportedGameVersion);
    }

    [Theory]
    [InlineData(1118, "BuildingChangeS2C", "BuildId", 21026)]
    [InlineData(1119, "LandTypeChangeS2C", "NewLandType", 42)]
    public void BuildingNotifications_DecodeRealGeneratedPayload(int cmdId, string messageName, string field, int value)
    {
        var game = new GameProtocolTypes();
        var message = game.New("party.protocol." + messageName);
        game.SetNumber(message, field, value);
        game.SetNumber(message, "PlayerId", 12345678901L);
        var protocol = CreateProtocol();

        var decoded = protocol.TryDecode(cmdId, game.Serialize(message));

        Assert.NotNull(decoded);
        Assert.Equal(messageName, protocol.MessageName(cmdId));
        Assert.Equal(value, ReflectionValue.Int(decoded, field));
        Assert.Equal(12345678901L, ReflectionValue.Long(decoded, "PlayerId"));
    }

    private static GameProtocolContext CreateProtocol() => new(Path.GetDirectoryName(TestPaths.ProtocolAssembly)!);
}
