using System.IO.Compression;
using System;
using System.IO;
using System.Linq;
using AstralParty.Toys.Services;
using Xunit;

namespace AstralParty.Toys.Tests;

public sealed class AudioSkinSchemeTests : IDisposable
{
    private readonly string _gameDir = Path.Combine(Path.GetTempPath(), "toys-audio-tests-" + Guid.NewGuid().ToString("N"));
    private readonly AudioSkinSchemeManager _manager = new();

    public AudioSkinSchemeTests()
    {
        Directory.CreateDirectory(_gameDir);
    }

    public void Dispose()
    {
        if (Directory.Exists(_gameDir))
        {
            try { Directory.Delete(_gameDir, true); } catch { }
        }
    }

    [Fact]
    public void GetProfiles_Initial_CreatesDefaultScheme()
    {
        var profiles = _manager.GetProfiles(_gameDir);
        Assert.Single(profiles);
        var def = profiles[0];
        Assert.Equal("default", def.Id);
        Assert.True(def.IsActive);
        Assert.True(def.IsDefault);
    }

    [Fact]
    public void CreateScheme_And_SetActiveScheme_Works()
    {
        var scheme = _manager.CreateScheme(_gameDir, "arcade", "街机音效", "Tester", "测试方案");
        Assert.Equal("arcade", scheme.Id);
        Assert.Equal("街机音效", scheme.Name);

        _manager.SetActiveScheme(_gameDir, "arcade");
        Assert.Equal("arcade", _manager.GetActiveSchemeId(_gameDir));

        var profiles = _manager.GetProfiles(_gameDir);
        Assert.Equal(2, profiles.Count);

        var arcade = profiles.First(p => p.Id == "arcade");
        Assert.True(arcade.IsActive);
        Assert.False(arcade.IsDefault);
    }

    [Fact]
    public void UpdateMetadata_UpdatesValues()
    {
        _manager.CreateScheme(_gameDir, "custom", "原名称");
        _manager.UpdateMetadata(_gameDir, "custom", "新名称", "新作者", "新描述");

        var loaded = _manager.LoadScheme(_gameDir, "custom");
        Assert.Equal("新名称", loaded.Name);
        Assert.Equal("新作者", loaded.Author);
        Assert.Equal("新描述", loaded.Description);
    }

    [Fact]
    public void CustomAudio_Save_Revert_Mute_Redirect_Work()
    {
        _manager.CreateScheme(_gameDir, "rules_test", "规则测试");

        // 1. Save custom audio
        byte[] fakeWav = new byte[] { 0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00 };
        _manager.SaveCustomAudio(_gameDir, "rules_test", 1001, "UI_Common_Click01", fakeWav, "click_custom.wav", 0.9f);

        var scheme = _manager.LoadScheme(_gameDir, "rules_test");
        Assert.Single(scheme.Rules);
        Assert.Equal("replace", scheme.Rules[0].Action);
        Assert.Equal("click_custom.wav", scheme.Rules[0].File);
        Assert.Equal(0.9f, scheme.Rules[0].Volume);

        // 2. Set Mute
        _manager.SetMute(_gameDir, "rules_test", 1002, "UI_Common_ChooseError", true);
        scheme = _manager.LoadScheme(_gameDir, "rules_test");
        Assert.Equal(2, scheme.Rules.Count);
        Assert.Contains(scheme.Rules, r => r.ConfigId == 1002 && r.Action == "mute");

        // 3. Set Redirect
        _manager.SetRedirect(_gameDir, "rules_test", 1003, "UI_Common_DrumPassingDown", 1004);
        scheme = _manager.LoadScheme(_gameDir, "rules_test");
        Assert.Equal(3, scheme.Rules.Count);
        var r3 = scheme.Rules.First(r => r.ConfigId == 1003);
        Assert.Equal("redirect", r3.Action);
        Assert.Equal(1004, r3.RedirectId);

        // 4. Revert
        _manager.RevertAudio(_gameDir, "rules_test", 1001, "UI_Common_Click01");
        scheme = _manager.LoadScheme(_gameDir, "rules_test");
        Assert.Equal(2, scheme.Rules.Count);
        Assert.DoesNotContain(scheme.Rules, r => r.ConfigId == 1001);
    }

    [Fact]
    public void ExportAndImportZip_PreservesRulesAndFiles()
    {
        _manager.CreateScheme(_gameDir, "zip_pack", "ZIP打包测试");
        byte[] fakeWav = new byte[] { 0x52, 0x49, 0x46, 0x46 };
        _manager.SaveCustomAudio(_gameDir, "zip_pack", 1, "UI_Common_Click01", fakeWav, "click.wav", 0.8f);

        string zipPath = Path.Combine(_gameDir, "pack.zip");
        _manager.ExportZip(_gameDir, "zip_pack", zipPath);
        Assert.True(File.Exists(zipPath));

        _manager.ImportZip(_gameDir, zipPath);
        var imported = _manager.LoadScheme(_gameDir, "pack");
        Assert.NotNull(imported);
        Assert.Single(imported.Rules);
        Assert.Equal(1, imported.Rules[0].ConfigId);
        Assert.Equal("click.wav", imported.Rules[0].File);
    }

    [Fact]
    public void DuplicateScheme_CopiesRulesAndFiles()
    {
        _manager.CreateScheme(_gameDir, "src_scheme", "源方案");
        byte[] fakeWav = new byte[] { 0x52, 0x49, 0x46, 0x46 };
        _manager.SaveCustomAudio(_gameDir, "src_scheme", 8, "UI_Common_ThrowDice", fakeWav, "dice.wav", 1.0f);

        _manager.DuplicateScheme(_gameDir, "src_scheme", "copied_scheme", "副本方案");

        var copied = _manager.LoadScheme(_gameDir, "copied_scheme");
        Assert.Equal("copied_scheme", copied.Id);
        Assert.Equal("副本方案", copied.Name);
        Assert.Single(copied.Rules);
        Assert.Equal(8, copied.Rules[0].ConfigId);
        Assert.Equal("dice.wav", copied.Rules[0].File);
    }

    [Fact]
    public void Catalog_Loads1450Items_WithCharacterAndSkinAndRelOgg()
    {
        var catalog = _manager.LoadCatalog();
        Assert.Equal(1450, catalog.Count);
        Assert.Contains(catalog, c => c.Name == "Voice_1027_fight_atk_01" && c.CharacterName == "天川苍鲤");
        Assert.Contains(catalog, c => c.Name == "SFX_130_Fight_01");
        Assert.Contains(catalog, c => c.Name == "Voice_307_achieve" && c.CharacterName == "二阶堂希罗");
        Assert.Contains(catalog, c => c.Name == "Voice_308_achieve" && c.CharacterName == "樱羽艾玛");
        Assert.Contains(catalog, c => c.Name == "Voice_305_bonus_307" && c.Label.Contains("二阶堂希罗"));
        Assert.Contains(catalog, c => c.Name == "UI_Map_012_Election_01");
        Assert.Contains(catalog, c => c.Name == "SFX_125_02_fight_01");

        var voiceItems = catalog.Where(c => c.Category == "Voice").ToList();
        Assert.True(voiceItems.Count > 900);
        Assert.All(voiceItems, v =>
        {
            Assert.False(string.IsNullOrEmpty(v.CharacterName));
            Assert.False(string.IsNullOrEmpty(v.SkinName));
        });

        int withOgg = catalog.Count(c => !string.IsNullOrEmpty(c.RelOgg));
        Assert.True(withOgg >= 1200, $"Expected >= 1200 relOgg entries, but got {withOgg}");
    }

    [Fact]
    public void ExtractGameAudio_And_ExportOriginalZip_Works()
    {
        var exportRoot = AudioSkinSchemeManager.FindExportRoot(_gameDir);
        if (exportRoot == null || !Directory.Exists(exportRoot)) return; // Skip if audio-export not on host

        int extracted = _manager.ExtractGameAudio(_gameDir);
        Assert.True(extracted >= 1200, $"Expected >= 1200 extracted files, got {extracted}");

        var cacheDir = AudioSkinSchemeManager.AudioCacheDirectory(_gameDir);
        Assert.True(Directory.Exists(cacheDir));
        Assert.True(Directory.GetFiles(cacheDir, "*.ogg").Length >= 1200);

        string zipPath = Path.Combine(_gameDir, "original_all.zip");
        int exported = _manager.ExportOriginalAudioZip(_gameDir, zipPath);
        Assert.True(File.Exists(zipPath));
        Assert.True(exported >= 1200);

        // Test importing the exported zip into a fresh game directory
        string freshGameDir = Path.Combine(Path.GetTempPath(), "toys_audio_test_fresh_" + Guid.NewGuid().ToString("N"));
        try
        {
            Directory.CreateDirectory(freshGameDir);
            int imported = _manager.ImportOriginalAudioZip(freshGameDir, zipPath);
            Assert.True(imported >= 1200, $"Expected >= 1200 imported files, got {imported}");
            var freshCache = AudioSkinSchemeManager.AudioCacheDirectory(freshGameDir);
            Assert.True(Directory.Exists(freshCache));
            Assert.True(Directory.GetFiles(freshCache, "*.ogg").Length >= 1200);
        }
        finally
        {
            if (Directory.Exists(freshGameDir)) try { Directory.Delete(freshGameDir, true); } catch { }
        }
    }

    [Fact]
    public void ImportOriginalAudioZip_FromCustomZip_ExtractsExpectedIds()
    {
        string tempGameDir = Path.Combine(Path.GetTempPath(), "toys_audio_custom_" + Guid.NewGuid().ToString("N"));
        string zipPath = Path.Combine(Path.GetTempPath(), "custom_audio_" + Guid.NewGuid().ToString("N") + ".zip");
        try
        {
            Directory.CreateDirectory(tempGameDir);
            using (var zip = ZipFile.Open(zipPath, ZipArchiveMode.Create))
            {
                // 1. Prefixed with id: 1_UI_Common_Click01.ogg
                var e1 = zip.CreateEntry("UI/1_UI_Common_Click01.ogg");
                using (var s = e1.Open()) { s.Write(new byte[] { 1, 2, 3 }); }

                // 2. Nested voice with id: Voice/Baphomet/常规默认/1001_Voice_Baphomet_Atk01.ogg
                var e2 = zip.CreateEntry("Voice/Baphomet/常规默认/1001_Voice_Baphomet_Atk01.ogg");
                using (var s = e2.Open()) { s.Write(new byte[] { 4, 5, 6 }); }

                // 3. Name-only matching catalog item: UI_Common_ChooseError.ogg (Id 2)
                var e3 = zip.CreateEntry("UI_Common_ChooseError.ogg");
                using (var s = e3.Open()) { s.Write(new byte[] { 7, 8, 9 }); }
            }

            int imported = _manager.ImportOriginalAudioZip(tempGameDir, zipPath);
            Assert.Equal(3, imported);

            var cacheDir = AudioSkinSchemeManager.AudioCacheDirectory(tempGameDir);
            Assert.True(File.Exists(Path.Combine(cacheDir, "1.ogg")));
            Assert.True(File.Exists(Path.Combine(cacheDir, "1001.ogg")));
            Assert.True(File.Exists(Path.Combine(cacheDir, "2.ogg")));
        }
        finally
        {
            if (File.Exists(zipPath)) try { File.Delete(zipPath); } catch { }
            if (Directory.Exists(tempGameDir)) try { Directory.Delete(tempGameDir, true); } catch { }
        }
    }
}
