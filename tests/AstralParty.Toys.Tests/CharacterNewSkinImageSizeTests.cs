using AstralParty.Toys.Services;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

public sealed class CharacterNewSkinImageSizeTests
{
    // Dimensions verified from Texture2D metadata in the local 3.3.0 bundles.
    [Theory]
    [InlineData(104, 100104005, 1140, 1624)]
    [InlineData(113, 100113006, 1416, 1612)]
    [InlineData(117, 100117006, 1261, 2048)]
    [InlineData(119, 100119005, 1857, 2048)]
    [InlineData(123, 100123005, 1480, 1536)]
    [InlineData(124, 100124005, 1160, 1596)]
    [InlineData(130, 100130001, 964, 1920)]
    [InlineData(130, 100130002, 1216, 1332)]
    public void NewlyConfiguredSkinsUseVerifiedOriginalImageSizes(int heroId, int skinId, int width, int height)
    {
        var protocol = new GameProtocolContext(Path.GetDirectoryName(TestPaths.ProtocolAssembly)!);
        var manifest = new CharacterSkinManifest { HeroId = heroId, SkinItemId = skinId };
        CharacterImageTarget Resolve(string slot) => CharacterImageSize.Resolve(protocol, TestPaths.GameDataDirectory, manifest, slot);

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
        var protocol = new GameProtocolContext(Path.GetDirectoryName(TestPaths.ProtocolAssembly)!);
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

        var result = CharacterImageSize.ResolveForProfiles(protocol, TestPaths.GameDataDirectory, profiles);

        Assert.True(result.ContainsKey("valid_101"));
        Assert.False(result.ContainsKey("broken"));

        var slots = result["valid_101"];
        var directPhoto = CharacterImageSize.Resolve(protocol, TestPaths.GameDataDirectory, validManifest, "ProfilePhoto");
        var directThin = CharacterImageSize.Resolve(protocol, TestPaths.GameDataDirectory, validManifest, "CharacterThin");
        Assert.Equal(directPhoto, slots["ProfilePhoto"]);
        Assert.Equal(directThin, slots["CharacterThin"]);

        Assert.True(slots.TryGetValue("asset:UT_Hero_LevelUp_101", out var levelUp));
        Assert.True(levelUp!.Verified);
        Assert.True(levelUp.Width > 0 && levelUp.Height > 0);
    }
}
