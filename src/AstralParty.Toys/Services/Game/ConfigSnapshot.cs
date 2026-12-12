using System.Security.Cryptography;

namespace AstralParty.Toys.Services.Game;

/// <summary>一次配表构建的结果。完成后不再修改，读取失败不会清空上一版数据。</summary>
internal sealed class ConfigSnapshot
{
    private readonly GameProtocolContext _protocol;
    private readonly string _dataDirectory;
    private readonly Dictionary<int, string> _characters = [];
    private readonly Dictionary<int, string> _characterNicks = [];
    private readonly Dictionary<int, string> _maps = [];
    private readonly Dictionary<int, string> _monsters = [];
    private readonly Dictionary<int, string> _items = [];
    private readonly Dictionary<int, string> _cards = [];
    private readonly Dictionary<int, (string Name, string Description)> _events = [];
    private readonly Dictionary<int, (string Name, string Description)> _skills = [];
    private readonly Dictionary<int, (string Name, string Description, string Icon)> _buffs = [];
    private readonly Dictionary<int, (string Name, string Description, string Icon)> _lands = [];
    private readonly Dictionary<int, string> _achievements = [];
    private readonly Dictionary<int, int> _playerLevels = [];
    private readonly Dictionary<int, (string Name, string Quality)> _relics = [];
    private readonly Dictionary<int, string[]> _cardAssets = [];
    private readonly Dictionary<int, string[]> _characterAssets = [];
    private readonly Dictionary<int, string[]> _mapAssets = [];
    private readonly Dictionary<int, string[]> _monsterAssets = [];
    private readonly Dictionary<int, string[]> _relicAssets = [];
    private readonly HashSet<int> _bossMonsters = [];

    private readonly string _language;

    public string Language => _language;


    private readonly Dictionary<string, byte[]?> _sources = new(StringComparer.OrdinalIgnoreCase);
    private Dictionary<string, object>? _decoded = new(StringComparer.OrdinalIgnoreCase);

    internal ConfigSnapshot(GameProtocolContext protocol, string dataDirectory, string language, bool portraitsOnly = false)
    {
        _protocol = protocol;
        _dataDirectory = dataDirectory;
        _language = AppLanguage.Normalize(language);
        LoadCharacters();
        if (!portraitsOnly) Load();
        // 构建期间多处会取同一张表。只留下索引与摘要，释放 protobuf 对象图。
        _decoded = null;
    }

    internal bool IsCurrent()
    {
        // 即使外部工具保留时间戳且文件大小相同，也要识别配表被替换的情况。
        foreach (var (name, digest) in _sources)
        {
            var path = Path.Combine(_dataDirectory, name);
            if (digest is null)
            {
                if (File.Exists(path)) return false;
                continue;
            }
            if (!File.Exists(path)) return false;
            using var file = File.OpenRead(path);
            if (!SHA256.HashData(file).AsSpan().SequenceEqual(digest)) return false;
        }
        return true;
    }

    private bool Available(string name)
    {
        var exists = File.Exists(Path.Combine(_dataDirectory, name));
        if (!exists) _sources[name] = null;
        return exists;
    }

    public string UnknownCharacter => _language switch
    {
        AppLanguage.English => "Unknown Character",
        AppLanguage.Japanese => "未知のキャラクター",
        _ => "未知角色"
    };

    public string Character(int id) => _characters.GetValueOrDefault(id, id == 0 ? UnknownCharacter : _language switch
    {
        AppLanguage.English => $"Character {id}",
        AppLanguage.Japanese => $"キャラクター {id}",
        _ => $"角色 {id}"
    });

    public string CharacterNick(int id) => _characterNicks.GetValueOrDefault(id, "");

    public string UnknownMap => _language switch
    {
        AppLanguage.English => "Unknown Map",
        AppLanguage.Japanese => "未知のマップ",
        AppLanguage.TraditionalChinese => "未知地圖",
        _ => "未知地图"
    };

    public string Map(int id) => _maps.GetValueOrDefault(id, id == 0 ? UnknownMap : _language switch
    {
        AppLanguage.English => $"Map {id}",
        AppLanguage.Japanese => $"マップ {id}",
        AppLanguage.TraditionalChinese => $"地圖 {id}",
        _ => $"地图 {id}"
    });

    public string UnknownMonster => _language switch
    {
        AppLanguage.English => "Unknown Monster",
        AppLanguage.Japanese => "未知のモンスター",
        _ => "未知怪物"
    };

    public string Monster(int id) => _monsters.GetValueOrDefault(id, id == 0 ? UnknownMonster : _language switch
    {
        AppLanguage.English => $"Monster {id}",
        AppLanguage.Japanese => $"モンスター {id}",
        _ => $"怪物 {id}"
    });

    public string Item(int id) => _items.GetValueOrDefault(id, _language switch
    {
        AppLanguage.English => $"Item {id}",
        AppLanguage.Japanese => $"アイテム {id}",
        _ => $"物品 {id}"
    });

    public string Card(int id) => _cards.TryGetValue(id, out var name) && name.Length > 0 ? name : _language switch
    {
        AppLanguage.English => $"Card {id}",
        AppLanguage.Japanese => $"カード {id}",
        _ => $"卡牌 {id}"
    };

    public (string Name, string Description) EventDetail(int id) => _events.TryGetValue(id, out var detail)
        ? detail
        : (Card(id), "");

    public string Skill(int id) => _skills.TryGetValue(id, out var detail) && detail.Name.Length > 0
        ? detail.Name
        : _language switch
        {
            AppLanguage.English => $"Skill {id}",
            AppLanguage.Japanese => $"スキル {id}",
            _ => $"技能 {id}"
        };

    public (string Name, string Description) SkillDetail(int id) => _skills.TryGetValue(id, out var detail)
        ? detail
        : (Skill(id), "");

    public string Buff(int id) => _buffs.TryGetValue(id, out var detail) && detail.Name.Length > 0
        ? detail.Name
        : _language switch
        {
            AppLanguage.English => $"Buff {id}",
            AppLanguage.Japanese => $"バフ {id}",
            _ => $"状态 {id}"
        };

    public (string Name, string Description, string Icon) BuffDetail(int id) => _buffs.TryGetValue(id, out var detail)
        ? detail
        : (Buff(id), "", "");

    public string Land(int landType) => _lands.TryGetValue(landType, out var detail) && detail.Name.Length > 0
        ? detail.Name
        : _language switch
        {
            AppLanguage.English => $"Tile {landType}",
            AppLanguage.Japanese => $"マス {landType}",
            AppLanguage.TraditionalChinese => $"地塊 {landType}",
            _ => $"地块 {landType}"
        };

    public (string Name, string Description, string Icon) LandDetail(int landType) => _lands.TryGetValue(landType, out var detail)
        ? detail
        : (Land(landType), "", "");

    public string Achievement(int id) => _achievements.GetValueOrDefault(id, id == 0 ? "" : _language switch
    {
        AppLanguage.English => $"Achievement {id}",
        AppLanguage.Japanese => $"実績 {id}",
        AppLanguage.TraditionalChinese => $"成就 {id}",
        _ => $"成就 {id}"
    });

    public int PlayerLevelNeedExp(int level) => _playerLevels.GetValueOrDefault(level, 0);

    public string Relic(int id) => _relics.TryGetValue(id, out var value) ? value.Name : _language switch
    {
        AppLanguage.English => $"Relic {id}",
        AppLanguage.Japanese => $"レリック {id}",
        AppLanguage.TraditionalChinese => $"籌碼 {id}",
        _ => $"筹码 {id}"
    };

    public string RelicQuality(int id) => _relics.TryGetValue(id, out var value) ? TranslateQuality(value.Quality) : _language switch
    {
        AppLanguage.English => "Unknown",
        AppLanguage.Japanese => "不明",
        _ => "未知"
    };
    public string[] CardAssets(int id) => _cardAssets.GetValueOrDefault(id) ?? [];
    public string[] CharacterAssets(int id) => _characterAssets.GetValueOrDefault(id) ?? [];
    public string[] MapAssets(int id) => _mapAssets.GetValueOrDefault(id) ?? [];
    public string[] MonsterAssets(int id) => _monsterAssets.GetValueOrDefault(id) ?? [];
    public string[] RelicAssets(int id) => _relicAssets.GetValueOrDefault(id) ?? [];
    public bool IsBossMonster(int id) => _bossMonsters.Contains(id);
    public IEnumerable<int> CharacterIds => _characters.Keys.OrderBy(id => id);
    public IEnumerable<int> MapIds => _maps.Keys.OrderBy(id => id);
    public IEnumerable<int> MonsterIds => _monsters.Keys.OrderBy(id => id);
    public IEnumerable<int> RelicIds => _relics.Keys.OrderBy(id => id);
    public IEnumerable<int> ItemIds => _items.Keys.OrderBy(id => id);
    public IEnumerable<int> CardIds => _cards.Keys.OrderBy(id => id);
    public IEnumerable<string> CardAssetKeys => _cardAssets.Values.SelectMany(keys => keys).Distinct(StringComparer.OrdinalIgnoreCase);

    private void LoadCharacters()
    {
        LoadNamed("CharacterConfigure", "Character.bin", "STRCharacterConfigure", "STRCharacter.bin", "NameID", _characters);
        LoadNamed("CharacterConfigure", "Character.bin", "STRCharacterConfigure", "STRCharacter.bin", "NickID", _characterNicks);
    }

    private void Load()
    {
        LoadNamed("MapConfigure", "Map.bin", "STRMapConfigure", "STRMap.bin", "MapName", _maps);
        LoadNamed("MonsterConfigure", "Monster.bin", "STRMonsterConfigure", "STRMonster.bin", "NameID", _monsters);
        LoadNamed("ItemConfigure", "Item.bin", "STRItemConfigure", "STRItem.bin", "NameID", _items);
        LoadNamed("CardConfigure", "Card.bin", "STRCardConfigure", "STRCard.bin", "NameID", _cards);
        LoadNamed("EventConfigure", "Event.bin", "STREventConfigure", "STREvent.bin", "NameID", _cards);
        LoadEventDetails();
        LoadNamed("DestinyConfigure", "Destiny.bin", "STRDestinyConfigure", "STRDestiny.bin", "NameID", _cards);
        LoadNamed("MapEventConfigure", "MapEvent.bin", "STRMapEventConfigure", "STRMapEvent.bin", "NameID", _cards);

        LoadAssets("CardConfigure", "Card.bin", _cardAssets, "Image", "ImageSfw");
        LoadAssets("EventConfigure", "Event.bin", _cardAssets, "Image", "ImageSfw");
        LoadAssets("DestinyConfigure", "Destiny.bin", _cardAssets, "Image");
        LoadAssets("MapEventConfigure", "MapEvent.bin", _cardAssets, "Image", "ImageSfw");
        LoadAssets("CharacterConfigure", "Character.bin", _characterAssets, "CharacterMap");
        LoadAssets("MapConfigure", "Map.bin", _mapAssets, "MapImage", "MapSceneImage");
        LoadAssets("MonsterConfigure", "Monster.bin", _monsterAssets, "CharacterMap");
        LoadBossMonsters();

        // Profile-only tables; optional so older data folders keep working.
        if (Available("Achieve.bin") && Available("STRAchieve.bin"))
        {
            var achieveLocal = LoadLocalization("STRAchieveConfigure", "STRAchieve.bin");
            var achieveConfig = DecodeFile("AchieveConfigure", "Achieve.bin");
            foreach (var entry in ReflectionValue.Items(ReflectionValue.Get(achieveConfig, "GlobalDict")))
            {
                var info = ReflectionValue.Get(entry, "Value");
                var id = ReflectionValue.Int(info, "Id");
                var nameId = ReflectionValue.Int(info, "NameID");
                if (id > 0) _achievements[id] = achieveLocal.GetValueOrDefault(nameId, $"{id}");
            }
        }
        if (Available("Player.bin"))
        {
            var playerConfig = DecodeFile("PlayerConfigure", "Player.bin");
            foreach (var level in ReflectionValue.Items(ReflectionValue.Get(playerConfig, "Levels")))
            {
                var value = ReflectionValue.Int(level, "Level");
                var needExp = ReflectionValue.Int(level, "NeedExp");
                if (value > 0) _playerLevels[value] = needExp;
            }
        }

        if (Available("Skill.bin") && Available("STRSkill.bin"))
            LoadSkillDetails();
        if (Available("Buff.bin") && Available("STRBuff.bin"))
            LoadBuffDetails();
        if (Available("Land.bin") && Available("STRLand.bin"))
            LoadLandDetails();

        var local = LoadLocalization("STRRelicConfigure", "STRRelic.bin");
        var config = DecodeFile("RelicConfigure", "Relic.bin");
        var defaultRelicPrefix = _language switch
        {
            AppLanguage.English => "Relic",
            AppLanguage.Japanese => "レリック",
            AppLanguage.TraditionalChinese => "籌碼",
            _ => "筹码"
        };
        foreach (var info in ReflectionValue.Items(ReflectionValue.Get(config, "MapEventCards") ?? ReflectionValue.Get(config, "Infos")))
        {
            var id = ReflectionValue.Int(info, "Id");
            var nameId = ReflectionValue.Int(info, "NameID");
            _relics[id] = (local.GetValueOrDefault(nameId, $"{defaultRelicPrefix} {id}"), ReflectionValue.Text(info, "RelicQualityType"));
            _relicAssets[id] = [ReflectionValue.Text(info, "Icon")];
        }
    }

    private void LoadAssets(string configType, string fileName, Dictionary<int, string[]> target, params string[] properties)
    {
        var config = DecodeFile(configType, fileName);
        foreach (var info in ReflectionValue.Items(ReflectionValue.Get(config, "MapEventCards") ?? ReflectionValue.Get(config, "Infos")))
        {
            var id = ReflectionValue.Int(info, "Id");
            target[id] = properties.Select(property => ReflectionValue.Text(info, property))
                .Where(value => value.Length > 0)
                .ToArray();
        }
    }

    private void LoadBossMonsters()
    {
        var config = DecodeFile("MonsterConfigure", "Monster.bin");
        foreach (var info in ReflectionValue.Items(ReflectionValue.Get(config, "Infos")))
        {
            var id = ReflectionValue.Int(info, "Id");
            if (id > 0 && ReflectionValue.Text(info, "MonsterType").Contains("Boss", StringComparison.OrdinalIgnoreCase))
                _bossMonsters.Add(id);
        }
    }

    private void LoadEventDetails()
    {
        var local = LoadLocalization("STREventConfigure", "STREvent.bin");
        var config = DecodeFile("EventConfigure", "Event.bin");
        foreach (var info in ReflectionValue.Items(ReflectionValue.Get(config, "MapEventCards") ?? ReflectionValue.Get(config, "Infos")))
        {
            var id = ReflectionValue.Int(info, "Id");
            if (id <= 0) continue;
            var nameId = ReflectionValue.Int(info, "NameID");
            var descId = ReflectionValue.Int(info, "DescId");
            var name = local.GetValueOrDefault(nameId, $"{id}");
            var desc = descId > 0 ? local.GetValueOrDefault(descId, "") : "";
            _events[id] = (name, desc);
        }
    }

    private void LoadSkillDetails()
    {
        var local = LoadLocalization("STRSkillConfigure", "STRSkill.bin");
        var config = DecodeFile("SkillConfigure", "Skill.bin");
        foreach (var info in ReflectionValue.Items(ReflectionValue.Get(config, "Infos")))
        {
            var id = ReflectionValue.Int(info, "Id");
            if (id <= 0) continue;
            var nameId = ReflectionValue.Int(info, "NameID");
            var descId = ReflectionValue.Int(info, "DescID");
            var name = local.GetValueOrDefault(nameId, $"{id}");
            var desc = descId > 0 ? local.GetValueOrDefault(descId, "") : "";
            _skills[id] = (name, desc);
        }
    }

    private void LoadBuffDetails()
    {
        var local = LoadLocalization("STRBuffConfigure", "STRBuff.bin");
        var config = DecodeFile("BuffConfigure", "Buff.bin");
        foreach (var info in ReflectionValue.Items(ReflectionValue.Get(config, "Infos")))
        {
            var id = ReflectionValue.Int(info, "Id");
            if (id <= 0) continue;
            var nameId = ReflectionValue.Int(info, "NameId");
            var descId = ReflectionValue.Int(info, "DescId");
            var icon = ReflectionValue.Text(info, "Icon");
            var name = local.GetValueOrDefault(nameId, $"{id}");
            var desc = descId > 0 ? local.GetValueOrDefault(descId, "") : "";
            _buffs[id] = (name, desc, icon);
        }
    }

    private void LoadLandDetails()
    {
        var local = LoadLocalization("STRLandConfigure", "STRLand.bin");
        var config = DecodeFile("LandConfigure", "Land.bin");
        foreach (var info in ReflectionValue.Items(ReflectionValue.Get(config, "Infos")))
        {
            var landType = ReflectionValue.Int(info, "LandType");
            if (landType <= 0) continue;
            var nameId = ReflectionValue.Int(info, "NameID");
            var descId = ReflectionValue.Int(info, "DescriptionID");
            var icon = ReflectionValue.Text(info, "LandIcon");
            var name = local.GetValueOrDefault(nameId, $"{landType}");
            var desc = descId > 0 ? local.GetValueOrDefault(descId, "") : "";
            _lands[landType] = (name, desc, icon);
        }
    }

    private void LoadNamed(string configType, string fileName, string stringType, string stringFile, string nameProperty, Dictionary<int, string> target)
    {
        var local = LoadLocalization(stringType, stringFile);
        var config = DecodeFile(configType, fileName);
        foreach (var info in ReflectionValue.Items(ReflectionValue.Get(config, "MapEventCards") ?? ReflectionValue.Get(config, "Infos")))
        {
            var id = ReflectionValue.Int(info, "Id");
            var nameId = ReflectionValue.Int(info, nameProperty);
            target[id] = local.GetValueOrDefault(nameId, $"{id}");
        }
    }

    private Dictionary<int, string> LoadLocalization(string typeName, string fileName)
    {
        var config = DecodeFile(typeName, fileName);
        var prop = AppLanguage.ToProtoProperty(_language);
        return ReflectionValue.Items(ReflectionValue.Get(config, "Locals"))
            .ToDictionary(
                x => ReflectionValue.Int(x, "Id"),
                x =>
                {
                    var val = ReflectionValue.Text(x, prop);
                    return !string.IsNullOrWhiteSpace(val) ? val : ReflectionValue.Text(x, "Simplified");
                });
    }

    private object DecodeFile(string typeName, string fileName)
    {
        var path = Path.Combine(_dataDirectory, fileName);
        if (!File.Exists(path)) throw new FileNotFoundException($"缺少配置文件 {fileName}。", path);
        if (_decoded!.TryGetValue(fileName, out var table)) return table;
        var bytes = File.ReadAllBytes(path);
        var decoded = _protocol.Decode(typeName, bytes);
        _sources[fileName] = SHA256.HashData(bytes);
        _decoded.Add(fileName, decoded);
        return decoded;
    }

    private string TranslateQuality(string quality) => (quality, _language) switch
    {
        ("Blue", AppLanguage.English) => "Common",
        ("Blue", AppLanguage.Japanese) => "通常",
        ("Blue", _) => "普通",
        ("Purple", AppLanguage.English) => "Rare",
        ("Purple", AppLanguage.Japanese) => "レア",
        ("Purple", _) => "稀有",
        ("Orange", AppLanguage.English) => "Legendary",
        ("Orange", AppLanguage.Japanese) => "レジェンド",
        ("Orange", AppLanguage.TraditionalChinese) => "傳說",
        ("Orange", _) => "传说",
        (_, AppLanguage.English) => "Unknown",
        (_, AppLanguage.Japanese) => "不明",
        _ => "未知"
    };
}
