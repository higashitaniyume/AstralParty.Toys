using AstralParty.Toys.Services;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

public sealed class CharacterNewSkinImageSizeTests
{
    private static readonly GameProtocolContext SharedProtocol =
        new(Path.GetDirectoryName(TestPaths.ProtocolAssembly)!);

    // Dimensions verified from Texture2D metadata in the local 3.3.0 bundles.
    [Theory]
    [InlineData(104, 100104005, 1140, 1624)]
    [InlineData(113, 100113006, 1416, 1612)]
    [InlineData(117, 100117006, 1261, 2048)]
    [InlineData(119, 100119005, 1857, 2048)]
    [InlineData(123, 100123005, 1480, 1536)]
    [InlineData(124, 100124005, 1160, 1596)]
    [InlineData(125, 100125004, 1600, 2048)]
    [InlineData(128, 100128004, 1132, 1480)]
    [InlineData(129, 100129003, 1228, 1392)]
    [InlineData(130, 100130001, 964, 1920)]
    [InlineData(130, 100130002, 1216, 1332)]
    [InlineData(307, 100307001, 928, 1504)]
    [InlineData(308, 100308001, 928, 1520)]
    public void NewlyConfiguredSkinsUseVerifiedOriginalImageSizes(int heroId, int skinId, int width, int height)
    {
        var manifest = new CharacterSkinManifest { HeroId = heroId, SkinItemId = skinId };
        CharacterImageTarget Resolve(string slot) => CharacterImageSize.Resolve(SharedProtocol, TestPaths.GameDataDirectory, manifest, slot);

        var portrait = Resolve("Character");
        Assert.True(portrait.Verified);
        Assert.Equal(width, portrait.Width);
        Assert.Equal(height, portrait.Height);

        var photo = Resolve("ProfilePhoto");
        Assert.True(photo.Verified);
        Assert.Equal((220, 220), (photo.Width, photo.Height));
        var thin = Resolve("CharacterThin");
        Assert.True(thin.Verified);
        Assert.Equal((128, 308), (thin.Width, thin.Height));

        foreach (string slot in CharacterSkinRules.ImageSlots)
        {
            var target = Resolve(slot);
            if (target.Asset.Length == 0) continue; // An absent SFW/alternate slot intentionally falls back to the game.
            Assert.True(target.Verified, $"{heroId}/{skinId}/{slot}: {target.Asset} is missing from the original-size table");
        }
    }

    [Fact]
    public void ResolveForProfiles_ReturnsSlotSizesIncludingAssetKeysAndSkipsErrors()
    {
        var validManifest = new CharacterSkinManifest
        {
            Id = "valid_101",
            HeroId = 101,
            SkinItemId = 0,
            Images = new Dictionary<string, string> { ["asset:UT_Hero_LevelUp_101"] = "images/levelup.png" }
        };
        var errorManifest = new CharacterSkinManifest { Id = "broken", HeroId = 101 };
        var profiles = new[]
        {
            new CharacterSkinProfile("valid_101", validManifest, false, null),
            new CharacterSkinProfile("broken", errorManifest, false, "invalid manifest")
        };

        var result = CharacterImageSize.ResolveForProfiles(SharedProtocol, TestPaths.GameDataDirectory, profiles);

        Assert.True(result.ContainsKey("valid_101"));
        Assert.False(result.ContainsKey("broken"));

        var slots = result["valid_101"];
        var directPhoto = CharacterImageSize.Resolve(SharedProtocol, TestPaths.GameDataDirectory, validManifest, "ProfilePhoto");
        var directThin = CharacterImageSize.Resolve(SharedProtocol, TestPaths.GameDataDirectory, validManifest, "CharacterThin");
        Assert.Equal(directPhoto, slots["ProfilePhoto"]);
        Assert.Equal(directThin, slots["CharacterThin"]);

        Assert.True(slots.TryGetValue("asset:UT_Hero_LevelUp_101", out var levelUp));
        Assert.True(levelUp!.Verified);
        Assert.True(levelUp.Width > 0 && levelUp.Height > 0);

        var directAsset = CharacterImageSize.Resolve(SharedProtocol, TestPaths.GameDataDirectory, validManifest, "asset:UT_Hero_LevelUp_101");
        Assert.Equal(levelUp, directAsset);

        // Even when manifest.Images has no asset: entry yet, ResolveForProfiles keeps CharacterLevelUp slot sizes.
        var emptyManifest = new CharacterSkinManifest { Id = "empty_104", HeroId = 104, SkinItemId = 100104001 };
        var emptyResult = CharacterImageSize.ResolveForProfiles(
            SharedProtocol,
            TestPaths.GameDataDirectory,
            [new CharacterSkinProfile("empty_104", emptyManifest, false, null)]);
        Assert.Contains(emptyResult["empty_104"].Keys, k => k.StartsWith("asset:UT_Hero_LevelUp_", StringComparison.Ordinal));
    }
}
