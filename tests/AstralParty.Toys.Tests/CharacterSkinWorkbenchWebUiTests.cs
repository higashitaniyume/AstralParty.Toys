using AstralParty.Toys.Services.Common;
using AstralParty.Toys.Tests.Support;

namespace AstralParty.Toys.Tests;

/// <summary>自定义 → 角色全宽工作台的内嵌样式、防裁切约束与脚本接线守卫。</summary>
public sealed class CharacterSkinWorkbenchWebUiTests
{
    private static string Embedded(string relativePath)
    {
        using var stream = EmbeddedWebStore.Open(relativePath);
        Assert.NotNull(stream);
        using var reader = new StreamReader(stream!);
        return reader.ReadToEnd();
    }

    [Fact]
    public void Stylesheet_IsEmbeddedAndImportedByV2()
    {
        var rawV2 = File.ReadAllText(Path.Combine(TestPaths.WebUiSourceDirectory, "css/v2.css"));
        Assert.Contains("@import \"v2-characters.css\";", rawV2);

        var assembledV2 = Embedded("css/v2.css");
        Assert.Contains(".v2-page.v2-page-wide", assembledV2);

        var css = Embedded("css/v2-characters.css");
        Assert.Contains(".v2-page.v2-page-wide", css);
        Assert.Contains("max-width: none;", css);
        Assert.Contains("@container v2c-img", css);
        Assert.Contains("@container v2c-anim", css);
        Assert.Contains("@container v2c-text", css);
        Assert.Contains("@container v2c-layout", css);
        Assert.Contains(".v2c-slot-media img", css);
        Assert.Contains(".v2c-pkg-card .chev", css);
        Assert.Contains("position: absolute;", css);
        Assert.Contains("object-fit: contain;", css);
    }

    [Fact]
    public void SkinsShell_EnablesWideModeOnlyForCharactersTab()
    {
        var skins = Embedded("js/v2/skins.js");
        Assert.Contains("t === 'characters' ? 'v2-page-wide' : ''", skins);
        Assert.Contains("window.V2Chars?.afterRender?.()", skins);
    }

    [Fact]
    public void CharactersScript_ImplementsWorkbenchPanelsAndSlotLabels()
    {
        var chars = Embedded("js/v2/characters.js");
        Assert.Contains("v2cInspector", chars);
        Assert.Contains("v2cFrameSeek", chars);
        Assert.Contains("v2c-frame-grid", chars);
        Assert.Contains("v2cLayoutSprite", chars);
        Assert.Contains("syncLayoutPreview", chars);
        Assert.Contains("UT_Hero_LevelUp_", chars);
        Assert.Contains("升级立绘", chars);
    }
}
