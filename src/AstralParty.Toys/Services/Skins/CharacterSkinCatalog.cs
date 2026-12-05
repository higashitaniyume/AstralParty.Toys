using System.IO;
namespace AstralParty.Toys.Services.Skins;
public sealed record CharacterSkinTarget(int HeroId, int ItemId, string Name, string Label, string[] Actions);

/// <summary>带人物名与技能视频键的皮肤清单（战损立绘、Content Patcher 角色与技能视频页用）。</summary>
public sealed record CharacterSkinDetail(
    int HeroId,
    string HeroName,
    int ItemId,
    string Name,
    string Label,
    string SkillVideo = "",
    string SfwSkillVideo = "",
    string PreviewVideo = "");

public static class CharacterSkinCatalog
{
    public static List<CharacterSkinTarget> Load(GameProtocolContext protocol, string directory)
        => LoadDetailed(protocol, directory)
            .Select(item => new CharacterSkinTarget(item.HeroId, item.ItemId, item.Name, item.Label, []))
            .ToList();

    /// <summary>
    /// 从 <c>Skin.bin</c> / <c>Character.bin</c> / <c>Item.bin</c> 解出每个人物的皮肤清单。
    /// 人物名取 <c>STRCharacter</c>，皮肤名取 <c>STRItem</c>（与游戏里显示一致）；
    /// 缺配表时退回 <c>CharacterLabel</c> / ItemID，不抛异常。
    /// </summary>
    public static List<CharacterSkinDetail> LoadDetailed(GameProtocolContext protocol, string directory)
    {
        var result = new List<CharacterSkinDetail>();
        var skinNames = new Dictionary<int, string>();
        if (File.Exists(Path.Combine(directory, "Item.bin")) && File.Exists(Path.Combine(directory, "STRItem.bin")))
        {
            var local = protocol.Decode("STRItemConfigure", File.ReadAllBytes(Path.Combine(directory, "STRItem.bin")));
            var text = ReflectionValue.Items(ReflectionValue.Get(local, "Locals")).ToDictionary(x => ReflectionValue.Int(x, "Id"), x => ReflectionValue.Text(x, "Simplified"));
            var items = protocol.Decode("ItemConfigure", File.ReadAllBytes(Path.Combine(directory, "Item.bin")));
            foreach (var item in ReflectionValue.Items(ReflectionValue.Get(items, "Infos")))
                if (text.TryGetValue(ReflectionValue.Int(item, "NameID"), out var name)) skinNames[ReflectionValue.Int(item, "Id")] = name;
        }

        var heroNames = new Dictionary<int, string>();
        if (File.Exists(Path.Combine(directory, "STRCharacter.bin")))
        {
            try
            {
                var strCharacters = protocol.Decode("STRCharacterConfigure", File.ReadAllBytes(Path.Combine(directory, "STRCharacter.bin")));
                foreach (var local in ReflectionValue.Items(ReflectionValue.Get(strCharacters, "Locals")))
                {
                    var name = ReflectionValue.Text(local, "Simplified");
                    if (!string.IsNullOrWhiteSpace(name)) heroNames[ReflectionValue.Int(local, "Id")] = name;
                }
            }
            catch
            {
                // 人物名只是显示信息，读不到就退回「角色 <id>」。
            }
        }

        var characters = protocol.Decode("CharacterConfigure", File.ReadAllBytes(Path.Combine(directory, "Character.bin")));
        var skins = protocol.Decode("SkinConfigure", File.ReadAllBytes(Path.Combine(directory, "Skin.bin")));
        var groups = ReflectionValue.Items(ReflectionValue.Get(skins, "StandingPaintings")).ToDictionary(x => ReflectionValue.Int(x, "Id"));
        foreach (var hero in ReflectionValue.Items(ReflectionValue.Get(characters, "Infos")))
        {
            if (!groups.TryGetValue(ReflectionValue.Int(hero, "StandingPainting"), out var group)) continue;
            var heroId = ReflectionValue.Int(hero, "Id");
            var heroName = heroNames.GetValueOrDefault(ReflectionValue.Int(hero, "NameID"), "");
            foreach (var skin in ReflectionValue.Items(ReflectionValue.Get(group, "SkinStandingPaintingConfigureItems")))
            {
                int id = ReflectionValue.Int(skin, "ItemID");
                string label = ReflectionValue.Text(skin, "CharacterLabel");
                string skillVideo = ReflectionValue.Text(skin, "SkillVideo");
                string sfwSkillVideo = ReflectionValue.Text(skin, "SfwSkillVideo");
                string previewVideo = ReflectionValue.Text(skin, "PreviewVideo");
                result.Add(new CharacterSkinDetail(
                    heroId,
                    heroName,
                    id,
                    skinNames.GetValueOrDefault(id, label.Length > 0 ? label : id.ToString()),
                    label,
                    skillVideo,
                    sfwSkillVideo,
                    previewVideo));
            }
        }
        return result;
    }
}
